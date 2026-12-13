import { Body, Controller, Delete, ForbiddenException, Get, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { CentinelaStoreService } from './centinela.store';
import { CentinelaGateway } from './centinela.gateway';

@Controller('api')
export class CentinelaController {
  constructor(
    private readonly store: CentinelaStoreService,
    private readonly gateway: CentinelaGateway,
  ) {}

  @Get('state')
  getState(@Headers('x-centinela-admin-token') token?: string) {
    this.requireAdmin(token, 'GET_STATE');
    return {
      stations: Array.from(this.store.stations.values()),
      infractions: this.store.infractions.slice(0, 100),
      policy: this.store.globalPolicy,
      integrations: this.store.publicChatIntegrations(),
    };
  }

  @Post('session')
  dispatchSession(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'DISPATCH_SESSION');
    return this.gateway.handleAdminSession(undefined, { ...body, __actor: actor });
  }

  @Post('toast')
  dispatchToast(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'DISPATCH_TOAST');
    return this.gateway.handleAdminToast(undefined, { ...body, __actor: actor });
  }

  @Post('screenshot')
  dispatchScreenshot(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'DISPATCH_SCREENSHOT');
    return this.gateway.handleAdminScreenshot(undefined, { ...body, __actor: actor });
  }

  @Post('policy')
  dispatchPolicy(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'DISPATCH_POLICY');
    return this.gateway.handleAdminPolicy(undefined, { ...body, __actor: actor });
  }

  @Post('infractions/:id/ack')
  acknowledgeInfraction(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'ACKNOWLEDGE_INFRACTION');
    const item = this.store.infractions.find((i) => i.id === id);
    if (item) {
      item.acknowledged = true;
      this.store.saveToDisk();
      this.gateway.broadcastAdminState();
    }
    this.store.recordAudit({ actor, action: 'ACKNOWLEDGE_INFRACTION', resource: id, outcome: item ? 'ALLOWED' : 'DENIED' });
    return { ok: true };
  }

  @Post('agents/:stationId/revoke')
  revokeAgent(@Param('stationId') stationId: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'AGENT_REVOKE');
    this.store.recordAudit({ actor, action: 'AGENT_REVOKE_REQUEST', stationId, outcome: 'ALLOWED' });
    return this.gateway.revokeAgent(stationId);
  }

  @Post('agents/:stationId/restore')
  restoreAgent(@Param('stationId') stationId: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'AGENT_RESTORE');
    this.store.recordAudit({ actor, action: 'AGENT_RESTORE_REQUEST', stationId, outcome: 'ALLOWED' });
    return this.gateway.restoreAgent(stationId);
  }

  @Post('location/request')
  requestLocation(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'LOCATION_REQUEST');
    const stationId = String(body?.stationId || '');
    if (!stationId) return { ok: false, error: 'STATION_REQUIRED' };
    const requestId = `LOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    this.store.recordAudit({ actor, action: 'LOCATION_REQUEST', stationId, resource: requestId, outcome: 'ALLOWED' });
    const result = this.gateway.handleAdminLocation(undefined, {
      targetStationId: stationId,
      requestId,
      requestedBy: actor,
    });
    return { ...result, requestId, stationId };
  }

  @Delete('stations/:stationId/location-history')
  deleteLocationHistory(@Param('stationId') stationId: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'LOCATION_HISTORY_DELETE');
    const station = this.store.stations.get(stationId);
    if (station) {
      delete station.lastLocation;
      this.store.stations.set(stationId, station);
      this.store.saveToDisk();
    }
    this.store.recordAudit({ actor, action: 'LOCATION_HISTORY_DELETE', stationId, outcome: 'ALLOWED' });
    this.gateway.broadcastAdminState();
    return { ok: true, stationId, deleted: true };
  }

  @Get('audit')
  getAudit(@Headers('x-centinela-admin-token') token?: string) {
    this.requireAdmin(token, 'GET_AUDIT');
    return this.store.auditLog;
  }

  @Get('camera/sessions')
  listCameraSessions(@Headers('x-centinela-admin-token') token?: string) {
    this.requireAdmin(token, 'LIST_CAMERA_SESSIONS');
    return Array.from(this.store.cameraSessions.values());
  }

  @Get('camera/session/:id')
  getCameraSession(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'VIEW_CAMERA_SESSION');
    const session = this.store.cameraSessions.get(id);
    if (!session) return { ok: false, error: 'SESSION_NOT_FOUND' };
    this.store.recordAudit({
      actor,
      action: 'CAMERA_SESSION_VIEW',
      stationId: session.stationId,
      resource: id,
      outcome: 'ALLOWED',
    });
    return session;
  }

  @Post('camera/session')
  requestCameraSession(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'REQUEST_CAMERA_SESSION');
    const stationId = String(body?.stationId || '');
    if (!stationId) return { ok: false, error: 'STATION_REQUIRED' };
    const session = this.store.createCameraSession(stationId, actor);
    this.store.recordAudit({
      actor,
      action: 'CAMERA_SESSION_REQUEST',
      stationId,
      resource: session.sessionId,
      outcome: 'ALLOWED',
      details: { captureCount: 6, intervalSeconds: 10, evidenceAuthorized: false },
    });
    const result = this.gateway.handleAdminCamera(undefined, {
      targetStationId: stationId,
      sessionId: session.sessionId,
      requestedBy: actor,
    });
    return { ...result, session };
  }

  @Post('camera/session/:id/cancel')
  cancelCameraSession(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'CANCEL_CAMERA_SESSION');
    const session = this.store.cameraSessions.get(id);
    if (!session) return { ok: false, error: 'SESSION_NOT_FOUND' };
    session.status = 'CANCELLED';
    this.store.cameraSessions.set(id, session);
    this.store.recordAudit({
      actor,
      action: 'CAMERA_SESSION_CANCEL',
      stationId: session.stationId,
      resource: id,
      outcome: 'ALLOWED',
    });
    return this.gateway.handleAdminCameraCancel({
      targetStationId: session.stationId,
      sessionId: id,
    });
  }

  @Get('integrations')
  listIntegrations(@Headers('x-centinela-admin-token') token?: string) {
    this.requireAdmin(token, 'LIST_INTEGRATIONS');
    this.store.purgeExpiredChatMessages();
    return this.store.publicChatIntegrations();
  }

  @Get('integrations/:id/consent-summary')
  getIntegrationConsentSummary(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'VIEW_INTEGRATION_SCOPE');
    const integration = this.store.chatIntegrations.find((item) => item.id === id && item.status === 'ACTIVE');
    if (!integration) return { ok: false, error: 'INTEGRATION_NOT_FOUND_OR_REVOKED' };
    this.store.recordAudit({
      actor,
      action: 'CHAT_INTEGRATION_SCOPE_VIEW',
      resource: id,
      outcome: 'ALLOWED',
      details: { scopes: integration.scopes, authorizedTargets: integration.authorizedTargets },
    });
    return {
      ok: true,
      integrationId: integration.id,
      provider: integration.provider,
      connectionMethod: integration.connectionMethod,
      scopes: integration.scopes,
      authorizedTargets: integration.authorizedTargets,
      privateMessages: false,
    };
  }

  @Post('integrations')
  createIntegration(@Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'CREATE_INTEGRATION');
    const provider = String(body?.provider || '').toUpperCase();
    const allowedProviders = ['DISCORD', 'WHATSAPP', 'TELEGRAM'];
    if (!allowedProviders.includes(provider)) {
      return { ok: false, error: 'PROVIDER_NOT_SUPPORTED' };
    }

    const connectionMethod = String(body?.connectionMethod || '').toUpperCase();
    const allowedMethods = ['OAUTH', 'BOT', 'WEBHOOK', 'EXPORT'];
    if (!allowedMethods.includes(connectionMethod)) {
      return { ok: false, error: 'OFFICIAL_CONNECTION_METHOD_REQUIRED' };
    }
    const scopes = Array.isArray(body?.scopes) ? body.scopes.map(String) : [];
    const authorizedTargets = Array.isArray(body?.authorizedTargets)
      ? body.authorizedTargets.map(String).filter(Boolean)
      : [];
    const unsafeScope = scopes.find((scope) => /(^|[.:_])(dm|private|clipboard|keyboard|window|scrape)/i.test(scope));
    if (!body?.accountLabel || scopes.length === 0 || authorizedTargets.length === 0) {
      return { ok: false, error: 'EXPLICIT_SCOPE_AND_TARGETS_REQUIRED' };
    }
    if (unsafeScope) return { ok: false, error: 'PRIVATE_OR_DEVICE_SCRAPING_SCOPE_NOT_ALLOWED' };
    if (body.accessToken || body.refreshToken || body.botToken || body.webhookSecret) {
      return { ok: false, error: 'CREDENTIALS_MUST_NOT_BE_SENT_TO_METADATA_ENDPOINT' };
    }
    const retentionDays = Math.max(1, Math.min(30, Number(body.retentionDays || 7)));

    const integration = this.store.createChatIntegration({
      provider: provider as 'DISCORD' | 'WHATSAPP' | 'TELEGRAM',
      connectionMethod: connectionMethod as 'OAUTH' | 'BOT' | 'WEBHOOK' | 'EXPORT',
      accountLabel: String(body.accountLabel),
      scopes,
      authorizedTargets,
      retentionDays,
    });
    this.store.recordAudit({
      actor,
      action: 'CHAT_INTEGRATION_CREATE',
      resource: integration.id,
      outcome: 'ALLOWED',
      details: { provider, connectionMethod, scopes, authorizedTargets, retentionDays },
    });
    return { ok: true, integration: this.store.publicChatIntegration(integration) };
  }

  @Post('integrations/:id/messages')
  storeIntegrationMessage(@Param('id') id: string, @Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'CHAT_MESSAGE_STORE');
    const targetId = String(body?.targetId || '');
    const content = String(body?.content || '');
    if (!targetId || !content) return { ok: false, error: 'TARGET_AND_CONTENT_REQUIRED' };
    const record = this.store.storeChatMessage({ integrationId: id, targetId, content });
    if (!record) return { ok: false, error: 'TARGET_NOT_AUTHORIZED_OR_ENCRYPTION_KEY_MISSING' };
    this.store.recordAudit({ actor, action: 'CHAT_MESSAGE_STORE', resource: record.id, outcome: 'ALLOWED', details: { integrationId: id, targetId, expiresAt: record.expiresAt } });
    return { ok: true, message: { id: record.id, integrationId: id, targetId, createdAt: record.createdAt, expiresAt: record.expiresAt } };
  }

  @Post('integrations/:id/oauth/start')
  startOAuth(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'OAUTH_START');
    const integration = this.store.chatIntegrations.find((item) => item.id === id && item.status === 'ACTIVE');
    if (!integration) return { ok: false, error: 'INTEGRATION_NOT_FOUND_OR_REVOKED' };
    if (integration.connectionMethod !== 'OAUTH') return { ok: false, error: 'INTEGRATION_IS_NOT_OAUTH' };
    const prefix = `CENTINELA_${integration.provider}_OAUTH_`;
    const authEndpoint = process.env[`${prefix}AUTH_URL`];
    const clientId = process.env[`${prefix}CLIENT_ID`];
    const redirectUri = process.env[`${prefix}REDIRECT_URI`];
    if (!authEndpoint || !clientId || !redirectUri) return { ok: false, error: 'OAUTH_PROVIDER_CONFIG_MISSING' };
    if (!this.isSecureOAuthUrl(authEndpoint) || !this.isSecureOAuthUrl(redirectUri, true)) {
      return { ok: false, error: 'OAUTH_PROVIDER_CONFIG_MUST_USE_HTTPS' };
    }
    const oauthState = this.store.createOAuthState(id, integration.provider);
    const authorizationUrl = new URL(authEndpoint);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('client_id', clientId);
    authorizationUrl.searchParams.set('redirect_uri', redirectUri);
    authorizationUrl.searchParams.set('scope', integration.scopes.join(' '));
    authorizationUrl.searchParams.set('state', oauthState.state);
    authorizationUrl.searchParams.set('prompt', 'consent');
    this.store.recordAudit({ actor, action: 'OAUTH_START', resource: id, outcome: 'ALLOWED', details: { provider: integration.provider, scopes: integration.scopes, targets: integration.authorizedTargets } });
    return { ok: true, authorizationUrl: authorizationUrl.toString(), stateExpiresAt: new Date(oauthState.expiresAt).toISOString() };
  }

  @Post('integrations/:id/oauth/callback')
  async completeOAuth(@Param('id') id: string, @Body() body: any, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'OAUTH_CALLBACK');
    const state = String(body?.state || '');
    const code = String(body?.code || '');
    if (!state || !code) return { ok: false, error: 'OAUTH_STATE_AND_CODE_REQUIRED' };
    const oauthState = this.store.consumeOAuthState(state, id);
    if (!oauthState) return { ok: false, error: 'OAUTH_STATE_INVALID_OR_EXPIRED' };
    const prefix = `CENTINELA_${oauthState.provider}_OAUTH_`;
    const tokenEndpoint = process.env[`${prefix}TOKEN_URL`];
    const clientId = process.env[`${prefix}CLIENT_ID`];
    const clientSecret = process.env[`${prefix}CLIENT_SECRET`];
    const redirectUri = process.env[`${prefix}REDIRECT_URI`];
    if (!tokenEndpoint || !clientId || !clientSecret || !redirectUri) return { ok: false, error: 'OAUTH_TOKEN_CONFIG_MISSING' };
    if (!this.isSecureOAuthUrl(tokenEndpoint) || !this.isSecureOAuthUrl(redirectUri, true)) {
      return { ok: false, error: 'OAUTH_PROVIDER_CONFIG_MUST_USE_HTTPS' };
    }
    try {
      const response = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri }),
      });
      if (!response.ok) return { ok: false, error: 'OAUTH_TOKEN_EXCHANGE_FAILED', providerStatus: response.status };
      const payload = await response.json() as any;
      if (!payload.access_token && !payload.refresh_token) return { ok: false, error: 'OAUTH_TOKEN_RESPONSE_INVALID' };
      const saved = this.store.saveOAuthCredentials(id, {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token,
        tokenType: payload.token_type,
        expiresIn: payload.expires_in,
      });
      if (!saved) return { ok: false, error: 'OAUTH_CREDENTIAL_ENCRYPTION_KEY_MISSING' };
      this.store.recordAudit({ actor, action: 'OAUTH_CALLBACK', resource: id, outcome: 'ALLOWED', details: { provider: oauthState.provider } });
      return { ok: true, connected: true };
    } catch (error) {
      this.store.recordAudit({ actor, action: 'OAUTH_CALLBACK', resource: id, outcome: 'DENIED', details: { reason: error instanceof Error ? error.name : 'NETWORK_ERROR' } });
      return { ok: false, error: 'OAUTH_TOKEN_EXCHANGE_NETWORK_ERROR' };
    }
  }

  @Delete('integrations/:id/messages')
  deleteIntegrationMessages(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'CHAT_MESSAGE_DELETE');
    const deleted = this.store.deleteChatMessages(id);
    this.store.recordAudit({ actor, action: 'CHAT_MESSAGE_DELETE', resource: id, outcome: 'ALLOWED', details: { deleted } });
    return { ok: true, integrationId: id, deleted };
  }

  @Post('integrations/:id/revoke')
  revokeIntegration(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'REVOKE_INTEGRATION');
    const integration = this.store.revokeChatIntegration(id);
    if (!integration) return { ok: false, error: 'INTEGRATION_NOT_FOUND_OR_ALREADY_REVOKED' };
    this.store.recordAudit({
      actor,
      action: 'CHAT_INTEGRATION_REVOKE',
      resource: id,
      outcome: 'ALLOWED',
    });
    return { ok: true, integration: this.store.publicChatIntegration(integration) };
  }

  @Delete('integrations/:id')
  deleteIntegration(@Param('id') id: string, @Headers('x-centinela-admin-token') token?: string) {
    const actor = this.requireAdmin(token, 'DELETE_INTEGRATION');
    const deleted = this.store.deleteChatIntegration(id);
    if (!deleted) return { ok: false, error: 'INTEGRATION_NOT_FOUND' };
    this.store.recordAudit({
      actor,
      action: 'CHAT_INTEGRATION_DELETE',
      resource: id,
      outcome: 'ALLOWED',
    });
    return { ok: true, deleted: id };
  }

  private requireAdmin(token: string | undefined, action: string): string {
    if (this.store.isAdminTokenValid(token)) {
      const principal = this.store.getAdminPrincipal(token);
      if (!this.roleAllows(principal.role, action)) {
        this.store.recordAudit({ actor: principal.actor, action, outcome: 'DENIED', details: { reason: 'ROLE_NOT_ALLOWED', role: principal.role } });
        throw new ForbiddenException('Role is not allowed for this action');
      }
      return principal.actor;
    }
    this.store.recordAudit({ actor: 'http', action, outcome: 'DENIED' });
    throw new UnauthorizedException('Admin authentication required');
  }

  private isSecureOAuthUrl(value: string, allowLocalHttp = false): boolean {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:') return true;
      return allowLocalHttp && url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    } catch {
      return false;
    }
  }

  private roleAllows(role: 'ADMIN' | 'OPERATOR' | 'AUDITOR', action: string): boolean {
    if (role === 'ADMIN') return true;
    if (role === 'AUDITOR') {
      return ['GET_STATE', 'GET_AUDIT', 'LIST_CAMERA_SESSIONS', 'VIEW_CAMERA_SESSION', 'LIST_INTEGRATIONS', 'VIEW_INTEGRATION_SCOPE'].includes(action);
    }
    return [
      'GET_STATE', 'DISPATCH_SESSION', 'DISPATCH_TOAST', 'DISPATCH_SCREENSHOT', 'DISPATCH_POLICY',
      'REQUEST_CAMERA_SESSION', 'CANCEL_CAMERA_SESSION', 'LOCATION_REQUEST', 'LOCATION_HISTORY_DELETE',
      'LIST_CAMERA_SESSIONS', 'VIEW_CAMERA_SESSION',
    ].includes(action);
  }
}
