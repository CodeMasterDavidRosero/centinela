import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { io, Socket } from 'socket.io-client';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-screen bg-slate-950 text-slate-100 font-sans">
      <!-- Top Navbar -->
      <header class="border-b border-slate-800 bg-slate-900/80 backdrop-blur px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <div class="h-10 w-10 rounded-xl bg-violet-600 flex items-center justify-center font-bold text-xl shadow-lg shadow-violet-600/30">
            ⚡
          </div>
          <div>
            <h1 class="text-xl font-bold tracking-tight text-white">CENTINELA <span class="text-emerald-400 text-xs font-mono uppercase px-2 py-0.5 bg-emerald-950 border border-emerald-700 rounded-full ml-2">Host Console v1.0</span></h1>
            <p class="text-xs text-slate-400">Control de Sesiones Cibercafé, Bloqueo Remoto, Toasts y Auditoría de Infracciones</p>
          </div>
        </div>

        <!-- Global Quick Controls -->
        <div class="flex flex-wrap items-center gap-3">
          <button (click)="togglePolicy('blockAdult')"
                  [class]="policy.blockAdult ? 'bg-rose-600/20 border-rose-500 text-rose-300' : 'bg-slate-800 border-slate-700 text-slate-400'"
                  class="px-3 py-1.5 rounded-lg border text-xs font-semibold transition">
            🔞 Bloqueo Adulto: {{ policy.blockAdult ? 'ACTIVO' : 'INACTIVO' }}
          </button>
          <button (click)="togglePolicy('blockPurchases')"
                  [class]="policy.blockPurchases ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-400'"
                  class="px-3 py-1.5 rounded-lg border text-xs font-semibold transition">
            💳 Bloqueo Compras: {{ policy.blockPurchases ? 'ACTIVO' : 'INACTIVO' }}
          </button>
          <button (click)="togglePolicy('strictMode')"
                  [class]="policy.strictMode ? 'bg-violet-600/20 border-violet-500 text-violet-300' : 'bg-slate-800 border-slate-700 text-slate-400'"
                  class="px-3 py-1.5 rounded-lg border text-xs font-semibold transition">
            🛡️ Modo Estricto (Auto-Close): {{ policy.strictMode ? 'ON' : 'OFF' }}
          </button>
          <button (click)="lockAll()" class="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">
            🔒 Bloquear Todo
          </button>
          <button (click)="unlockAll()" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 text-xs font-bold">
            🔓 Desbloquear Todo
          </button>
        </div>
      </header>

      <!-- Main Grid -->
      <main class="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section class="lg:col-span-12 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-bold uppercase tracking-wider text-slate-300">Integraciones autorizadas</h2>
              <p class="text-xs text-slate-500">OAuth, alcance consentido, revocación y eliminación de datos.</p>
            </div>
            <button (click)="loadIntegrations()" class="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg">Actualizar</button>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-4 gap-2">
            <div class="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"><div class="text-[10px] uppercase tracking-wider text-slate-500">Agentes visibles</div><div class="font-mono font-bold text-slate-200">{{ stations.length }}</div></div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"><div class="text-[10px] uppercase tracking-wider text-slate-500">Online</div><div class="font-mono font-bold text-emerald-300">{{ onlineStations }}/{{ stations.length }}</div></div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"><div class="text-[10px] uppercase tracking-wider text-slate-500">Conectados</div><div class="font-mono font-bold text-sky-300">{{ connectedStations }}/{{ stations.length }}</div></div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2"><div class="text-[10px] uppercase tracking-wider text-slate-500">TLS/VPN · reconectando</div><div class="font-mono font-bold text-violet-300">{{ secureStations }} · {{ reconnectingStations }}</div></div>
          </div>
          <div *ngIf="integrations.length === 0" class="text-xs text-slate-500 border border-dashed border-slate-700 rounded-xl p-5">No hay integraciones registradas.</div>
          <div class="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <article *ngFor="let integration of integrations" class="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2">
              <div class="flex items-start justify-between gap-3">
                <div><div class="font-bold text-white">{{ integration.accountLabel }}</div><div class="text-[11px] text-slate-500">{{ integration.provider }} · {{ integration.connectionMethod }}</div></div>
                <span class="text-xs font-bold" [class.text-emerald-300]="integration.status === 'ACTIVE' && integration.oauthConnected" [class.text-amber-300]="integration.status === 'ACTIVE' && !integration.oauthConnected" [class.text-slate-500]="integration.status !== 'ACTIVE'">{{ integration.status !== 'ACTIVE' ? 'REVOCADA' : (integration.oauthConnected ? 'CONECTADA' : 'PENDIENTE') }}</span>
              </div>
              <div class="text-[11px] text-slate-400"><div><span class="text-slate-600">Scopes:</span> {{ integration.scopes?.join(', ') }}</div><div><span class="text-slate-600">Destinos:</span> {{ integration.authorizedTargets?.join(', ') }}</div><div><span class="text-slate-600">Retención:</span> {{ integration.retentionDays }} días<span *ngIf="integration.connectedAt"> · {{ integration.connectedAt | date:'short' }}</span></div></div>
              <div class="flex flex-wrap gap-2 pt-1">
                <button *ngIf="integration.status === 'ACTIVE' && integration.connectionMethod === 'OAUTH' && !integration.oauthConnected" (click)="startOAuth(integration.id)" class="bg-sky-600/20 border border-sky-500/40 text-sky-300 text-xs font-semibold px-2 py-1 rounded-lg">Conectar OAuth</button>
                <button *ngIf="integration.status === 'ACTIVE'" (click)="revokeIntegration(integration.id)" class="bg-amber-600/20 border border-amber-500/40 text-amber-300 text-xs font-semibold px-2 py-1 rounded-lg">Revocar</button>
                <button (click)="deleteIntegration(integration.id)" class="bg-rose-600/20 border border-rose-500/40 text-rose-300 text-xs font-semibold px-2 py-1 rounded-lg">Borrar datos</button>
              </div>
            </article>
          </div>
        </section>

        <!-- Columna Izquierda: Estaciones Conectadas (8 cols) -->
        <section class="lg:col-span-8 space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold uppercase tracking-wider text-slate-400">
              🖥️ Estaciones de Trabajo ({{ stations.length }})
            </h2>
            <div class="flex gap-2">
              <input [(ngModel)]="broadcastMessage"
                     placeholder="Mensaje Toast global para todos los PCs..."
                     class="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1 text-xs text-slate-200 w-64" />
              <button (click)="sendBroadcastToast()"
                      class="bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs px-3 py-1 rounded-lg">
                💬 Enviar Toast Global
              </button>
            </div>
          </div>

          <div *ngIf="stations.length === 0" class="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center">
            <p class="text-slate-400 text-sm">Esperando conexión de agentes <code class="text-emerald-400">centinela-agent.exe</code> en la red local...</p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div *ngFor="let st of stations"
                 class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
              <div>
                <div class="flex items-center justify-between mb-2">
                  <div>
                    <span class="text-base font-bold text-white">{{ st.stationId }}</span>
                    <span class="text-xs text-slate-400 ml-2">{{ st.ipAddress }} • {{ st.windowsUser }}</span>
                  </div>
                  <span [ngClass]="{
                          'bg-emerald-500/20 text-emerald-300 border-emerald-500/40': st.status === 'ONLINE' || st.status === 'IN_SESSION',
                          'bg-rose-500/20 text-rose-300 border-rose-500/40': st.status === 'LOCKED',
                          'bg-slate-700/40 text-slate-400 border-slate-600': st.status === 'OFFLINE'
                        }"
                        class="px-2.5 py-0.5 rounded-full text-xs font-bold border">
                    {{ st.status }}
                  </span>
                </div>

                <div class="bg-slate-950/70 rounded-xl p-3 mb-3 text-xs space-y-1 border border-slate-800/80">
                  <div class="flex justify-between">
                    <span class="text-slate-400">⏱️ Tiempo Restante:</span>
                    <span class="font-mono font-bold text-emerald-400">{{ formatSeconds(st.remainingSeconds) }}</span>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-slate-400">⚙️ CPU / RAM:</span>
                    <span class="font-mono text-slate-200">{{ st.cpuPercent }}% / {{ st.ramPercent }}%</span>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-slate-400">Conexión:</span>
                    <span class="font-mono" [class.text-emerald-300]="st.connectionState === 'CONNECTED'" [class.text-amber-300]="st.connectionState !== 'CONNECTED'">{{ st.connectionState || st.status }} · reconexiones {{ st.reconnectCount || 0 }}</span>
                  </div>
                  <div class="truncate text-slate-300"><span class="text-slate-500">Servidor:</span> {{ st.serverUrl || 'No informado' }}</div>
                  <div class="truncate text-slate-300">
                    <span class="text-slate-500">🪟 Ventana:</span> {{ st.activeWindowTitle || 'Escritorio / Inactivo' }}
                  </div>
                  <div class="flex justify-between pt-1">
                    <span class="text-slate-400">🚨 Infracciones:</span>
                    <span class="font-bold" [class.text-rose-400]="st.infractionCount > 0">{{ st.infractionCount || 0 }}</span>
                  </div>
                </div>
              </div>

              <!-- Botones de Acción por Estación -->
              <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-xs">
                <button (click)="startSession(st.stationId, 30)" class="bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 py-1.5 rounded-lg font-semibold">
                  ▶️ 30m
                </button>
                <button (click)="startSession(st.stationId, 60)" class="bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 py-1.5 rounded-lg font-semibold">
                  ▶️ 60m
                </button>
                <button (click)="addTime(st.stationId, 15)" class="bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 py-1.5 rounded-lg font-semibold">
                  ➕ 15m
                </button>
                <button (click)="lockStation(st.stationId)" class="bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 py-1.5 rounded-lg font-semibold">
                  🔒 Bloquear
                </button>
                <button (click)="unlockStation(st.stationId)" class="bg-slate-800 hover:bg-slate-700 text-slate-200 py-1.5 rounded-lg font-semibold">
                  🔓 Libre
                </button>
                <button (click)="requestScreenshot(st.stationId)" class="bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-300 py-1.5 rounded-lg font-semibold">
                  📸 Captura
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Columna Derecha: Consola General de Infracciones en Tiempo Real (4 cols) -->
        <aside class="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col max-h-[82vh]">
          <div class="flex items-center justify-between pb-3 border-b border-slate-800">
            <h2 class="text-sm font-bold uppercase tracking-wider text-rose-400">
              🚨 Consola de Infracciones ({{ infractions.length }})
            </h2>
            <span class="text-xs text-slate-400">Tiempo Real</span>
          </div>

          <div class="overflow-y-auto space-y-3 my-3 pr-1 flex-1">
            <div *ngIf="infractions.length === 0" class="text-center py-8 text-xs text-slate-500">
              No se han registrado infracciones en las estaciones.
            </div>

            <div *ngFor="let inf of infractions"
                 class="bg-slate-950 border border-rose-900/50 rounded-xl p-3 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold px-2 py-0.5 rounded bg-rose-600 text-white">
                  {{ inf.category }}
                </span>
                <span class="text-[11px] text-slate-400 font-mono">{{ inf.timestamp | slice:11:19 }}</span>
              </div>
              <div class="text-xs font-bold text-slate-200">
                {{ inf.stationId }} <span class="text-slate-400 font-normal">({{ inf.windowsUser }} • {{ inf.ipAddress }})</span>
              </div>
              <div class="text-xs text-amber-300">
                Regla detectada: <code class="font-mono">{{ inf.matchedRule }}</code>
              </div>
              <div class="text-[11px] text-slate-400 truncate">
                Ventana: "{{ inf.windowTitle }}" ({{ inf.processName }})
              </div>
              <div class="flex items-center justify-between pt-1">
                <span class="text-[10px] text-emerald-400 font-semibold">Acción: {{ inf.actionTaken }}</span>
                <button *ngIf="inf.screenshotUrl"
                        (click)="selectedScreenshot = serverUrl + inf.screenshotUrl"
                        class="text-xs text-sky-400 hover:underline font-semibold">
                  🖼️ Ver Evidencia
                </button>
              </div>
            </div>
          </div>
        </aside>
      </main>

      <!-- Modal Visor de Captura de Pantalla -->
      <div *ngIf="selectedScreenshot"
           (click)="selectedScreenshot = null"
           class="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6 z-50">
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-4 max-w-5xl w-full" (click)="$event.stopPropagation()">
          <div class="flex justify-between items-center mb-3">
            <h3 class="text-sm font-bold text-white">📸 Evidencia de Captura de Pantalla</h3>
            <button (click)="selectedScreenshot = null" class="text-xs bg-rose-600 px-3 py-1 rounded-lg font-bold">Cerrar</button>
          </div>
          <img [src]="selectedScreenshot" class="w-full rounded-xl border border-slate-800 max-h-[75vh] object-contain" />
        </div>
      </div>
    </div>
  `,
})
export class AppComponent implements OnInit, OnDestroy {
  serverUrl = 'http://localhost:3000';
  adminToken = localStorage.getItem('centinela_admin_token') || window.prompt('Token administrativo de Centinela:') || '';
  socket!: Socket;
  stations: any[] = [];
  infractions: any[] = [];
  integrations: any[] = [];
  policy: any = { blockAdult: true, blockPurchases: true, strictMode: true };
  broadcastMessage = '';
  selectedScreenshot: string | null = null;

  ngOnInit() {
    if (this.adminToken) localStorage.setItem('centinela_admin_token', this.adminToken);
    this.socket = io(this.serverUrl, { auth: { token: this.adminToken }, extraHeaders: { 'x-centinela-admin-token': this.adminToken } });
    this.socket.on('admin:stations_state', (state: any) => {
      this.stations = state.stations || [];
      this.infractions = state.infractions || [];
      if (state.policy) this.policy = state.policy;
    });
    this.socket.on('admin:screenshot_ready', (data: any) => {
      if (data.screenshotUrl) {
        this.selectedScreenshot = this.serverUrl + data.screenshotUrl;
      }
    });
    this.loadIntegrations();
    this.handleOAuthCallback();
  }

  get onlineStations() {
    return this.stations.filter((station) => ['ONLINE', 'IN_SESSION', 'LOCKED'].includes(station.status)).length;
  }

  get connectedStations() {
    return this.stations.filter((station) => station.connectionState === 'CONNECTED').length;
  }

  get reconnectingStations() {
    return this.stations.filter((station) => station.connectionState === 'RECONNECTING').length;
  }

  get secureStations() {
    return this.stations.filter((station) => String(station.serverUrl || '').startsWith('https://')).length;
  }

  private async apiRequest(path: string, init: RequestInit = {}) {
    const response = await fetch(`${this.serverUrl}${path}`, {
      ...init,
      headers: { ...(init.headers || {}), 'x-centinela-admin-token': this.adminToken },
    });
    if (response.status === 401) throw new Error('Token administrativo inválido o vencido');
    return response.json();
  }

  async loadIntegrations() {
    try {
      const data = await this.apiRequest('/api/integrations');
      this.integrations = Array.isArray(data) ? data : [];
    } catch (error: any) {
      this.integrations = [];
      console.error('No se pudieron cargar las integraciones', error);
    }
  }

  async startOAuth(integrationId: string) {
    try {
      const data = await this.apiRequest(`/api/integrations/${encodeURIComponent(integrationId)}/oauth/start`, { method: 'POST' });
      if (!data.ok) throw new Error(data.error || 'No se pudo iniciar OAuth');
      localStorage.setItem('centinela_oauth_integration', integrationId);
      window.location.assign(data.authorizationUrl);
    } catch (error: any) { window.alert(`OAuth: ${error.message}`); }
  }

  async handleOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const integrationId = localStorage.getItem('centinela_oauth_integration');
    if (!code || !state || !integrationId) return;
    try {
      const data = await this.apiRequest(`/api/integrations/${encodeURIComponent(integrationId)}/oauth/callback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, state }) });
      if (!data.ok) throw new Error(data.error || 'No se pudo completar OAuth');
      window.alert('Integración OAuth conectada correctamente.');
      await this.loadIntegrations();
    } catch (error: any) { window.alert(`OAuth: ${error.message}`); }
    localStorage.removeItem('centinela_oauth_integration');
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  async revokeIntegration(integrationId: string) {
    if (!window.confirm('¿Revocar esta integración y eliminar sus credenciales?')) return;
    const data = await this.apiRequest(`/api/integrations/${encodeURIComponent(integrationId)}/revoke`, { method: 'POST' });
    if (!data.ok) window.alert(data.error || 'No se pudo revocar');
    await this.loadIntegrations();
  }

  async deleteIntegration(integrationId: string) {
    if (!window.confirm('¿Borrar la integración y todos sus mensajes almacenados?')) return;
    const data = await this.apiRequest(`/api/integrations/${encodeURIComponent(integrationId)}`, { method: 'DELETE' });
    if (!data.ok) window.alert(data.error || 'No se pudo borrar');
    await this.loadIntegrations();
  }

  ngOnDestroy() {
    if (this.socket) this.socket.disconnect();
  }

  formatSeconds(sec: number): string {
    if (!sec || sec <= 0) return 'LIBRE';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  startSession(stationId: string, minutes: number) {
    this.socket.emit('admin:dispatch_session', {
      targetStationId: stationId,
      action: 'START_TIMED',
      durationMinutes: minutes,
    });
  }

  addTime(stationId: string, minutes: number) {
    this.socket.emit('admin:dispatch_session', {
      targetStationId: stationId,
      action: 'ADD_TIME',
      durationMinutes: minutes,
    });
  }

  lockStation(stationId: string) {
    this.socket.emit('admin:dispatch_session', {
      targetStationId: stationId,
      action: 'LOCK',
    });
  }

  unlockStation(stationId: string) {
    this.socket.emit('admin:dispatch_session', {
      targetStationId: stationId,
      action: 'UNLOCK',
      durationMinutes: 0,
    });
  }

  lockAll() {
    this.lockStation('ALL');
  }

  unlockAll() {
    this.unlockStation('ALL');
  }

  requestScreenshot(stationId: string) {
    this.socket.emit('admin:dispatch_screenshot', { targetStationId: stationId });
  }

  sendBroadcastToast() {
    if (!this.broadcastMessage.trim()) return;
    this.socket.emit('admin:dispatch_toast', {
      targetStationId: 'ALL',
      title: 'Aviso del Administrador',
      message: this.broadcastMessage.trim(),
      type: 'info',
    });
    this.broadcastMessage = '';
  }

  togglePolicy(key: string) {
    const updated = { ...this.policy, [key]: !this.policy[key] };
    this.socket.emit('admin:dispatch_policy', {
      targetStationId: 'ALL',
      policy: updated,
    });
  }
}
