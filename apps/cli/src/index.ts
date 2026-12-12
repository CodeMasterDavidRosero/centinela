#!/usr/bin/env node
import { Command } from 'commander';
import { io } from 'socket.io-client';

const SERVER_URL = process.env.CENTINELA_SERVER_URL || 'http://127.0.0.1:3000';

async function apiPost(endpoint: string, body: any) {
  const res = await fetch(`${SERVER_URL}/api/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function apiGet(endpoint: string) {
  const res = await fetch(`${SERVER_URL}/api/${endpoint}`);
  return res.json();
}

function formatTime(sec: number): string {
  if (!sec || sec <= 0) return 'LIBRE / 00:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

const program = new Command();

program
  .name('centinela')
  .description('⚡ Centinela CLI - Control de Cibercafé, Sesiones, Capturas y Monitor de Infracciones')
  .version('1.0.0');

program
  .command('list')
  .description('Lista todas las estaciones conectadas, estado, tiempo restante e infracciones')
  .action(async () => {
    const state: any = await apiGet('state');
    console.log('\n================ ESTACIONES REGISTRADAS EN CENTINELA ================');
    if (!state.stations || state.stations.length === 0) {
      console.log('No hay estaciones registradas aún.');
      return;
    }
    console.table(
      state.stations.map((s: any) => ({
        Estacion: s.stationId,
        IP: s.ipAddress,
        Usuario: s.windowsUser,
        Estado: s.status,
        Tiempo: formatTime(s.remainingSeconds),
        CPU: `${s.cpuPercent}%`,
        RAM: `${s.ramPercent}%`,
        VentanaActiva: (s.activeWindowTitle || '-').slice(0, 32),
        Infracciones: s.infractionCount || 0,
      }))
    );
  });

const sessionCmd = program.command('session').description('Gestiona sesiones cronometradas tipo cibercafé');

sessionCmd
  .command('start <stationId>')
  .option('-t, --time <minutes>', 'Tiempo de sesión en minutos', '60')
  .description('Inicia una sesión cronometrada y desbloquea la estación')
  .action(async (stationId: string, opts: { time: string }) => {
    await apiPost('session', {
      targetStationId: stationId,
      action: 'START_TIMED',
      durationMinutes: Number(opts.time),
    });
    console.log(`✅ Sesión iniciada en ${stationId} por ${opts.time} minutos.`);
  });

sessionCmd
  .command('add <stationId>')
  .option('-t, --time <minutes>', 'Minutos adicionales a recargar', '30')
  .description('Suma tiempo a una estación activa y notifica por Toast')
  .action(async (stationId: string, opts: { time: string }) => {
    await apiPost('session', {
      targetStationId: stationId,
      action: 'ADD_TIME',
      durationMinutes: Number(opts.time),
    });
    console.log(`✅ Se recargaron +${opts.time} minutos a ${stationId}.`);
  });

program
  .command('lock <stationId>')
  .option('-m, --message <msg>', 'Mensaje en pantalla de bloqueo', 'Estación bloqueada por el administrador.')
  .description('Bloquea inmediatamente una estación o todas (ALL)')
  .action(async (stationId: string, opts: { message: string }) => {
    await apiPost('session', {
      targetStationId: stationId,
      action: 'LOCK',
      message: opts.message,
    });
    console.log(`🔒 Comando de bloqueo enviado a ${stationId}.`);
  });

program
  .command('unlock <stationId>')
  .description('Desbloquea una estación en modo libre o todas (ALL)')
  .action(async (stationId: string) => {
    await apiPost('session', {
      targetStationId: stationId,
      action: 'UNLOCK',
      durationMinutes: 0,
    });
    console.log(`🔓 Comando de desbloqueo enviado a ${stationId}.`);
  });

program
  .command('toast <stationId> <message>')
  .option('--title <title>', 'Título del Toast', 'Mensaje del Administrador')
  .option('--type <type>', 'Tipo: info | warn | alert', 'info')
  .description('Envía una notificación Toast no invasiva a una estación o a todas (ALL)')
  .action(async (stationId: string, message: string, opts: { title: string; type: string }) => {
    await apiPost('toast', {
      targetStationId: stationId,
      title: opts.title,
      message,
      type: opts.type,
    });
    console.log(`💬 Toast enviado a ${stationId}: "${message}"`);
  });

program
  .command('screenshot <stationId>')
  .description('Solicita una captura de pantalla inmediata a la estación o a todas (ALL)')
  .action(async (stationId: string) => {
    await apiPost('screenshot', { targetStationId: stationId });
    console.log(`📸 Solicitud de captura enviada a ${stationId}. Revisa uploads/screenshots/ o la consola web.`);
  });

program
  .command('policy <stationId>')
  .option('--adult <state>', 'Bloqueo de contenido adulto: on | off')
  .option('--purchases <state>', 'Bloqueo de compras y pasarelas: on | off')
  .option('--strict <state>', 'Cierre automático de ventana infractora: on | off')
  .description('Actualiza en caliente las políticas de bloqueo de compras y contenido adulto')
  .action(async (stationId: string, opts: any) => {
    const policy: any = {};
    if (opts.adult) policy.blockAdult = opts.adult === 'on';
    if (opts.purchases) policy.blockPurchases = opts.purchases === 'on';
    if (opts.strict) policy.strictMode = opts.strict === 'on';

    await apiPost('policy', { targetStationId: stationId, policy });
    console.log(`🛡️ Políticas sincronizadas para ${stationId}:`, policy);
  });

program
  .command('watch')
  .description('Abre el Monitor Interactivo en Vivo de Estaciones e Infracciones en la terminal')
  .action(() => {
    const socket = io(SERVER_URL);
    console.clear();
    console.log('⚡ Conectando al Monitor en Tiempo Real de Centinela...');

    socket.on('admin:stations_state', (state: any) => {
      console.clear();
      console.log('================================================================================');
      console.log(' ⚡ CENTINELA LIVE MONITOR — CONSOLA GENERAL CLI EN TIEMPO REAL');
      console.log(` 🌐 Host: ${SERVER_URL} | Políticas -> Adulto: ${state.policy?.blockAdult ? 'ON' : 'OFF'} | Compras: ${state.policy?.blockPurchases ? 'ON' : 'OFF'}`);
      console.log('================================================================================\n');

      const stations = state.stations || [];
      if (stations.length === 0) {
        console.log(' [Esperando conexión de agentes centinela-agent.exe en la red LAN...]\n');
      } else {
        console.table(
          stations.map((s: any) => ({
            Estacion: s.stationId,
            Estado: s.status,
            Tiempo: formatTime(s.remainingSeconds),
            Usuario: s.windowsUser,
            CPU_RAM: `${s.cpuPercent}% / ${s.ramPercent}%`,
            VentanaActiva: (s.activeWindowTitle || '-').slice(0, 35),
            Infracciones: s.infractionCount || 0,
          }))
        );
      }

      console.log('\n🚨 ÚLTIMAS INFRACCIONES DETECTADAS (COMPRAS / ADULTO / SEGURIDAD):');
      const infractions = (state.infractions || []).slice(0, 8);
      if (infractions.length === 0) {
        console.log(' Sin infracciones registradas.');
      } else {
        for (const inf of infractions) {
          console.log(
            ` • [${inf.timestamp.slice(11, 19)}] [${inf.severity}] ${inf.stationId} (${inf.windowsUser}) -> ${inf.category} | Regla: "${inf.matchedRule}" | Ventana: "${inf.windowTitle}" | Acción: ${inf.actionTaken}`
          );
        }
      }
      console.log('\n(Presiona Ctrl+C para salir del monitor en vivo)');
    });

    socket.on('admin:infraction_alert', (inf: any) => {
      process.stdout.write('\x07'); // Alerta sonora en consola
      console.log(
        `\n🔥 [ALERTA EN VIVO - ${inf.category}] Estación ${inf.stationId}: "${inf.windowTitle}" (Regla: ${inf.matchedRule})`
      );
    });
  });

program.parse(process.argv);
