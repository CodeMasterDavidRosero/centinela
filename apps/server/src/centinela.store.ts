import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { Injectable } from '@nestjs/common';
import { encryptChatContent, encryptSecretContent } from './chat-security';

export type ChatProvider = 'DISCORD' | 'WHATSAPP' | 'TELEGRAM';
export type AdminRole = 'ADMIN' | 'OPERATOR' | 'AUDITOR';

export interface AdminPrincipal {
  actor: string;
  role: AdminRole;
}

export interface ChatIntegrationRecord {
  id: string;
  provider: ChatProvider;
  connectionMethod: 'OAUTH' | 'BOT' | 'WEBHOOK' | 'EXPORT';
  accountLabel: string;
  scopes: string[];
  authorizedTargets: string[];
  retentionDays: number;
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
  oauthCredentialCiphertext?: string;
  oauthCredentialIv?: string;
  oauthCredentialAuthTag?: string;
  connectedAt?: string;
  status: 'ACTIVE' | 'REVOKED';
}

export interface OAuthStateRecord {
  state: string;
  integrationId: string;
  provider: ChatProvider;
  createdAt: number;
  expiresAt: number;
}

export interface EncryptedChatMessageRecord {
  id: string;
  integrationId: string;
  targetId: string;
  ciphertext: string;
  iv: string;
  authTag: string;
  createdAt: string;
  expiresAt: string;
}

export interface AuditRecord {
  id: string;
  actor: string;
  action: string;
  stationId?: string;
  resource?: string;
  outcome: 'ALLOWED' | 'DENIED';
  timestamp: string;
  details?: Record<string, unknown>;
}

export interface CameraSessionRecord {
  sessionId: string;
  stationId: string;
  requestedBy: string;
  purpose: 'ENVIRONMENT_CHECK';
  captureCount: 6;
  intervalSeconds: 10;
  createdAt: string;
  status: 'PENDING' | 'RUNNING' | 'CANCELLED' | 'COMPLETED' | 'DENIED' | 'FAILED';
  capturedCount?: number;
  classification?: 'AULA' | 'EXTERIOR' | 'INTERIOR_NO_CLASIFICADO' | 'INDETERMINADO';
  confidence?: number;
  evidenceAuthorized: false;
}

export interface LocationRecord {
  requestId: string;
  stationId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  source: 'WINDOWS_LOCATION';
  timestamp: string;
}

export interface StationRecord {
  stationId: string;
  hostname: string;
  macAddress: string;
  ipAddress: string;
  windowsUser: string;
  osInfo: string;
  status: 'ONLINE' | 'LOCKED' | 'IN_SESSION' | 'OFFLINE';
  remainingSeconds: number;
  cpuPercent: number;
  ramPercent: number;
  activeWindowTitle: string;
  activeProcessName: string;
  policyAdultBlocked: boolean;
  policyPurchasesBlocked: boolean;
  policyStrictMode: boolean;
  infractionCount: number;
  lastScreenshotUrl?: string;
  lastSeen: string;
  socketId?: string;
  connectionState?: 'CONNECTED' | 'RECONNECTING' | 'DISCONNECTED';
  serverUrl?: string;
  lastConnectError?: string;
  reconnectCount?: number;
  lastNetworkDiagnosticAt?: string;
  lastLocation?: LocationRecord;
}

export interface InfractionRecord {
  id: string;
  stationId: string;
  hostname: string;
  ipAddress: string;
  windowsUser: string;
  category: 'ADULT_CONTENT' | 'PURCHASE_ATTEMPT' | 'PROCESS_TAMPER' | 'FORBIDDEN_APP';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  matchedRule: string;
  windowTitle: string;
  processName: string;
  actionTaken: string;
  screenshotUrl?: string;
  timestamp: string;
  acknowledged: boolean;
}

export interface GlobalPolicyState {
  blockAdult: boolean;
  blockPurchases: boolean;
  strictMode: boolean;
  forceSafeDns: boolean;
  adultDomains: string[];
  purchaseDomains: string[];
  adultKeywords: string[];
  purchaseKeywords: string[];
  forbiddenProcesses: string[];
}

@Injectable()
export class CentinelaStoreService {
  private readonly dataDir = path.resolve(process.env.CENTINELA_DATA_DIR || path.join(process.cwd(), 'data'));
  private readonly screenshotsDir = path.resolve(process.env.CENTINELA_UPLOADS_DIR || path.join(process.cwd(), 'uploads', 'screenshots'));
  private readonly dbFile = path.join(this.dataDir, 'centinela-db.json');

