'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const QRCode = require('qrcode');
const { WebSocketServer, WebSocket } = require('ws');

// Plataformas cloud (ex.: Render) injetam PORT e terminam o TLS na borda:
// nesse caso escutamos só HTTP na porta da plataforma e dispensamos o
// certificado local autoassinado. Sem PORT, comportamento LAN original.
const PLATFORM_PORT = Number(process.env.PORT || 0);
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const IS_PUBLIC_DEPLOY = Boolean(process.env.RENDER || PUBLIC_BASE_URL || PLATFORM_PORT);
const HTTP_PORT = PLATFORM_PORT || Number(process.env.HTTP_PORT || 8080);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const ENABLE_HTTPS = process.env.ENABLE_HTTPS ? process.env.ENABLE_HTTPS === '1' : !PLATFORM_PORT;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CERT_DIR = path.join(__dirname, 'certs');
const CERT_PATH = path.join(CERT_DIR, 'cert.pem');
const KEY_PATH = path.join(CERT_DIR, 'key.pem');
const IPS_PATH = path.join(CERT_DIR, 'ips.json');
const MAX_JSON_BODY = 256 * 1024;
const MAX_FRAME_BODY = 1024 * 1024;

// --- Network & TLS helpers ---

function getLanIps() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push({ iface: name, address: info.address });
      }
    }
  }
  // Prefer private LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  ips.sort((a, b) => {
    const score = (ip) => {
      if (ip.startsWith('192.168.')) return 0;
      if (ip.startsWith('10.')) return 1;
      if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
      return 3;
    };
    return score(a.address) - score(b.address);
  });
  return ips;
}

function getPrimaryIp() {
  const ips = getLanIps();
  return ips.length > 0 ? ips[0].address : '127.0.0.1';
}

function ensureTlsCertificate() {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const currentIps = Array.from(new Set(['127.0.0.1', ...getLanIps().map((i) => i.address)])).sort();

  let needRegen = !fs.existsSync(CERT_PATH) || !fs.existsSync(KEY_PATH);
  if (!needRegen && fs.existsSync(IPS_PATH)) {
    try {
      const saved = JSON.parse(fs.readFileSync(IPS_PATH, 'utf8'));
      if (JSON.stringify(saved) !== JSON.stringify(currentIps)) {
        needRegen = true;
      }
    } catch {
      needRegen = true;
    }
  } else if (!needRegen) {
    needRegen = true;
  }

  if (needRegen) {
    const sanEntries = ['DNS:localhost', ...currentIps.map((ip) => `IP:${ip}`)].join(',');
    const extConfigPath = path.join(CERT_DIR, 'openssl.cnf');
    const cnf = [
      '[req]',
      'default_bits = 2048',
      'prompt = no',
      'default_md = sha256',
      'distinguished_name = dn',
      'x509_extensions = v3_req',
      '',
      '[dn]',
      'CN = CelCam Local Webcam',
      '',
      '[v3_req]',
      'subjectAltName = ' + sanEntries,
      'basicConstraints = CA:FALSE',
      'keyUsage = digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      '',
    ].join('\n');
    fs.writeFileSync(extConfigPath, cnf, 'utf8');

    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey', 'rsa:2048',
      '-sha256',
      '-days', '365',
      '-nodes',
      '-keyout', KEY_PATH,
      '-out', CERT_PATH,
      '-config', extConfigPath,
      '-extensions', 'v3_req',
    ], { stdio: 'ignore' });

    fs.writeFileSync(IPS_PATH, JSON.stringify(currentIps, null, 2), 'utf8');
    console.log('[TLS] Certificado local gerado para:', sanEntries);
  }

  return {
    key: fs.readFileSync(KEY_PATH),
    cert: fs.readFileSync(CERT_PATH),
  };
}

