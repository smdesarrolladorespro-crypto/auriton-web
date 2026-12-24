// Auriton Music — servidor local (Node, sin build step)
// Hace de proxy para InnerTube (YouTube Music), resuelve streams de audio con youtubei.js
// y los entrega al navegador por el mismo origen (necesario para el ecualizador Web Audio).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { Innertube } from 'youtubei.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

const CLIENT = { clientName: 'WEB_REMIX', clientVersion: '1.20261213.16.00', hl: 'es', gl: 'CO' };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'
};

// ------------------------------------------------------------------ YouTube session
let ytPromise = null;
function getYT() {
  if (!ytPromise) {
    ytPromise = Innertube.create({ lang: 'es', location: 'CO', retrieve_player: true })
      .then((y) => { console.log('[auriton] sesión de YouTube lista'); return y; })
      .catch((e) => { ytPromise = null; throw e; });
  }
  return ytPromise;
}

const streamCache = new Map(); // videoId -> { formats:[{itag,mime,bitrate,url}], expiresAt }
const STREAM_TTL = 25 * 60 * 1000;

async function resolveFormats(videoId, force = false) {
  const hit = streamCache.get(videoId);
  if (!force && hit && Date.now() < hit.expiresAt) return hit;
  const yt = await getYT();
  let lastErr;
  for (const client of ['ANDROID_VR', 'IOS']) {
    try {
      const info = await yt.getBasicInfo(videoId, { client });
      const st = info.playability_status?.status;
      if (st && st !== 'OK') { lastErr = new Error(info.playability_status?.reason || st); continue; }
      const audios = (info.streaming_data?.adaptive_formats ?? [])
        .filter((f) => (f.mime_type || '').startsWith('audio/') && (f.url || f.signature_cipher || f.cipher));
      const formats = [];
      for (const f of audios) {
        try {
          const url = await f.decipher(yt.session.player);
          formats.push({ itag: f.itag, mime: String(f.mime_type).split(';')[0], bitrate: f.bitrate, url, size: Number(f.content_length) || 0 });
        } catch (e) { /* formato no descifrable */ }
      }
      if (!formats.length) continue;
      const entry = { formats, expiresAt: Date.now() + STREAM_TTL };
      streamCache.set(videoId, entry);
      if (streamCache.size > 400) streamCache.delete(streamCache.keys().next().value);
      return entry;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('No se encontraron formatos de audio');
}

// ------------------------------------------------------------------ InnerTube proxy
const apiCache = new Map(); // key -> { text, expiresAt }
const API_TTL = 5 * 60 * 1000;

async function innertube(endpoint, body) {
  const key = endpoint + '|' + JSON.stringify(body);
  const hit = apiCache.get(key);
  if (hit && Date.now() < hit.expiresAt) return hit.text;
  const r = await fetch(`https://music.youtube.com/youtubei/v1/${encodeURIComponent(endpoint)}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://music.youtube.com', 'User-Agent': UA, 'Accept-Language': 'es-419,es;q=0.9' },
    body: JSON.stringify({ context: { client: CLIENT }, ...body })
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`InnerTube ${endpoint} respondió ${r.status}`);
  apiCache.set(key, { text, expiresAt: Date.now() + API_TTL });
  if (apiCache.size > 300) apiCache.delete(apiCache.keys().next().value);
  return text;
}

// ------------------------------------------------------------------ Lyrics (LRCLIB)
async function lyricsFor({ title, artist, album, duration }) {
  if (!title) return { synced: '', plain: '' };
  const pick = (arr) => {
    const withSynced = arr.find((x) => x.syncedLyrics);
    const any = withSynced || arr[0];
    if (!any) return { synced: '', plain: '' };
    return { synced: any.syncedLyrics || '', plain: any.plainLyrics || '', trackName: any.trackName, artistName: any.artistName };
  };
  const dur = duration ? Math.round(Number(duration)) : null;
  try {
    if (dur) {
      const q = new URLSearchParams({ track_name: title, artist_name: artist || '', album_name: album || '', duration: String(dur) });
      const r = await fetch('https://lrclib.net/api/get?' + q, { headers: { 'User-Agent': 'AuritonMusic/1.0 (local app)' } });
      if (r.ok) {
        const j = await r.json();
        if (j.syncedLyrics || j.plainLyrics) return { synced: j.syncedLyrics || '', plain: j.plainLyrics || '', trackName: j.trackName, artistName: j.artistName };
      }
    }
    const q = new URLSearchParams({ track_name: title, artist_name: artist || '' });
    let arr = await (await fetch('https://lrclib.net/api/search?' + q, { headers: { 'User-Agent': 'AuritonMusic/1.0 (local app)' } })).json().catch(() => []);
    if (Array.isArray(arr) && arr.length) return pick(arr);
    const q2 = new URLSearchParams({ q: `${title} ${artist || ''}`.trim() });
    arr = await (await fetch('https://lrclib.net/api/search?' + q2, { headers: { 'User-Agent': 'AuritonMusic/1.0 (local app)' } })).json().catch(() => []);
    if (Array.isArray(arr) && arr.length) return pick(arr);
  } catch (e) { console.warn('[auriton] letras:', e.message); }
  return { synced: '', plain: '' };
}

// ------------------------------------------------------------------ helpers
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req, max = 2e6) {
  return new Promise((resolve, reject) => {
    let chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('Cuerpo demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  let p = decodeURIComponent(pathname);
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  try {
    const stat = await fsp.stat(file);
    if (stat.isDirectory()) { await serveStatic(req, res, path.join(p, 'index.html')); return; }
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600' };
    if (p === '/sw.js') headers['Cache-Control'] = 'no-cache';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — no encontrado');
  }
}

// googlevideo devuelve 403 si el Range está abierto, no hay Range o el bloque
// supera ~1 MiB. Solución: servir por bloques de 1 MiB reescribiendo el
// parámetro "range" de la URL upstream y pidiendo el bloque con Range relativo.
const AUDIO_CHUNK = 1024 * 1024;

async function proxyAudio(req, res, url) {
  const videoId = url.searchParams.get('v');
  const itag = url.searchParams.get('itag');
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return sendJson(res, 400, { error: 'videoId inválido' });
  try {
    let entry = await resolveFormats(videoId);
    let pick = itag ? entry.formats.find((f) => String(f.itag) === itag) : null;
    if (!pick) pick = [...entry.formats].sort((a, b) => b.bitrate - a.bitrate)[0];

    // rango pedido por el cliente -> bloque de 1 MiB
    const size = pick.size || 0;
    let start = 0;
    const rm = /^bytes=(\d+)/.exec(req.headers.range || '');
    if (rm) start = Math.min(Number(rm[1]), size ? Math.max(0, size - 1) : Number(rm[1]));
    let end = size ? Math.min(start + AUDIO_CHUNK - 1, size - 1) : start + AUDIO_CHUNK - 1;
    if (end < start) end = start;

    const buildUp = () => {
      const u = new URL(pick.url);
      u.searchParams.set('range', `${start}-${end}`);
      return u.toString();
    };
    const headers = { 'User-Agent': UA, Range: `bytes=0-${end - start}` };
    let up = await fetch(buildUp(), { headers });
    if (up.status === 403 || up.status === 410 || up.status === 404) {
      entry = await resolveFormats(videoId, true);
      pick = (itag && entry.formats.find((f) => String(f.itag) === itag)) || [...entry.formats].sort((a, b) => b.bitrate - a.bitrate)[0];
      const s2 = pick.size || 0;
      if (s2) { start = Math.min(start, s2 - 1); end = Math.min(start + AUDIO_CHUNK - 1, s2 - 1); }
      up = await fetch(buildUp(), { headers: { 'User-Agent': UA, Range: `bytes=0-${end - start}` } });
    }
    if (!up.ok && up.status !== 206) {
      res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('Stream upstream ' + up.status); return;
    }
    const chunkLen = Number(up.headers.get('content-length')) || (end - start + 1);
    const total = size || start + chunkLen;
    const out = {
      'Content-Type': up.headers.get('content-type') || pick.mime,
      'Content-Length': String(chunkLen),
      'Content-Range': `bytes ${start}-${start + chunkLen - 1}/${total}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'
    };
    res.writeHead(up.status, out);
    if (req.method === 'HEAD' || !up.body) { res.end(); return; }
    const nodeStream = Readable.fromWeb(up.body);
    nodeStream.on('error', () => { try { res.end(); } catch {} });
    req.on('close', () => { try { nodeStream.destroy(); } catch {} });
    nodeStream.pipe(res);
  } catch (e) {
    console.error('[auriton] audio:', e.message);
    if (!res.headersSent) sendJson(res, 500, { error: e.message });
    else try { res.end(); } catch {}
  }
}

// ------------------------------------------------------------------ server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
      res.end(); return;
    }
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, app: 'Auriton Music', time: new Date().toISOString() });
    if (url.pathname === '/api/resolve' && req.method === 'GET') {
      const videoId = url.searchParams.get('v');
      if (!videoId) return sendJson(res, 400, { error: 'Falta v' });
      const entry = await resolveFormats(videoId);
      return sendJson(res, 200, { formats: entry.formats.map((f) => ({ itag: f.itag, mime: f.mime, bitrate: f.bitrate, size: f.size })) });
    }
    if (url.pathname === '/api/audio') return await proxyAudio(req, res, url);
    if (url.pathname === '/api/yt' && req.method === 'POST') {
      const raw = await readBody(req);
      const body = JSON.parse(raw || '{}');
      const endpoint = String(body.endpoint || '');
      if (!/^[a-zA-Z/]{2,40}$/.test(endpoint)) return sendJson(res, 400, { error: 'endpoint inválido' });
      const payload = body.body && typeof body.body === 'object' ? body.body : {};
      const text = await innertube(endpoint, payload);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      res.end(text); return;
    }
    if (url.pathname === '/api/lyrics' && req.method === 'GET') {
      const data = await lyricsFor({
        title: url.searchParams.get('title') || '', artist: url.searchParams.get('artist') || '',
        album: url.searchParams.get('album') || '', duration: url.searchParams.get('duration') || ''
      });
      return sendJson(res, 200, data);
    }
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res, url.pathname);
    res.writeHead(405); res.end('Method not allowed');
  } catch (e) {
    console.error('[auriton] error:', e);
    if (!res.headersSent) sendJson(res, 500, { error: String(e.message || e) });
    else try { res.end(); } catch {}
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Auriton Music · http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n`);
  getYT().catch((e) => console.error('[auriton] no se pudo iniciar YouTube:', e.message));
});
