import 'reflect-metadata';
import * as dgram from 'dgram';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import * as express from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

function getLocalLanIp(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function startUdpLanBroadcaster(port: number, tlsEnabled: boolean) {
  const socket = dgram.createSocket('udp4');
  socket.bind(() => {
    socket.setBroadcast(true);
  });
  setInterval(() => {
    const lanIp = getLocalLanIp();
    const payload = JSON.stringify({
      service: 'CENTINELA_HOST',
      // UDP discovery is intentionally LAN-only; public/VPN URLs must be configured explicitly.
      url: process.env.CENTINELA_LAN_URL || `${tlsEnabled ? 'https' : 'http'}://${lanIp}:${port}`,
      timestamp: Date.now(),
    });
    socket.send(Buffer.from(payload), 41234, '255.255.255.255', () => {});
  }, 5000);
}

async function bootstrap() {
  const certFile = process.env.CENTINELA_TLS_CERT_FILE;
  const keyFile = process.env.CENTINELA_TLS_KEY_FILE;
  const requireTls = String(process.env.CENTINELA_REQUIRE_TLS || '').toLowerCase() === 'true';
  const advertisedUrl = process.env.CENTINELA_SERVER_URL || process.env.CENTINELA_PUBLIC_URL || '';
  const urlRequiresTls = /^https:\/\//i.test(advertisedUrl);
  const tlsTerminatedUpstream = String(process.env.CENTINELA_TLS_TERMINATED_UPSTREAM || '').toLowerCase() === 'true';
  const tlsEnabled = Boolean(certFile && keyFile);
  if ((requireTls || urlRequiresTls) && !tlsEnabled && !tlsTerminatedUpstream) {
    throw new Error('El despliegue requiere HTTPS/WSS: configura CENTINELA_TLS_CERT_FILE y CENTINELA_TLS_KEY_FILE');
  }
  if (tlsTerminatedUpstream && !urlRequiresTls) {
    throw new Error('CENTINELA_TLS_TERMINATED_UPSTREAM=true requiere una URL pública https://');
  }
  const app = await NestFactory.create(AppModule, {
    cors: { origin: process.env.CENTINELA_ALLOWED_ORIGIN || '*' },
    ...(tlsEnabled
      ? { httpsOptions: { cert: fs.readFileSync(certFile!), key: fs.readFileSync(keyFile!) } }
      : {}),
  });
  const apiRequestWindows = new Map<string, { startedAt: number; count: number }>();
  app.use((req: any, res: any, next: any) => {
    if (!String(req.path || '').startsWith('/api/')) return next();
    const source = req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const current = apiRequestWindows.get(source);
    if (!current || now - current.startedAt >= 60_000) {
      apiRequestWindows.set(source, { startedAt: now, count: 1 });
      return next();
    }
    current.count += 1;
    if (current.count > 120) {
      console.warn(`[CentinelaSecurity] API rate limit exceeded by ${source}`);
      res.status(429).json({ ok: false, error: 'RATE_LIMIT' });
      return;
    }
    next();
  });
  app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
  startUdpLanBroadcaster(port, tlsEnabled);

  const lanIp = getLocalLanIp();
  console.log('==============================================================');
  console.log(' ⚡ CENTINELA HOST SERVER ACTIVO');
  console.log(` 🌐 API & WebSockets LAN : ${tlsEnabled ? 'https' : 'http'}://${lanIp}:${port}`);
  if (tlsTerminatedUpstream) console.log(` 🔒 TLS público terminado por upstream : ${advertisedUrl}`);
  console.log(' 📡 Autodescubrimiento UDP : Puerto 41234 (Broadcast activo)');
  if (!tlsEnabled) console.warn(' ⚠️ TLS desactivado: úsalo solo en LAN controlada; para VPN configura certificados válidos.');
  if (!process.env.CENTINELA_ADMIN_TOKEN && !process.env.CENTINELA_ADMIN_TOKENS) {
    console.warn(' ⚠️ No hay token administrativo configurado; el dashboard y la API administrativa quedarán bloqueados.');
  }
  console.log('==============================================================');
}

bootstrap();