function isV4l2Available() {
  try {
    execFileSync('modinfo', ['v4l2loopback'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function isLoopbackIp(ip) {
  if (!ip) return false;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function isMobileUserAgent(ua) {
  return /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua || '');
}

function sanitizeIp(remoteAddress) {
  if (!remoteAddress) return 'desconhecido';
  return remoteAddress.replace(/^::ffff:/, '');
}

function parseUserAgentSummary(ua) {
  const s = ua || '';
  let osName = 'Dispositivo móvel';
  if (/Android/i.test(s)) {
    const m = s.match(/Android\s([\d.]+)/i);
    osName = m ? `Android ${m[1]}` : 'Android';
  } else if (/iPhone/i.test(s)) {
    const m = s.match(/OS\s([\d_]+)/i);
    osName = m ? `iPhone (iOS ${m[1].replace(/_/g, '.')})` : 'iPhone';
  } else if (/iPad/i.test(s)) {
    osName = 'iPad';
  } else if (/Windows/i.test(s)) {
    osName = 'Windows';
  } else if (/Mac OS X/i.test(s)) {
    osName = 'macOS';
  } else if (/Linux/i.test(s)) {
    osName = 'Linux';
  }

  let browser = 'Navegador';
  if (/EdgA?\//i.test(s)) browser = 'Edge';
  else if (/SamsungBrowser/i.test(s)) browser = 'Samsung Internet';
  else if (/Firefox|FxiOS/i.test(s)) browser = 'Firefox';
  else if (/CriOS|Chrome/i.test(s)) browser = 'Chrome';
  else if (/Safari/i.test(s)) browser = 'Safari';

  return { os: osName, browser };
}

// --- In-memory state ---

/** @type {Map<string, { res: http.ServerResponse, role: 'pc'|'phone', clientId: string, ip: string, connectedAt: number }>} */
const sseClients = new Map();

/** @type {Map<string, {
 *   id: string,
 *   name: string,
 *   os: string,
 *   browser: string,
 *   ip: string,
 *   status: string,
 *   facingMode: string,
 *   cameras: Array<{ id: string, label: string }>,
 *   secureContext: boolean,
 *   hasCameraApi: boolean,
 *   streamingTo: string|null,
 *   transport: string,
 *   lastSeen: number,
 *   connectedAt: number,
 *   requestedBy: string|null,
 *   audioEnabled: boolean
 * }>} */
const phones = new Map();

/** @type {Map<string, Set<http.ServerResponse>>} */
const mjpegSubscribers = new Map();

/** @type {Map<string, { buffer: Buffer, ts: number }>} */
const lastFrames = new Map();

const mjpegStats = { frames: 0, bytes: 0, dropped: 0, maxWritable: 0 };

function sendSse(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function sendToClient(clientId, event, data) {
  const client = sseClients.get(clientId);
  if (!client) return false;
  return sendSse(client.res, event, data);
}

function broadcastToRole(role, event, data) {
  for (const [id, client] of sseClients.entries()) {
    if (client.role === role) {
      if (!sendSse(client.res, event, data)) {
        sseClients.delete(id);
      }
    }
  }
}

function getSerializedPhones() {
  return Array.from(phones.values())
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map((p) => ({
      id: p.id,
      name: p.name,
      os: p.os,
      browser: p.browser,
      ip: p.ip,
      status: p.status,
      facingMode: p.facingMode,
      cameras: p.cameras,
      secureContext: p.secureContext,
      hasCameraApi: p.hasCameraApi,
      streamingTo: p.streamingTo,
      transport: p.transport,
      lastSeen: p.lastSeen,
      connectedAt: p.connectedAt,
      requestedBy: p.requestedBy,
      audioEnabled: p.audioEnabled,
    }));
}

function notifyDevicesChanged() {
  broadcastToRole('pc', 'devices', { devices: getSerializedPhones(), ts: Date.now() });
}

function closeMjpegSubscribers(deviceId) {
  const subs = mjpegSubscribers.get(deviceId);
  if (!subs) return;
  for (const res of subs) {
    try { res.end(); } catch {}
  }
  mjpegSubscribers.delete(deviceId);
  lastFrames.delete(deviceId);
}

// Heartbeat every 15s
setInterval(() => {
  const now = Date.now();
  for (const [id, client] of sseClients.entries()) {
    try {
      client.res.write(`: ping ${now}\n\n`);
    } catch {
      sseClients.delete(id);
      if (client.role === 'phone' && phones.has(id)) {
        phones.delete(id);
        closeMjpegSubscribers(id);
        notifyDevicesChanged();
      }
    }
  }
}, 15000).unref();

// Vazão do relay MJPEG a cada 10s (frames/s, kbps de entrada, drops por backpressure)
setInterval(() => {
  if (mjpegStats.frames > 0) {
    const fps = mjpegStats.frames / 10;
    const kbps = Math.round((mjpegStats.bytes * 8) / 10 / 1000);
    console.log(`[MJPEG] ${fps.toFixed(1)} fps · ${kbps} kbps in · drops ${mjpegStats.dropped} · maxWritable ${Math.round(mjpegStats.maxWritable / 1024)}KB`);
    mjpegStats.frames = 0;
    mjpegStats.bytes = 0;
    mjpegStats.dropped = 0;
    mjpegStats.maxWritable = 0;
  }
}, 10000).unref();

// --- HTTP helpers ---

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limit) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStaticFile(res, relPath) {
  const normalized = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, normalized);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(err && err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err && err.code === 'ENOENT' ? 'Não encontrado' : 'Erro interno');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const isHeavyAsset = normalized.startsWith('models/') || normalized.startsWith('vendor/');
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': isHeavyAsset ? 'public, max-age=86400' : 'no-store',
    });
    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  });
}

