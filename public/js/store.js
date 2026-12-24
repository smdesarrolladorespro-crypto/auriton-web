// store.js — estado persistente de Auriton (localStorage + IndexedDB para blobs)
const KEY = 'auriton.state.v1';

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const THEMES = [
  { id: 'aurora', name: 'Aurora', tag: 'Violeta y cian', accent: '#8b7cff', accent2: '#37d7ff', bg: '#0b0b16', desc: 'Colaboración de serie' },
  { id: 'oceano', name: 'Océano', tag: 'Azul profundo', accent: '#3ea6ff', accent2: '#5eead4', bg: '#06121e', desc: 'Profundo y calmo' },
  { id: 'bosque', name: 'Bosque', tag: 'Verde esmeralda', accent: '#34d399', accent2: '#a3e635', bg: '#07130e', desc: 'Natural y orgánico' },
  { id: 'atardecer', name: 'Atardecer', tag: 'Naranja y rosa', accent: '#ff8a4c', accent2: '#ff5c8a', bg: '#180d0a', desc: 'Cálido, para la tarde' },
  { id: 'sakura', name: 'Sakura', tag: 'Rosa pétalo', accent: '#ff7ab8', accent2: '#ffc2e2', bg: '#180b14', desc: 'Suave y luminoso' },
  { id: 'medianoche', name: 'Medianoche', tag: 'Azul noche', accent: '#7c9cff', accent2: '#b6c2ff', bg: '#05070d', desc: 'Para escuchar de noche' },
  { id: 'neon', name: 'Neón', tag: 'Cian y magenta', accent: '#00e5ff', accent2: '#ff2fd6', bg: '#06060f', desc: 'Electrónico y vibrante' },
  { id: 'retro', name: 'Retro', tag: 'Ámbar setentero', accent: '#ffb454', accent2: '#ff6b35', bg: '#130d07', desc: 'Vinilos y válvulas' },
  { id: 'clasico', name: 'Clásico', tag: 'Dorado y negro', accent: '#e2c275', accent2: '#f5e6c8', bg: '#0b0a08', desc: 'Elegancia atemporal' }
];

export function defaultState() {
  return {
    version: 1,
    theme: 'aurora',
    settings: {
      eqPreset: 'flat', eqGains: new Array(10).fill(0),
      spatial: false, resonance: false, bass: 0, warmth: 0,
      crossfade: 2, autoplayMix: true
    },
    likes: [],
    playlists: [],
    history: [],
    recentSearches: [],
    stats: { totalSeconds: 0, tracks: {}, hours: new Array(24).fill(0), days: {} },
    downloads: [],
    locals: [],
    sleepMinutes: 0
  };
}

function mergeState(base, loaded) {
  if (!loaded || typeof loaded !== 'object') return base;
  const out = { ...base, ...loaded };
  out.settings = { ...base.settings, ...(loaded.settings || {}) };
  if (!Array.isArray(out.settings.eqGains) || out.settings.eqGains.length !== 10) out.settings.eqGains = new Array(10).fill(0);
  out.stats = { ...base.stats, ...(loaded.stats || {}) };
  if (!out.stats.hours || out.stats.hours.length !== 24) out.stats.hours = new Array(24).fill(0);
  if (!out.stats.tracks) out.stats.tracks = {};
  if (!out.stats.days) out.stats.days = {};
  for (const k of ['likes', 'playlists', 'history', 'recentSearches', 'downloads', 'locals']) if (!Array.isArray(out[k])) out[k] = [];
  return out;
}

let persisted = null;
export let state = defaultState();
try {
  persisted = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (persisted) state = mergeState(defaultState(), persisted);
} catch (e) { console.warn('estado corrupto', e); }

let saveTimer = null;
export function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flushSave(); }, 350);
}
export function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('no se pudo guardar', e); }
}
window.addEventListener('beforeunload', flushSave);
window.addEventListener('pagehide', flushSave);

// ------------------------------------------------------------------ likes / historial / búsquedas
export function isLiked(id) { return state.likes.some((t) => t.id === id); }