  public stations: Map<string, StationRecord> = new Map();
  public infractions: InfractionRecord[] = [];
  public auditLog: AuditRecord[] = [];
  public chatIntegrations: ChatIntegrationRecord[] = [];
  public cameraSessions: Map<string, CameraSessionRecord> = new Map();
  public revokedStations: Set<string> = new Set();
  public chatMessages: EncryptedChatMessageRecord[] = [];
  private readonly oauthStates = new Map<string, OAuthStateRecord>();
  public globalPolicy: GlobalPolicyState = {
    blockAdult: true,
    blockPurchases: true,
    strictMode: true,
    forceSafeDns: false,
    adultDomains: [
      'pornhub.com', 'xvideos.com', 'xnxx.com', 'onlyfans.com',
      'chaturbate.com', 'stripchat.com', 'redtube.com', 'youporn.com', 'xhamster.com'
    ],
    purchaseDomains: [
      'checkout.stripe.com', 'paypal.com', 'checkout.mercadopago.com.co',
      'checkout.wompi.co', 'registro.pse.com.co', 'betplay.com.co', 'wplay.co'
    ],
    adultKeywords: [
      'pornhub', 'xvideos', 'xnxx', 'onlyfans', 'chaturbate',
      'xxx', 'nsfw', 'sexo en vivo', 'camgirls', 'porno', 'hentai'
    ],
    purchaseKeywords: [
      'checkout', 'finalizar compra', 'pagar con tarjeta', 'comprar robux',
      'buy robux', 'steam checkout', 'añadir fondos a la cartera',
      'pasarela de pago', 'pago pse', 'checkout wompi', 'betplay', 'recargar saldo'
    ],
    forbiddenProcesses: [
      'tor.exe', 'ultrasurf.exe', 'psiphon3.exe', 'cheatengine-x86_64.exe'
    ],
  };