function extractHostWithoutPort(hostHeader) {
  if (!hostHeader) return getPrimaryIp();
  if (hostHeader.startsWith('[')) {
    const end = hostHeader.indexOf(']');
    return end !== -1 ? hostHeader.slice(0, end + 1) : getPrimaryIp();
  }
  return hostHeader.split(':')[0] || getPrimaryIp();
}

// --- Request router ---

function createRequestHandler(isHttps) {
  return async (req, res) => {
    const urlObj = new URL(req.url || '/', `${isHttps ? 'https' : 'http'}://${req.headers.host || '127.0.0.1'}`);
    const pathname = urlObj.pathname;
    const remoteIp = sanitizeIp(req.socket.remoteAddress);
    const loopback = isLoopbackIp(req.socket.remoteAddress);
    const ua = req.headers['user-agent'] || '';
    // Atras de proxy (Render etc.) o app ve HTTP, mas o cliente falou HTTPS.
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const effectiveHttps = isHttps || forwardedProto === 'https';

    // Redirect phone/LAN HTTP requests to HTTPS automatically so getUserMedia works
    if (!IS_PUBLIC_DEPLOY && !isHttps && !loopback && (pathname === '/' || pathname === '/celular' || pathname === '/phone')) {
      const host = extractHostWithoutPort(req.headers.host);
      const targetHost = host === '127.0.0.1' || host === 'localhost' ? getPrimaryIp() : host;
      const targetPath = pathname === '/' ? '/celular' : pathname;
      res.writeHead(302, { Location: `https://${targetHost}:${HTTPS_PORT}${targetPath}` });
      res.end();
      return;
    }

    // Also redirect non-loopback mobile users landing on HTTPS "/" straight to "/celular"
    if (effectiveHttps && !loopback && pathname === '/' && isMobileUserAgent(ua)) {
      res.writeHead(302, { Location: '/celular' });
      res.end();
      return;
    }

    try {
      // --- API routes ---
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          protocol: effectiveHttps ? 'https' : 'http',
          connectedPhones: phones.size,
          ts: Date.now(),
        });
      }

      if (pathname === '/api/info' && req.method === 'GET') {
        const primaryIp = getPrimaryIp();
        const ips = getLanIps();
        const requestedIp = urlObj.searchParams.get('ip');
        const allowedIps = ips.map((i) => i.address);
        const chosenIp = requestedIp && allowedIps.includes(requestedIp) ? requestedIp : primaryIp;
        const phoneUrl = PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}/celular` : `https://${chosenIp}:${HTTPS_PORT}/celular`;
        const pcUrl = PUBLIC_BASE_URL || `http://127.0.0.1:${HTTP_PORT}`;
        const qrSvg = await QRCode.toString(phoneUrl, {
          type: 'svg',
          margin: 1,
          width: 240,
          color: { dark: '#0b1020', light: '#ffffff' },
          errorCorrectionLevel: 'M',
        });
        return sendJson(res, 200, {
          primaryIp: chosenIp,
          ips,
          httpPort: HTTP_PORT,
          httpsPort: HTTPS_PORT,
          pcUrl,
          phoneUrl,
          qrSvg,
          v4l2Available: isV4l2Available(),
          devices: getSerializedPhones(),
        });
      }

      if (pathname === '/api/ice-config' && req.method === 'GET') {
        const iceServers = [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ];
        const turnUrls = (process.env.TURN_URLS || process.env.TURN_URL || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (turnUrls.length > 0) {
          iceServers.push({
            urls: turnUrls,
            username: process.env.TURN_USERNAME || '',
            credential: process.env.TURN_CREDENTIAL || '',
          });
        }
        return sendJson(res, 200, { iceServers });
      }

      if (pathname === '/api/devices' && req.method === 'GET') {
        return sendJson(res, 200, { devices: getSerializedPhones(), ts: Date.now() });
      }

      if (pathname === '/api/scan' && req.method === 'POST') {
        // Trigger every connected phone to reply with fresh info & status
        const scanId = crypto.randomUUID();
        broadcastToRole('phone', 'scan-ping', { scanId, ts: Date.now() });
        await new Promise((r) => setTimeout(r, 450));
        return sendJson(res, 200, {
          scanId,
          primaryIp: getPrimaryIp(),
          phoneUrl: PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}/celular` : `https://${getPrimaryIp()}:${HTTPS_PORT}/celular`,
          devices: getSerializedPhones(),
          ts: Date.now(),
        });
      }

      if (pathname === '/api/events' && req.method === 'GET') {
        const role = urlObj.searchParams.get('role') === 'phone' ? 'phone' : 'pc';
        const clientId = (urlObj.searchParams.get('clientId') || crypto.randomUUID()).slice(0, 64);

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();

        // Replace stale connection with same ID
        const existing = sseClients.get(clientId);
        if (existing) {
          try { existing.res.end(); } catch {}
        }

        sseClients.set(clientId, {
          res,
          role,
          clientId,
          ip: remoteIp,
          connectedAt: Date.now(),
        });

        sendSse(res, 'connected', {
          clientId,
          role,
          primaryIp: getPrimaryIp(),
          ts: Date.now(),
        });

        if (role === 'pc') {
          sendSse(res, 'devices', { devices: getSerializedPhones(), ts: Date.now() });
        }

        if (role === 'phone') {
          const parsed = parseUserAgentSummary(ua);
          if (!phones.has(clientId)) {
            phones.set(clientId, {
              id: clientId,
              name: `${parsed.os} · ${parsed.browser}`,
              os: parsed.os,
              browser: parsed.browser,
              ip: remoteIp,
              status: 'ready',
              facingMode: 'environment',
              cameras: [],
              secureContext: isHttps,
              hasCameraApi: isHttps,
              streamingTo: null,
              transport: 'webrtc',
              lastSeen: Date.now(),
              connectedAt: Date.now(),
              requestedBy: null,
              audioEnabled: false,
            });
          } else {
            const p = phones.get(clientId);
            p.ip = remoteIp;
            p.lastSeen = Date.now();
          }
          notifyDevicesChanged();
        }

        req.on('close', () => {
          const current = sseClients.get(clientId);
          if (current && current.res === res) {
            sseClients.delete(clientId);
            if (role === 'phone') {
              const p = phones.get(clientId);
              const streamingTo = p?.streamingTo || p?.requestedBy;
              phones.delete(clientId);
              closeMjpegSubscribers(clientId);
              if (streamingTo) {
                sendToClient(streamingTo, 'phone-disconnected', { deviceId: clientId });
              }
              notifyDevicesChanged();
            } else if (role === 'pc') {
              // If this PC was receiving a stream, let the phone know
              for (const p of phones.values()) {
                if (p.streamingTo === clientId || p.requestedBy === clientId) {
                  p.streamingTo = null;
                  p.requestedBy = null;
                  if (p.status === 'awaiting_permission' || p.status === 'streaming') {
                    p.status = 'ready';
                  }
                  sendToClient(p.id, 'control', { from: clientId, action: 'pc-disconnected' });
                }
              }
              notifyDevicesChanged();
            }
          }
        });
        return;
      }

      if (pathname === '/api/register' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const clientId = String(body.clientId || '').trim().slice(0, 64);
        if (!clientId) return sendJson(res, 400, { error: 'clientId obrigatório' });

        const parsed = parseUserAgentSummary(ua);
        const prev = phones.get(clientId);
        const cleanName = String(body.name || prev?.name || `${parsed.os} · ${parsed.browser}`).trim().slice(0, 48);
        const cameras = Array.isArray(body.cameras)
          ? body.cameras.slice(0, 12).map((c) => ({
              id: String(c.id || '').slice(0, 128),
              label: String(c.label || 'Câmera').slice(0, 80),
            }))
          : prev?.cameras || [];

        const entry = {
          id: clientId,
          name: cleanName || `${parsed.os} · ${parsed.browser}`,
          os: String(body.os || prev?.os || parsed.os).slice(0, 48),
          browser: String(body.browser || prev?.browser || parsed.browser).slice(0, 32),
          ip: remoteIp,
          status: String(body.status || prev?.status || 'ready').slice(0, 32),
          facingMode: body.facingMode === 'user' ? 'user' : (body.facingMode === 'environment' ? 'environment' : (prev?.facingMode || 'environment')),
          cameras,
          secureContext: typeof body.secureContext === 'boolean' ? body.secureContext : (prev?.secureContext ?? isHttps),
          hasCameraApi: typeof body.hasCameraApi === 'boolean' ? body.hasCameraApi : (prev?.hasCameraApi ?? isHttps),
          streamingTo: prev?.streamingTo || null,
          transport: String(body.transport || prev?.transport || 'webrtc').slice(0, 16),
          lastSeen: Date.now(),
          connectedAt: prev?.connectedAt || Date.now(),
          requestedBy: prev?.requestedBy || null,
          audioEnabled: typeof body.audioEnabled === 'boolean' ? body.audioEnabled : (prev?.audioEnabled || false),
        };
        phones.set(clientId, entry);
        notifyDevicesChanged();
        return sendJson(res, 200, { ok: true, device: entry });
      }

      if (pathname === '/api/request-camera' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const pcId = String(body.pcId || '').slice(0, 64);
        const deviceId = String(body.deviceId || '').slice(0, 64);
        const phone = phones.get(deviceId);
        if (!phone) return sendJson(res, 404, { error: 'Dispositivo não encontrado ou desconectado.' });

        phone.status = 'awaiting_permission';
        phone.requestedBy = pcId || null;
        phone.lastSeen = Date.now();
        notifyDevicesChanged();

        const delivered = sendToClient(deviceId, 'permission-request', {
          pcId,
          pcLabel: String(body.pcLabel || 'PC (127.0.0.1)').slice(0, 60),
          options: {
            facingMode: body.facingMode === 'user' ? 'user' : 'environment',
            resolution: ['480p', '720p', '1080p'].includes(body.resolution) ? body.resolution : '720p',
            audio: Boolean(body.audio),
          },
          ts: Date.now(),
        });

        if (!delivered) {
          return sendJson(res, 409, { error: 'Não foi possível contactar o celular. Peça para recarregar a página no celular.' });
        }
        return sendJson(res, 200, { ok: true, status: 'awaiting_permission' });
      }

      if (pathname === '/api/permission-response' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const deviceId = String(body.deviceId || '').slice(0, 64);
        const pcId = String(body.pcId || '').slice(0, 64);
        const allowed = Boolean(body.allowed);
        const phone = phones.get(deviceId);
        if (!phone) return sendJson(res, 404, { error: 'Dispositivo não encontrado.' });

        phone.lastSeen = Date.now();
        phone.audioEnabled = Boolean(body.audioEnabled);
        if (allowed) {
          phone.status = 'connecting';
          phone.streamingTo = pcId || phone.requestedBy || null;
        } else {
          phone.status = 'denied';
          phone.streamingTo = null;
          phone.requestedBy = null;
        }
        notifyDevicesChanged();

        const targetPc = pcId || phone.streamingTo;
        const payload = {
          deviceId,
          deviceName: phone.name,
          allowed,
          reason: String(body.reason || '').slice(0, 120),
          audioEnabled: phone.audioEnabled,
          ts: Date.now(),
        };
        if (targetPc) {
          sendToClient(targetPc, 'permission-response', payload);
        } else {
          broadcastToRole('pc', 'permission-response', payload);
        }
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/signal' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const from = String(body.from || '').slice(0, 64);
        const to = String(body.to || '').slice(0, 64);
        const type = String(body.type || '').slice(0, 32);
        const data = body.data || {};

        if (!type) return sendJson(res, 400, { error: 'type obrigatório' });

        // Phone status updates
        if (phones.has(from)) {
          const p = phones.get(from);
          p.lastSeen = Date.now();
          if (type === 'status') {
            if (typeof data.status === 'string') p.status = data.status.slice(0, 32);
            if (typeof data.facingMode === 'string') p.facingMode = data.facingMode === 'user' ? 'user' : 'environment';
            if (typeof data.transport === 'string') p.transport = data.transport.slice(0, 16);
            if (typeof data.audioEnabled === 'boolean') p.audioEnabled = data.audioEnabled;
            if (data.status === 'ready' || data.status === 'stopped') {
              p.streamingTo = null;
              p.requestedBy = null;
              closeMjpegSubscribers(from);
            }
            if (Array.isArray(data.cameras)) {
              p.cameras = data.cameras.slice(0, 12).map((c) => ({
                id: String(c.id || '').slice(0, 128),
                label: String(c.label || 'Câmera').slice(0, 80),
              }));
            }
            notifyDevicesChanged();
          } else if (type === 'scan-pong') {
            if (data.name) p.name = String(data.name).slice(0, 48);
            if (data.status) p.status = String(data.status).slice(0, 32);
            if (Array.isArray(data.cameras)) p.cameras = data.cameras.slice(0, 12);
            notifyDevicesChanged();
          }
        }

        // Direct relay for WebRTC & control events
        if (to) {
          sendToClient(to, type, { from, ...data, ts: Date.now() });
        } else if (type === 'phone-ready-stream') {
          // Phone started streaming proactively: notify all PC viewers
          const p = phones.get(from);
          if (p) {
            p.status = 'streaming';
            notifyDevicesChanged();
          }
          broadcastToRole('pc', 'phone-ready-stream', { deviceId: from, ...data, ts: Date.now() });
        }

        return sendJson(res, 200, { ok: true });
      }

      // --- MJPEG fallback relay (when WebRTC P2P is blocked on LAN) ---
      if (pathname === '/api/frame' && req.method === 'POST') {
        const deviceId = String(urlObj.searchParams.get('deviceId') || '').slice(0, 64);
        if (!deviceId || !phones.has(deviceId)) {
          return sendJson(res, 404, { error: 'deviceId inválido' });
        }
        const buf = await readBinaryBody(req, MAX_FRAME_BODY);
        if (buf.length < 32) {
          return sendJson(res, 400, { error: 'Frame vazio' });
        }
        mjpegStats.frames++;
        mjpegStats.bytes += buf.length;
        lastFrames.set(deviceId, { buffer: buf, ts: Date.now() });
        const p = phones.get(deviceId);
        if (p) {
          p.lastSeen = Date.now();
          if (p.transport !== 'mjpeg' || p.status !== 'streaming') {
            p.transport = 'mjpeg';
            p.status = 'streaming';
            notifyDevicesChanged();
          }
        }
        const subs = mjpegSubscribers.get(deviceId);
        if (subs && subs.size > 0) {
          const header = Buffer.from(
            `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${buf.length}\r\n\r\n`
          );
          const footer = Buffer.from('\r\n');
          for (const sub of subs) {
            // Backpressure: assinante lento recebe descarte de frames velhos
            // (multipart se ressincroniza na próxima part), nunca fila crescente.
            const wl = sub.writableLength || 0;
            if (wl > mjpegStats.maxWritable) mjpegStats.maxWritable = wl;
            if (wl > 512 * 1024) {
              mjpegStats.dropped++;
              continue;
            }
            try {
              sub.cork();
              sub.write(header);
              sub.write(buf);
              sub.write(footer);
              sub.uncork();
            } catch {
              subs.delete(sub);
            }
          }
        }
        res.writeHead(204);
        return res.end();
      }

      if (pathname === '/api/mjpeg' && req.method === 'GET') {
        const deviceId = String(urlObj.searchParams.get('deviceId') || '').slice(0, 64);
        if (!deviceId) return sendJson(res, 400, { error: 'deviceId obrigatório' });

        try { req.socket.setNoDelay(true); } catch {}
        res.writeHead(200, {
          'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();

        if (!mjpegSubscribers.has(deviceId)) mjpegSubscribers.set(deviceId, new Set());
        mjpegSubscribers.get(deviceId).add(res);

        const last = lastFrames.get(deviceId);
        if (last) {
          const header = Buffer.from(
            `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${last.buffer.length}\r\n\r\n`
          );
          res.write(header);
          res.write(last.buffer);
          res.write('\r\n');
        }

        req.on('close', () => {
          const set = mjpegSubscribers.get(deviceId);
          if (set) {
            set.delete(res);
            if (set.size === 0) mjpegSubscribers.delete(deviceId);
          }
        });
        return;
      }

      // --- Page routes ---
      if (pathname === '/' || pathname === '/index.html') {
        return serveStaticFile(res, 'index.html');
      }
      if (pathname === '/celular' || pathname === '/phone' || pathname === '/phone.html') {
        return serveStaticFile(res, 'phone.html');
      }
      if (pathname === '/webcam' || pathname === '/webcam.html') {
        return serveStaticFile(res, 'webcam.html');
      }

      // Static assets
      if (pathname.startsWith('/')) {
        return serveStaticFile(res, pathname.slice(1));
      }

      res.writeHead(404);
      res.end('Não encontrado');
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Payload muito grande' });
      }
      if (err && err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'JSON inválido' });
      }
      console.error('[Erro]', pathname, err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Erro interno do servidor' });
      }
    }
  };
}

