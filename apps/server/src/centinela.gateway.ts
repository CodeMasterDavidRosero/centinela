import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { CentinelaStoreService, InfractionRecord, StationRecord } from './centinela.store';

@WebSocketGateway({
  cors: { origin: '*' },
})
export class CentinelaGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly connectionWindows = new Map<string, { startedAt: number; count: number }>();

  constructor(private readonly store: CentinelaStoreService) {}

  handleConnection(client: Socket) {
    const source = client.handshake.address || 'unknown';
    if (!this.allowConnection(source)) {
      this.store.recordAudit({
        actor: source,
        action: 'SOCKET_CONNECT',
        outcome: 'DENIED',
        details: { reason: 'RATE_LIMIT' },
      });
      this.server.emit('admin:security_alert', {
        type: 'SOCKET_RATE_LIMIT',
        source,
        timestamp: new Date().toISOString(),
      });
      client.disconnect(true);
      return;
    }
    const agentToken = this.readToken(client, 'x-centinela-token');
    const adminToken = this.readToken(client, 'x-centinela-admin-token');
    client.data.agentToken = agentToken;
    if (this.store.isAgentTokenValid(agentToken)) {
      client.data.role = 'agent';
      client.data.actor = client.handshake.address;
    } else if (this.store.isAdminTokenValid(adminToken || client.handshake.auth?.token)) {
      client.data.role = 'admin';
      const principal = this.store.getAdminPrincipal(adminToken || client.handshake.auth?.token);
      client.data.actor = principal.actor;
      client.data.adminRole = principal.role;
    } else {
      this.store.recordAudit({
        actor: client.handshake.address,
        action: 'SOCKET_CONNECT',
        outcome: 'DENIED',
        details: { reason: 'INVALID_TOKEN' },
      });
      this.server.emit('admin:security_alert', {
        type: 'INVALID_SOCKET_TOKEN',
        source,
        timestamp: new Date().toISOString(),
      });
      client.disconnect(true);
      return;
    }

    if (client.data.role !== 'admin') return;

    // Enviar estado actual únicamente a un cliente administrador autenticado.
    client.emit('admin:stations_state', {
      stations: Array.from(this.store.stations.values()),
      infractions: this.store.infractions.slice(0, 100),
      policy: this.store.globalPolicy,
    });
  }

  handleDisconnect(client: Socket) {
    for (const [id, st] of this.store.stations.entries()) {
      if (st.socketId === client.id) {
        st.status = 'OFFLINE';
        st.connectionState = 'DISCONNECTED';
        st.lastNetworkDiagnosticAt = new Date().toISOString();
        this.store.stations.set(id, st);
        this.store.saveToDisk();
        this.broadcastAdminState();
        break;
      }
    }
  }

  @SubscribeMessage('agent:register')
  handleAgentRegister(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    const stationId = data.stationId || `PC-${data.hostname || 'UNKNOWN'}`;
    if (client.data.role !== 'agent' || !this.store.isAgentTokenValid(client.data.agentToken, stationId)) {
      this.store.recordAudit({
        actor: stationId,
        action: 'AGENT_REGISTER',
        stationId,
        outcome: 'DENIED',
        details: { reason: 'INVALID_OR_REVOKED_DEVICE_TOKEN' },
      });
      client.disconnect(true);
      return;
    }
    const existing = this.store.stations.get(stationId);
    const record: StationRecord = {
      stationId,
      hostname: data.hostname || stationId,
      macAddress: data.macAddress || '00:00:00:00:00:00',
      ipAddress: data.ipAddress || client.handshake.address,
      windowsUser: data.windowsUser || 'Usuario',
      osInfo: data.osInfo || 'Windows',
      status: 'ONLINE',
      remainingSeconds: existing?.remainingSeconds || 0,
      cpuPercent: 0,
      ramPercent: 0,
      activeWindowTitle: '',
      activeProcessName: '',
      policyAdultBlocked: this.store.globalPolicy.blockAdult,
      policyPurchasesBlocked: this.store.globalPolicy.blockPurchases,
      policyStrictMode: this.store.globalPolicy.strictMode,
      infractionCount: existing?.infractionCount || 0,
      lastScreenshotUrl: existing?.lastScreenshotUrl,
      lastSeen: new Date().toISOString(),
      socketId: client.id,
      connectionState: 'CONNECTED',
      serverUrl: data.serverUrl,
      lastConnectError: '',
      reconnectCount: Number(data.reconnectCount || 0),
      lastNetworkDiagnosticAt: new Date().toISOString(),
    };

    client.join(`station:${stationId}`);
    client.join('agents:all');
    this.store.stations.set(stationId, record);
    this.store.saveToDisk();

    // Sincronizar políticas activas apenas se registra el agente
    client.emit('cmd:policy_sync', { policy: this.store.globalPolicy });
    this.broadcastAdminState();
  }

  @SubscribeMessage('agent:heartbeat')
  handleAgentHeartbeat(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const stationId = data.stationId;
    if (!stationId) return;
    const existing = this.store.stations.get(stationId);
    if (!existing) {
      return this.handleAgentRegister(client, data);
    }

    existing.status = data.status || 'ONLINE';
    existing.remainingSeconds = Number(data.remainingSeconds || 0);
    existing.cpuPercent = Number(data.cpuPercent || 0);
    existing.ramPercent = Number(data.ramPercent || 0);
    existing.activeWindowTitle = data.activeWindowTitle || '';
    existing.activeProcessName = data.activeProcessName || '';
    existing.policyAdultBlocked = Boolean(data.policyAdultBlocked);
    existing.policyPurchasesBlocked = Boolean(data.policyPurchasesBlocked);
    existing.policyStrictMode = Boolean(data.policyStrictMode);
    existing.lastSeen = new Date().toISOString();
    existing.socketId = client.id;
    existing.connectionState = data.connectionState || 'CONNECTED';
    existing.serverUrl = data.serverUrl || existing.serverUrl;
    existing.lastConnectError = data.lastConnectError || '';
    existing.reconnectCount = Number(data.reconnectCount || existing.reconnectCount || 0);
    existing.lastNetworkDiagnosticAt = new Date().toISOString();

    this.store.stations.set(stationId, existing);
    this.broadcastAdminState();
  }

  @SubscribeMessage('agent:infraction')
  handleAgentInfraction(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const stationId = data.stationId || 'UNKNOWN';
    const screenshotUrl = this.store.saveScreenshot(stationId, data.screenshotBase64);

    const infraction: InfractionRecord = {
      id: `INF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      stationId,
      hostname: data.hostname || stationId,
      ipAddress: data.ipAddress || '',
      windowsUser: data.windowsUser || 'Usuario',
      category: data.category || 'FORBIDDEN_APP',
      severity: data.severity || 'HIGH',
      matchedRule: data.matchedRule || '',
      windowTitle: data.windowTitle || '',
      processName: data.processName || '',
      actionTaken: data.actionTaken || 'BLOQUEADO',
      screenshotUrl,
      timestamp: data.timestamp || new Date().toISOString(),
      acknowledged: false,
    };

    this.store.infractions.unshift(infraction);

    const st = this.store.stations.get(stationId);
    if (st) {
      st.infractionCount = (st.infractionCount || 0) + 1;
      if (screenshotUrl) st.lastScreenshotUrl = screenshotUrl;
      this.store.stations.set(stationId, st);
    }

    this.store.saveToDisk();
    this.server.emit('admin:infraction_alert', infraction);
    this.broadcastAdminState();
  }

  @SubscribeMessage('agent:screenshot_result')
  handleScreenshotResult(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const stationId = data.stationId || 'UNKNOWN';
    const screenshotUrl = this.store.saveScreenshot(stationId, data.imageBase64);
    const st = this.store.stations.get(stationId);
    if (st && screenshotUrl) {
      st.lastScreenshotUrl = screenshotUrl;
      this.store.stations.set(stationId, st);
      this.store.saveToDisk();
    }
    this.server.emit('admin:screenshot_ready', {
      stationId,
      hostname: data.hostname,
      screenshotUrl,
      timestamp: data.timestamp || new Date().toISOString(),
    });
    this.broadcastAdminState();
  }

  @SubscribeMessage('agent:time_request')
  handleAgentTimeRequest(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    this.server.emit('admin:time_request', data);
  }

  public revokeAgent(stationId: string) {
    this.store.revokeStation(stationId);
    const station = this.store.stations.get(stationId);
    if (station?.socketId) {
      this.server.sockets.sockets.get(station.socketId)?.disconnect(true);
    }
    this.store.recordAudit({
      actor: 'admin',
      action: 'AGENT_REVOKE',
      stationId,
      outcome: 'ALLOWED',
    });
    this.broadcastAdminState();
    return { ok: true, stationId, revoked: true };
  }

  public restoreAgent(stationId: string) {
    this.store.restoreStation(stationId);
    this.store.recordAudit({
      actor: 'admin',
      action: 'AGENT_RESTORE',
      stationId,
      outcome: 'ALLOWED',
    });
    this.broadcastAdminState();
    return { ok: true, stationId, revoked: false };
  }

  @SubscribeMessage('agent:camera_result')
  handleCameraResult(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const session = this.store.cameraSessions.get(data.sessionId);
    if (!session || session.stationId !== data.stationId) return;
    const allowedClassifications = ['AULA', 'EXTERIOR', 'INTERIOR_NO_CLASIFICADO', 'INDETERMINADO'];
    const classification = allowedClassifications.includes(data.classification)
      ? data.classification
      : 'INDETERMINADO';
    session.status = data.capturedCount === 6 ? 'COMPLETED' : 'FAILED';
    session.capturedCount = Number(data.capturedCount || 0);
    session.classification = classification;
    session.confidence = Math.max(0, Math.min(1, Number(data.confidence || 0)));
    session.evidenceAuthorized = false;
    this.store.cameraSessions.set(session.sessionId, session);
    this.store.recordAudit({
      actor: data.stationId || 'agent',
      action: 'CAMERA_RESULT',
      stationId: data.stationId,
      resource: session.sessionId,
      outcome: 'ALLOWED',
      details: {
        capturedCount: session.capturedCount,
        classification: session.classification,
        confidence: session.confidence,
        evidenceAuthorized: false,
      },
    });
    this.server.emit('admin:camera_result', session);
  }

  @SubscribeMessage('agent:privacy_audit')
  handlePrivacyAudit(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const sessionId = data.details?.sessionId;
    const session = sessionId ? this.store.cameraSessions.get(sessionId) : undefined;
    if (session) {
      if (data.action === 'CAMERA_CONSENT') {
        session.status = data.details?.approved ? 'RUNNING' : 'DENIED';
      } else if (data.action === 'CAMERA_CANCEL') {
        session.status = 'CANCELLED';
      } else if (data.action === 'CAMERA_ERROR' || data.action === 'CAMERA_DENIED') {
        session.status = data.action === 'CAMERA_DENIED' ? 'DENIED' : 'FAILED';
      }
      this.store.cameraSessions.set(session.sessionId, session);
    }
    this.store.recordAudit({
      actor: data.stationId || 'agent',
      action: data.action || 'PRIVACY_EVENT',
      stationId: data.stationId,
      resource: data.details?.sessionId,
      outcome: 'ALLOWED',
      details: data.details || {},
    });
    if (session) this.server.emit('admin:camera_session_state', session);
  }

  @SubscribeMessage('agent:location_result')
  handleLocationResult(@ConnectedSocket() client: Socket, @MessageBody() data: any) {
    if (client.data.role !== 'agent') return;
    const stationId = String(data.stationId || '');
    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    if (!stationId || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      this.store.recordAudit({ actor: stationId || 'agent', action: 'LOCATION_RESULT', stationId, outcome: 'DENIED', details: { reason: 'INVALID_COORDINATES' } });
      return;
    }
    const location = {
      requestId: String(data.requestId || ''),
      stationId,
      latitude,
      longitude,
      accuracyMeters: data.accuracyMeters == null ? null : Number(data.accuracyMeters),
      source: 'WINDOWS_LOCATION' as const,
      timestamp: String(data.timestamp || new Date().toISOString()),
    };
    const station = this.store.stations.get(stationId);
    if (!station) return;
    station.lastLocation = location;
    this.store.stations.set(stationId, station);
    this.store.recordAudit({ actor: stationId, action: 'LOCATION_RESULT', stationId, resource: location.requestId, outcome: 'ALLOWED', details: { accuracyMeters: location.accuracyMeters, source: location.source } });
    this.server.emit('admin:location_ready', location);
    this.broadcastAdminState();
  }

  // ==================== COMANDOS DESDE CONSOLA WEB / CLI ====================

  @SubscribeMessage('admin:dispatch_session')
  handleAdminSession(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'SESSION_DISPATCH');
    const allowedActions = ['LOCK', 'UNLOCK', 'START_TIMED', 'ADD_TIME'];
    if (!allowedActions.includes(body.action)) {
      this.recordAdminAction(client, 'SESSION_DISPATCH', body, 'DENIED', { reason: 'INVALID_ACTION' });
      return { ok: false, error: 'INVALID_ACTION' };
    }
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    if (body.action === 'LOCK') {
      this.server.to(room).emit('cmd:session_lock', {
        message: body.message || 'Estación bloqueada por el administrador.',
      });
    } else if (body.action === 'UNLOCK' || body.action === 'START_TIMED') {
      this.server.to(room).emit('cmd:session_unlock', {
        durationMinutes: Number(body.durationMinutes || 0),
      });
    } else if (body.action === 'ADD_TIME') {
      this.server.to(room).emit('cmd:session_add_time', {
        durationMinutes: Number(body.durationMinutes || 15),
      });
    }
    this.recordAdminAction(client, 'SESSION_DISPATCH', body);
    return { ok: true };
  }

  @SubscribeMessage('admin:dispatch_toast')
  handleAdminToast(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'TOAST_DISPATCH');
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:toast', {
      title: body.title || 'Aviso del Administrador',
      message: body.message || '',
      type: body.type || 'info',
      durationSeconds: body.durationSeconds || 6,
    });
    this.recordAdminAction(client, 'TOAST_DISPATCH', body, 'ALLOWED', { type: body.type || 'info' });
    return { ok: true };
  }

  @SubscribeMessage('admin:dispatch_screenshot')
  handleAdminScreenshot(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'SCREENSHOT_DISPATCH');
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:screenshot', {});
    this.recordAdminAction(client, 'SCREENSHOT_DISPATCH', body);
    return { ok: true };
  }

  @SubscribeMessage('admin:dispatch_policy')
  handleAdminPolicy(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'POLICY_DISPATCH');
    this.store.globalPolicy = {
      ...this.store.globalPolicy,
      ...(body.policy || {}),
    };
    this.store.saveToDisk();
    const room = !body.targetStationId || body.targetStationId === 'ALL'
      ? 'agents:all'
      : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:policy_sync', { policy: this.store.globalPolicy });
    this.broadcastAdminState();
    this.recordAdminAction(client, 'POLICY_DISPATCH', body, 'ALLOWED', { targetStationId: body.targetStationId || 'ALL' });
    return { ok: true, policy: this.store.globalPolicy };
  }

  @SubscribeMessage('admin:dispatch_camera')
  handleAdminCamera(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'CAMERA_DISPATCH');
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:camera_request', {
      sessionId: body.sessionId,
      requestedBy: body.requestedBy || 'admin',
    });
    this.recordAdminAction(client, 'CAMERA_DISPATCH', body);
    return { ok: true };
  }

  @SubscribeMessage('admin:dispatch_location')
  handleAdminLocation(@ConnectedSocket() client: Socket | undefined, @MessageBody() body: any) {
    if (client && client.data.role !== 'admin') return this.denyAdminAction(client, 'LOCATION_DISPATCH');
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:location_request', {
      requestId: body.requestId,
      requestedBy: body.requestedBy || 'admin',
    });
    this.recordAdminAction(client, 'LOCATION_DISPATCH', body);
    return { ok: true };
  }

  handleAdminCameraCancel(body: any) {
    const room = body.targetStationId === 'ALL' ? 'agents:all' : `station:${body.targetStationId}`;
    this.server.to(room).emit('cmd:camera_cancel', { sessionId: body.sessionId });
    return { ok: true };
  }

  public broadcastAdminState() {
    this.server.emit('admin:stations_state', {
      stations: Array.from(this.store.stations.values()),
      infractions: this.store.infractions.slice(0, 100),
      policy: this.store.globalPolicy,
    });
  }

  private readToken(client: Socket, headerName: string): string | undefined {
    const header = client.handshake.headers[headerName];
    if (Array.isArray(header)) return header[0];
    return header || undefined;
  }

  private allowConnection(source: string): boolean {
    const now = Date.now();
    const current = this.connectionWindows.get(source);
    if (!current || now - current.startedAt >= 60_000) {
      this.connectionWindows.set(source, { startedAt: now, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= 20;
  }

  private recordAdminAction(
    client: Socket | undefined,
    action: string,
    body: any,
    outcome: 'ALLOWED' | 'DENIED' = 'ALLOWED',
    details: Record<string, unknown> = {},
  ) {
    this.store.recordAudit({
      actor: client?.data?.actor || body?.__actor || 'admin',
      action,
      stationId: body?.targetStationId && body.targetStationId !== 'ALL' ? body.targetStationId : undefined,
      outcome,
      details: { targetStationId: body?.targetStationId || 'ALL', ...details },
    });
  }

  private denyAdminAction(client: Socket, action: string) {
    this.recordAdminAction(client, action, {}, 'DENIED', { reason: 'UNAUTHORIZED' });
    return { ok: false, error: 'UNAUTHORIZED' };
  }
}