export function toggleLike(track) {
  if (!track) return false;
  const i = state.likes.findIndex((t) => t.id === track.id);
  if (i >= 0) state.likes.splice(i, 1); else state.likes.unshift({ ...track });
  save();
  return i < 0;
}

export function addHistory(track) {
  if (!track) return;
  const i = state.history.findIndex((t) => t.id === track.id);
  if (i >= 0) state.history.splice(i, 1);
  state.history.unshift({ ...track });
  if (state.history.length > 200) state.history.length = 200;
  save();
}

export function addSearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  const i = state.recentSearches.indexOf(q);
  if (i >= 0) state.recentSearches.splice(i, 1);
  state.recentSearches.unshift(q);
  if (state.recentSearches.length > 12) state.recentSearches.length = 12;
  save();
}

// ------------------------------------------------------------------ playlists
export function uid(prefix = 'p') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function createPlaylist(name, description = '') {
  const p = { id: uid('pl_'), name: name || 'Mi lista', description, tracks: [], createdAt: Date.now() };
  state.playlists.unshift(p); save(); return p;
}
export function deletePlaylist(id) {
  const i = state.playlists.findIndex((p) => p.id === id);
  if (i >= 0) state.playlists.splice(i, 1); save();
}
export function addToPlaylist(playlistId, track) {
  const p = state.playlists.find((x) => x.id === playlistId);
  if (!p) return false;
  if (p.tracks.some((t) => t.id === track.id)) return false;
  p.tracks.push({ ...track }); save(); return true;
}
export function removeFromPlaylist(playlistId, trackId) {
  const p = state.playlists.find((x) => x.id === playlistId);
  if (!p) return;
  p.tracks = p.tracks.filter((t) => t.id !== trackId); save();
}

// ------------------------------------------------------------------ estadísticas de escucha
export function addListening(track, seconds) {
  if (!track || !(seconds > 0)) return;
  const s = state.stats;
  s.totalSeconds = Math.round((s.totalSeconds + seconds) * 10) / 10;
  const key = track.id;
  let ent = s.tracks[key];
  if (!ent) { ent = { track: { ...track }, seconds: 0, plays: 0, last: 0 }; s.tracks[key] = ent; }
  ent.track = { ...track, thumb: track.thumb || ent.track.thumb };
  ent.seconds += seconds; ent.last = Date.now();
  const h = new Date().getHours();
  s.hours[h] = (s.hours[h] || 0) + seconds;
  const d = new Date().toISOString().slice(0, 10);
  s.days[d] = (s.days[d] || 0) + seconds;
  save();
}
export function countPlay(track) {
  if (!track) return;
  const s = state.stats;
  let ent = s.tracks[track.id];
  if (!ent) { ent = { track: { ...track }, seconds: 0, plays: 0, last: 0 }; s.tracks[track.id] = ent; }
  ent.plays = (ent.plays || 0) + 1; ent.last = Date.now();
  save();
}
export function statsForRange(range) {
  const s = state.stats;
  let total = 0; const tracks = new Map(); const hours = new Array(24).fill(0);
  if (range === 'all') {
    total = s.totalSeconds;
    for (const [k, v] of Object.entries(s.tracks)) tracks.set(k, { ...v });
    return { total, tracks, hours: s.hours.map((x) => x) };
  }
  const now = new Date();
  const since = range === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : new Date(now.getFullYear(), 0, 1).getTime();
  for (const [k, v] of Object.entries(s.tracks)) if ((v.last || 0) >= since) { total += v.seconds; tracks.set(k, { ...v }); }
  return { total, tracks, hours: s.hours.map((x) => x) };
}

// ------------------------------------------------------------------ IndexedDB (blobs de audio)
const DB_NAME = 'auriton-db';
let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('files')) r.result.createObjectStore('files'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}
export async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(value, key);
    tx.oncomplete = () => resolve(true); tx.onerror = () => reject(tx.error);
  });
}
export async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const r = db.transaction('files', 'readonly').objectStore('files').get(key);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
export async function idbDel(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').delete(key);
    tx.oncomplete = () => resolve(true); tx.onerror = () => reject(tx.error);
  });
}
export async function idbKeys() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const r = db.transaction('files', 'readonly').objectStore('files').getAllKeys();
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