// --- Boot ---

const httpServer = http.createServer(createRequestHandler(false));
const httpsServer = ENABLE_HTTPS
  ? https.createServer(ensureTlsCertificate(), createRequestHandler(true))
  : null;

// --- Relay de vídeo por WebSocket ---
// O MJPEG por HTTP paga um round-trip por frame (celular -> Render -> PC):
// com RTT de 150-200ms o stream trava em 4-6 fps, mesmo em 720p. O WS
// mantém uma conexão só e empurra frames em sequência, então a taxa passa
// a depender só do encode + uplink, não do RTT.
const frameWss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
/** @type {Map<string, WebSocket>} */
const framePhoneSockets = new Map();
/** @type {Map<string, Set<WebSocket>>} */
const frameViewerSockets = new Map();
const wsFrameStats = { frames: 0, bytes: 0, dropped: 0 };
const MAX_WS_BUFFER = 1024 * 1024;

function wsViewerCount(deviceId) {
  return frameViewerSockets.get(deviceId)?.size || 0;
}

function notifyViewerCount(deviceId) {
  const phone = framePhoneSockets.get(deviceId);
  if (!phone || phone.readyState !== WebSocket.OPEN) return;
  try {
    phone.send(JSON.stringify({ t: 'viewers', n: wsViewerCount(deviceId) }));
  } catch {}
}