  constructor() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.screenshotsDir, { recursive: true });
    this.loadFromDisk();
    this.purgeExpiredChatMessages();
  }

  public loadFromDisk() {
    if (!fs.existsSync(this.dbFile)) {
      this.saveToDisk();
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.dbFile, 'utf-8'));
      if (Array.isArray(raw.stations)) {
        for (const st of raw.stations) {
          this.stations.set(st.stationId, { ...st, status: 'OFFLINE' });
        }
      }
      if (Array.isArray(raw.infractions)) {
        this.infractions = raw.infractions;
      }
      if (Array.isArray(raw.auditLog)) {
        this.auditLog = raw.auditLog.slice(0, 1000);
      }
      if (Array.isArray(raw.chatIntegrations)) {
        this.chatIntegrations = raw.chatIntegrations.map((integration) => ({
          ...integration,
          retentionDays: Math.max(1, Math.min(30, Number(integration.retentionDays || 7))),
        }));
      }
      if (Array.isArray(raw.chatMessages)) {
        this.chatMessages = raw.chatMessages;
      }
      if (Array.isArray(raw.cameraSessions)) {
        for (const session of raw.cameraSessions) {
          this.cameraSessions.set(session.sessionId, session);
        }
      }
      if (Array.isArray(raw.revokedStations)) {
        this.revokedStations = new Set(raw.revokedStations.map(String));
      }
      if (raw.globalPolicy) {
        this.globalPolicy = { ...this.globalPolicy, ...raw.globalPolicy };
      }
    } catch (e) {
      console.error('[CentinelaStore] Error cargando DB:', e);
    }
  }

  public saveToDisk() {
    try {
      const payload = {
        stations: Array.from(this.stations.values()),
        infractions: this.infractions.slice(0, 500),
        auditLog: this.auditLog.slice(0, 1000),
        chatIntegrations: this.chatIntegrations,
        chatMessages: this.chatMessages,
        cameraSessions: Array.from(this.cameraSessions.values()).slice(-100),
        revokedStations: Array.from(this.revokedStations),
        globalPolicy: this.globalPolicy,
      };
      fs.writeFileSync(this.dbFile, JSON.stringify(payload, null, 2), 'utf-8');
    } catch (e) {
      console.error('[CentinelaStore] Error guardando DB:', e);
    }
  }

  public recordAudit(entry: Omit<AuditRecord, 'id' | 'timestamp'>) {
    this.auditLog.unshift({
      ...entry,
      id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    });
    this.auditLog = this.auditLog.slice(0, 1000);
    this.saveToDisk();
  }

  public isAgentTokenValid(token?: string, stationId?: string): boolean {
    if (!token || (stationId && this.revokedStations.has(stationId))) return false;
    const agentRecords = this.getTokenRecords('CENTINELA_AGENT_TOKEN_RECORDS');
    if (agentRecords.length > 0) {
      return agentRecords.some((record) =>
        this.safeTokenEqual(record.token, token) &&
        (stationId === undefined || !record.stationId || record.stationId === stationId) &&
        this.isTokenRecordActive(record),
      );
    }
    if (this.isTokenInEnv(token, 'CENTINELA_AGENT_TOKENS', 'CENTINELA_AGENT_TOKEN')) return true;
    const rawDeviceTokens = process.env.CENTINELA_AGENT_DEVICE_TOKENS;
    if (!rawDeviceTokens) return false;
    try {
      const deviceTokens = JSON.parse(rawDeviceTokens) as Record<string, string>;
      const candidates = stationId ? [deviceTokens[stationId]] : Object.values(deviceTokens);
      return candidates.some((candidate) => candidate && this.safeTokenEqual(candidate, token));
    } catch {
      return false;
    }
  }

  public isAdminTokenValid(token?: string): boolean {
    const adminRecords = this.getTokenRecords('CENTINELA_ADMIN_TOKEN_RECORDS');
    if (adminRecords.length > 0) {
      return adminRecords.some((record) => this.safeTokenEqual(record.token, token || '') && this.isTokenRecordActive(record));
    }
    return this.isTokenInEnv(token, 'CENTINELA_ADMIN_TOKENS', 'CENTINELA_ADMIN_TOKEN');
  }

  public getAdminActor(token?: string): string {
    return this.getAdminPrincipal(token).actor;
  }

  public getAdminPrincipal(token?: string): AdminPrincipal {
    const record = this.getTokenRecords('CENTINELA_ADMIN_TOKEN_RECORDS').find(
      (item) => this.safeTokenEqual(item.token, token || '') && this.isTokenRecordActive(item),
    );
    return {
      actor: record?.actor || 'admin',
      role: (record?.role as AdminRole) || 'ADMIN',
    };
  }

  private getTokenRecords(envName: string): Array<{ token: string; stationId?: string; actor?: string; role?: AdminRole; expiresAt?: string }> {
    const raw = process.env[envName];
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((record) => record && typeof record.token === 'string');
    } catch {
      return [];
    }
  }

  private isTokenRecordActive(record: { expiresAt?: string }): boolean {
    if (!record.expiresAt) return true;
    const expiry = Date.parse(record.expiresAt);
    return Number.isFinite(expiry) && expiry > Date.now();
  }

  private isTokenInEnv(token: string | undefined, listName: string, fallbackName: string): boolean {
    if (!token) return false;
    const configured = [
      ...(process.env[listName] || '').split(',').map((value) => value.trim()).filter(Boolean),
      process.env[fallbackName] || '',
    ].filter(Boolean);
    return configured.some((candidate) => {
      return this.safeTokenEqual(candidate, token);
    });
  }

  private safeTokenEqual(expected: string, actual: string): boolean {
    const left = Buffer.from(expected);
    const right = Buffer.from(actual);
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  }

  public createChatIntegration(input: {
    provider: ChatProvider;
    connectionMethod: 'OAUTH' | 'BOT' | 'WEBHOOK' | 'EXPORT';
    accountLabel: string;
    scopes: string[];
    authorizedTargets: string[];
    retentionDays: number;
  }): ChatIntegrationRecord {
    const record: ChatIntegrationRecord = {
      id: `CHAT-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      ...input,
      createdAt: new Date().toISOString(),
      status: 'ACTIVE',
    };
    this.chatIntegrations.unshift(record);
    this.saveToDisk();
    return record;
  }

  public revokeChatIntegration(id: string): ChatIntegrationRecord | undefined {
    const record = this.chatIntegrations.find((item) => item.id === id && item.status === 'ACTIVE');
    if (!record) return undefined;
    record.status = 'REVOKED';
    record.revokedAt = new Date().toISOString();
    delete record.oauthCredentialCiphertext;
    delete record.oauthCredentialIv;
    delete record.oauthCredentialAuthTag;
    delete record.connectedAt;
    this.saveToDisk();
    return record;
  }

  public publicChatIntegration(record: ChatIntegrationRecord) {
    return {
      id: record.id,
      provider: record.provider,
      connectionMethod: record.connectionMethod,
      accountLabel: record.accountLabel,
      scopes: record.scopes,
      authorizedTargets: record.authorizedTargets,
      retentionDays: record.retentionDays,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
      revokedAt: record.revokedAt,
      connectedAt: record.connectedAt,
      status: record.status,
      oauthConnected: Boolean(record.oauthCredentialCiphertext),
    };
  }

  public publicChatIntegrations() {
    return this.chatIntegrations.map((record) => this.publicChatIntegration(record));
  }

  public deleteChatIntegration(id: string): boolean {
    const before = this.chatIntegrations.length;
    this.chatIntegrations = this.chatIntegrations.filter((item) => item.id !== id);
    const messagesBefore = this.chatMessages.length;
    this.chatMessages = this.chatMessages.filter((message) => message.integrationId !== id);
    if (this.chatIntegrations.length === before && this.chatMessages.length === messagesBefore) return false;
    this.saveToDisk();
    return true;
  }

  public storeChatMessage(input: {
    integrationId: string;
    targetId: string;
    content: string;
  }): EncryptedChatMessageRecord | undefined {
    const integration = this.chatIntegrations.find((item) => item.id === input.integrationId && item.status === 'ACTIVE');
    if (!integration || !integration.authorizedTargets.includes(input.targetId)) return undefined;
    const encrypted = encryptChatContent(input.content);
    if (!encrypted) return undefined;
    const now = Date.now();
    const record: EncryptedChatMessageRecord = {
      id: `MSG-${now}-${crypto.randomBytes(3).toString('hex')}`,
      integrationId: input.integrationId,
      targetId: input.targetId,
      ...encrypted,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + integration.retentionDays * 86_400_000).toISOString(),
    };
    this.chatMessages.unshift(record);
    this.purgeExpiredChatMessages(false);
    this.saveToDisk();
    return record;
  }

  public purgeExpiredChatMessages(save = true): number {
    const now = Date.now();
    const before = this.chatMessages.length;
    this.chatMessages = this.chatMessages.filter((message) => Date.parse(message.expiresAt) > now);
    const deleted = before - this.chatMessages.length;
    if (deleted > 0 && save) this.saveToDisk();
    return deleted;
  }

  public deleteChatMessages(integrationId: string): number {
    const before = this.chatMessages.length;
    this.chatMessages = this.chatMessages.filter((message) => message.integrationId !== integrationId);
    const deleted = before - this.chatMessages.length;
    if (deleted > 0) this.saveToDisk();
    return deleted;
  }

  public createOAuthState(integrationId: string, provider: ChatProvider): OAuthStateRecord {
    const now = Date.now();
    const state: OAuthStateRecord = {
      state: crypto.randomBytes(32).toString('base64url'),
      integrationId,
      provider,
      createdAt: now,
      expiresAt: now + 10 * 60_000,
    };
    this.oauthStates.set(state.state, state);
    return state;
  }

  public consumeOAuthState(stateValue: string, integrationId: string): OAuthStateRecord | undefined {
    const state = this.oauthStates.get(stateValue);
    this.oauthStates.delete(stateValue);
    if (!state || state.integrationId !== integrationId || state.expiresAt <= Date.now()) return undefined;
    return state;
  }

  public saveOAuthCredentials(integrationId: string, credentials: Record<string, unknown>): boolean {
    const encrypted = encryptSecretContent(JSON.stringify(credentials));
    const integration = this.chatIntegrations.find((item) => item.id === integrationId && item.status === 'ACTIVE');
    if (!encrypted || !integration) return false;
    integration.oauthCredentialCiphertext = encrypted.ciphertext;
    integration.oauthCredentialIv = encrypted.iv;
    integration.oauthCredentialAuthTag = encrypted.authTag;
    integration.connectedAt = new Date().toISOString();
    this.saveToDisk();
    return true;
  }

  public createCameraSession(stationId: string, requestedBy: string): CameraSessionRecord {
    const session: CameraSessionRecord = {
      sessionId: `CAM-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      stationId,
      requestedBy,
      purpose: 'ENVIRONMENT_CHECK',
      captureCount: 6,
      intervalSeconds: 10,
      createdAt: new Date().toISOString(),
      status: 'PENDING',
      evidenceAuthorized: false,
    };
    this.cameraSessions.set(session.sessionId, session);
    this.saveToDisk();
    return session;
  }

  public revokeStation(stationId: string) {
    this.revokedStations.add(stationId);
    const station = this.stations.get(stationId);
    if (station) {
      station.status = 'OFFLINE';
      this.stations.set(stationId, station);
    }
    this.saveToDisk();
  }

  public restoreStation(stationId: string) {
    this.revokedStations.delete(stationId);
    this.saveToDisk();
  }

  public saveScreenshot(stationId: string, base64Data?: string): string | undefined {
    if (!base64Data) return undefined;
    try {
      const clean = base64Data.replace(/^data:image\/\w+;base64,/, '');
      const stationFolder = path.join(this.screenshotsDir, stationId);
      fs.mkdirSync(stationFolder, { recursive: true });
      const filename = `${Date.now()}.webp`;
      const fullPath = path.join(stationFolder, filename);
      fs.writeFileSync(fullPath, Buffer.from(clean, 'base64'));
      return `/uploads/screenshots/${stationId}/${filename}`;
    } catch (e) {
      console.error('[CentinelaStore] Error guardando captura:', e);
      return undefined;
    }
  }
}
