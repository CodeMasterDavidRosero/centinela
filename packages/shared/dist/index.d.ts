export type StationStatus = 'ONLINE' | 'LOCKED' | 'IN_SESSION' | 'OFFLINE';
export type InfractionCategory = 'ADULT_CONTENT' | 'PURCHASE_ATTEMPT' | 'PROCESS_TAMPER' | 'FORBIDDEN_APP';
export type InfractionSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ToastType = 'info' | 'warn' | 'alert';
export interface StationPolicy {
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
export interface AgentRegisterPayload {
    stationId: string;
    hostname: string;
    macAddress: string;
    ipAddress: string;
    windowsUser: string;
    osInfo: string;
    agentVersion: string;
    isElevated: boolean;
}
export interface AgentHeartbeatPayload {
    stationId: string;
    hostname: string;
    ipAddress: string;
    windowsUser: string;
    status: StationStatus;
    remainingSeconds: number;
    cpuPercent: number;
    ramPercent: number;
    activeWindowTitle: string;
    activeProcessName: string;
    policyAdultBlocked: boolean;
    policyPurchasesBlocked: boolean;
    policyStrictMode: boolean;
    timestamp: string;
}
export interface InfractionReportPayload {
    stationId: string;
    hostname: string;
    ipAddress: string;
    windowsUser: string;
    category: InfractionCategory;
    severity: InfractionSeverity;
    matchedRule: string;
    windowTitle: string;
    processName: string;
    actionTaken: string;
    timestamp: string;
    screenshotBase64?: string;
}
export interface ScreenshotResponsePayload {
    stationId: string;
    hostname: string;
    timestamp: string;
    reason: 'MANUAL_REQUEST' | 'INFRACTION_EVIDENCE';
    imageBase64: string;
}
export interface SessionCommandPayload {
    targetStationId: string | 'ALL';
    action: 'LOCK' | 'UNLOCK' | 'START_TIMED' | 'ADD_TIME' | 'PAUSE';
    durationMinutes?: number;
    message?: string;
    emergencyPinHash?: string;
}
export interface ToastCommandPayload {
    targetStationId: string | 'ALL';
    title: string;
    message: string;
    type: ToastType;
    durationSeconds?: number;
}
export interface PolicyUpdateCommandPayload {
    targetStationId: string | 'ALL';
    policy: Partial<StationPolicy>;
}
export type CameraClassification = 'AULA' | 'EXTERIOR' | 'INTERIOR_NO_CLASIFICADO' | 'INDETERMINADO';
export interface CameraConsentSession {
    sessionId: string;
    stationId: string;
    requestedBy: string;
    purpose: 'ENVIRONMENT_CHECK';
    captureCount: 6;
    intervalSeconds: 10;
    consentedAt: string;
    expiresAt: string;
    status: 'PENDING' | 'APPROVED' | 'RUNNING' | 'CANCELLED' | 'COMPLETED' | 'EXPIRED' | 'DENIED';
}
export interface CameraResultPayload {
    sessionId: string;
    stationId: string;
    classification: CameraClassification;
    confidence: number;
    evidenceAuthorized: boolean;
    capturedAt: string;
}
export type ChatProvider = 'DISCORD' | 'WHATSAPP' | 'TELEGRAM';
export interface ChatIntegration {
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
    status: 'ACTIVE' | 'REVOKED';
}
export type AdminRole = 'ADMIN' | 'OPERATOR' | 'AUDITOR';
export interface RemoteConnectionConfig {
    serverUrl: string;
    transport: 'HTTPS_WSS' | 'HTTP_WS_LAN_ONLY';
    vpnNetwork?: 'WIREGUARD' | 'TAILSCALE' | 'HEADSCALE' | 'OTHER';
    udpDiscovery: 'LAN_ONLY';
    tokenRotationHours: number;
}
export interface LocationReading {
    requestId: string;
    stationId: string;
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    source: 'WINDOWS_LOCATION';
    timestamp: string;
}
export declare enum CentinelaEvents {
    AGENT_REGISTER = "agent:register",
    AGENT_HEARTBEAT = "agent:heartbeat",
    CLIENT_INFRACTION = "agent:infraction",
    AGENT_SCREENSHOT_RESULT = "agent:screenshot_result",
    AGENT_TIME_REQUEST = "agent:time_request",
    CMD_SESSION_LOCK = "cmd:session_lock",
    CMD_SESSION_UNLOCK = "cmd:session_unlock",
    CMD_SESSION_ADD_TIME = "cmd:session_add_time",
    CMD_TOAST = "cmd:toast",
    CMD_SCREENSHOT = "cmd:screenshot",
    CMD_POLICY_SYNC = "cmd:policy_sync",
    CMD_KILL_PROCESS = "cmd:kill_process",
    ADMIN_STATIONS_STATE = "admin:stations_state",
    ADMIN_INFRACTION_ALERT = "admin:infraction_alert",
    ADMIN_SCREENSHOT_READY = "admin:screenshot_ready",
    ADMIN_DISPATCH_SESSION = "admin:dispatch_session",
    ADMIN_DISPATCH_TOAST = "admin:dispatch_toast",
    ADMIN_DISPATCH_SCREENSHOT = "admin:dispatch_screenshot",
    ADMIN_DISPATCH_POLICY = "admin:dispatch_policy",
    ADMIN_CAMERA_REQUEST = "admin:camera_request",
    ADMIN_CAMERA_CANCEL = "admin:camera_cancel",
    AGENT_CAMERA_CONSENT_REQUEST = "agent:camera_consent_request",
    AGENT_CAMERA_RESULT = "agent:camera_result",
    AGENT_LOCATION_RESULT = "agent:location_result",
    ADMIN_DISPATCH_LOCATION = "admin:dispatch_location"
}