frameWss.on('connection', (ws) => {
  const role = ws.celcamRole;
  const deviceId = ws.celcamDeviceId;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  if (role === 'phone') {
    const prev = framePhoneSockets.get(deviceId);
    if (prev && prev !== ws) {
      try { prev.close(4000, 'substituído'); } catch {}
    }
    framePhoneSockets.set(deviceId, ws);
    notifyViewerCount(deviceId);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      const viewers = frameViewerSockets.get(deviceId);
      if (!viewers || viewers.size === 0) return;
      for (const viewer of viewers) {
        if (viewer.readyState !== WebSocket.OPEN) { viewers.delete(viewer); continue; }
        // Assinante lento perde o frame (o próximo já vem): nunca acumula fila.
        if (viewer.bufferedAmount > MAX_WS_BUFFER) { wsFrameStats.dropped++; continue; }
        try { viewer.send(data, { binary: true }); } catch { viewers.delete(viewer); }
      }
      wsFrameStats.frames++;
      wsFrameStats.bytes += data.length;
    });

    ws.on('close', () => {
      if (framePhoneSockets.get(deviceId) === ws) framePhoneSockets.delete(deviceId);
    });
  } else {
    let viewers = frameViewerSockets.get(deviceId);
    if (!viewers) { viewers = new Set(); frameViewerSockets.set(deviceId, viewers); }
    viewers.add(ws);
    notifyViewerCount(deviceId);

    ws.on('close', () => {
      const set = frameViewerSockets.get(deviceId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) frameViewerSockets.delete(deviceId);
      }
      notifyViewerCount(deviceId);
    });
  }
});

