// api.js — catálogo de Audius (API REST pública, sin servidor propio)
import { AUDIUS_API_KEY } from './config.js';

const BASE = 'https://api.audius.co/v1';
const PAGE = 50;

function apiUrl(path, params = {}) {
  const q = new URLSearchParams({ app_name: 'AuritonMusic', ...params });
  if (AUDIUS_API_KEY) q.set('api_key', AUDIUS_API_KEY);
  return `${BASE}${path}?${q}`;
}
async function get(path, params) {
  const r = await fetch(apiUrl(path, params));
  if (!r.ok) throw new Error('Catálogo no disponible (' + r.status + ')');
  return (await r.json()).data;
}
export function streamUrl(id) { return apiUrl(`/tracks/${encodeURIComponent(id)}/stream`); }

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const art = (a) => a?.['480x480'] || a?.['1000x1000'] || a?.['150x150'] || '';

export function parseTrack(t) {
  if (!t?.id || t.is_streamable === false || t.is_delete) return null;
  return {
    source: 'audius', id: t.id, videoId: t.id, title: t.title || 'Sin título',
    artist: t.user?.name || 'Artista desconocido', artistId: t.user?.id || '', album: '', albumId: '',
    duration: t.duration || 0, durationText: t.duration ? fmtTime(t.duration) : '',
    thumb: art(t.artwork), downloadable: !!t.is_downloadable
  };
}
const tracksOf = (arr) => (arr || []).map(parseTrack).filter(Boolean);

function playlistCard(p) {
  if (!p?.id) return null;
  return { kind: p.is_album ? 'album' : 'playlist', id: p.id, title: p.playlist_name || 'Lista', subtitle: p.user?.name || '', thumb: art(p.artwork), round: false };
}
function artistCard(u) {
  if (!u?.id) return null;
  return { kind: 'artist', id: u.id, title: u.name || u.handle, subtitle: 'Artista', thumb: art(u.profile_picture), round: true };
}
const cards = (arr, fn) => (arr || []).map(fn).filter(Boolean);

export async function searchMusic(query, tab = 'songs') {
  if (tab === 'artists') return cards(await get('/users/search', { query }), artistCard);
  if (tab === 'albums' || tab === 'playlists') {
    const all = cards(await get('/playlists/search', { query }), playlistCard);
    return all.filter((c) => c.kind === (tab === 'albums' ? 'album' : 'playlist'));
  }
  return tracksOf(await get('/tracks/search', { query }));
}

export async function getHome() {
  const [week, playlists, latin] = await Promise.allSettled([
    get('/tracks/trending', { time: 'week' }),
    get('/playlists/trending', { time: 'week' }),
    get('/tracks/trending', { genre: 'Latin', time: 'month' })
  ]);
  const out = [];
  if (week.status === 'fulfilled') out.push({ title: 'Tendencias de la semana', tracks: tracksOf(week.value).slice(0, 12) });
  if (playlists.status === 'fulfilled') out.push({ title: 'Listas populares', items: cards(playlists.value, playlistCard) });
  if (latin.status === 'fulfilled') out.push({ title: 'Música latina', tracks: tracksOf(latin.value).slice(0, 10) });
  return out.filter((s) => (s.tracks || s.items).length);
}

async function getCollection(id, kind) {
  const [info, list] = await Promise.all([get(`/playlists/${encodeURIComponent(id)}`), get(`/playlists/${encodeURIComponent(id)}/tracks`)]);
  const p = Array.isArray(info) ? info[0] : info;
  if (!p) throw new Error('Lista no encontrada');
  const tracks = tracksOf(list);
  return {
    kind, id, title: p.playlist_name || 'Lista de reproducción', subtitle: p.user?.name || '',
    artist: p.user?.name || '', artistId: p.user?.id || '', description: p.description || '',
    trackCountText: tracks.length + ' canciones', thumb: art(p.artwork), tracks, related: [], continuation: ''
  };
}
export const getAlbum = (id) => getCollection(id, 'album');
export const getPlaylist = (id) => getCollection(id, 'playlist');
export async function getPlaylistMore() { return { tracks: [], continuation: '' }; }

export async function getArtist(id) {
  const u = await get(`/users/${encodeURIComponent(id)}`);
  if (!u) throw new Error('Artista no encontrado');
  const tracks = tracksOf(await get(`/users/${encodeURIComponent(id)}/tracks`, { sort: 'plays', limit: PAGE }));
  return { kind: 'artist', id, title: u.name || u.handle, description: u.bio || '', thumb: art(u.profile_picture), topTracks: tracks, sections: [] };
}

const mood = (name, genre) => ({ name, browseId: genre, params: '' });
export const MOODS = [
  mood('Calma', 'Ambient'), mood('Concentración', 'Lo-Fi'), mood('Energía', 'Electronic'), mood('Fiesta', 'Latin'),
  mood('Ejercicio', 'Hip-Hop/Rap'), mood('Pop', 'Pop'), mood('Rock', 'Rock'), mood('Jazz', 'Jazz')
];
export async function getMoods() { return { groups: [{ title: 'Explorar', items: MOODS }], items: MOODS }; }
export async function getMoodCategory(m) {
  const tracks = tracksOf(await get('/tracks/trending', { genre: m.browseId, time: 'month' }));
  return tracks.length ? [{ title: 'Lo más escuchado', tracks }] : [];
}