function attachFrameSockets(server) {
  server.on('upgrade', (req, socket, head) => {
    let urlObj;
    try { urlObj = new URL(req.url, 'http://localhost'); } catch { socket.destroy(); return; }
    if (urlObj.pathname !== '/ws') { socket.destroy(); return; }
    const deviceId = String(urlObj.searchParams.get('deviceId') || '').slice(0, 64);
    const role = urlObj.searchParams.get('role') === 'phone' ? 'phone' : 'viewer';
    if (!deviceId) { socket.destroy(); return; }
    frameWss.handleUpgrade(req, socket, head, (ws) => {
      ws.celcamRole = role;
      ws.celcamDeviceId = deviceId;
      frameWss.emit('connection', ws, req);
    });
  });
}

attachFrameSockets(httpServer);
if (httpsServer) attachFrameSockets(httpsServer);

// Ping periódico: proxies (Render incluso) derrubam WS ocioso.
setInterval(() => {
  for (const ws of frameWss.clients) {
    if (!ws.isAlive) { try { ws.terminate(); } catch {} continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 30000).unref();

setInterval(() => {
  if (wsFrameStats.frames > 0) {
    const fps = wsFrameStats.frames / 10;
    const kbps = Math.round((wsFrameStats.bytes * 8) / 10 / 1000);
    console.log(`[WS] ${fps.toFixed(1)} fps · ${kbps} kbps relay · drops ${wsFrameStats.dropped}`);
    wsFrameStats.frames = 0;
    wsFrameStats.bytes = 0;
    wsFrameStats.dropped = 0;
  }
}, 10000).unref();

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  const ip = getPrimaryIp();
  console.log('');
  console.log('====================================================');
  console.log('  CelCam — Celular como Webcam');
  console.log('====================================================');
  if (IS_PUBLIC_DEPLOY) {
    console.log(`  Porta da plataforma:       ${HTTP_PORT}`);
    console.log(`  URL pública (celular):     ${PUBLIC_BASE_URL || '(via proxy HTTPS da plataforma)'}/celular`);
  } else {
    console.log(`  PC (abra no computador):   http://127.0.0.1:${HTTP_PORT}`);
    console.log(`  Celular (HTTPS p/ câmera): https://${ip}:${HTTPS_PORT}/celular`);
    console.log(`  Modo Webcam (OBS/Meet):    http://127.0.0.1:${HTTP_PORT}/webcam`);
    console.log('  Dica: No celular, na 1ª vez aceite o aviso do');
    console.log('  certificado HTTPS local ("Avançado -> Ir para...").');
  }
  console.log('====================================================');
  console.log('');
});

if (httpsServer) {
  httpsServer.listen(HTTPS_PORT, '0.0.0.0');
}

for (const srv of [httpServer, ...(httpsServer ? [httpsServer] : [])]) {
  srv.on('error', (err) => {
    console.error('[Servidor] Erro ao iniciar:', err.message);
    process.exit(1);
  });
}

function shutdown() {
  console.log('\n[CelCam] Encerrando servidor...');
  httpServer.close();
  if (httpsServer) httpsServer.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
