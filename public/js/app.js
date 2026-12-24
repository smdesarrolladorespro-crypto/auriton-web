// app.js — Auriton Music (vistas, router, interacciones)
import {
  searchMusic, getHome, getAlbum, getPlaylist, getPlaylistMore, getArtist, getMoods, getMoodCategory,
  fmtTime, parseTrack
} from './api.js';
import {
  state, save, THEMES, toggleLike, isLiked, addSearch, createPlaylist, deletePlaylist,
  addToPlaylist, removeFromPlaylist, statsForRange, idbSet, idbGet, idbDel,
  uid, EQ_FREQS
} from './store.js';
import { player, EQ_PRESETS } from './player.js';
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const viewEl = document.getElementById('view');
const LISTS = new Map();
let listSeq = 0;
let renderSeq = 0;
let pageData = null;
let pendingTrack = null;
let currentSheet = '';
let lastVolume = 0.9;

const MOOD_SHORTCUTS = [
  { name: 'Calma', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uX1JOQWZFeDByc2Jm' },
  { name: 'Concentración', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uX0NvNGNhWThMYWRh' },
  { name: 'Dormir', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uX1MxaFQ3Z0JMZkN4' },
  { name: 'Ejercicio', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uXzIxYkNac21YZ2Z0' },
  { name: 'Energía', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uX2lRZUZiMnNrQnJW' },
  { name: 'Fiesta', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uXzJ1VXU5WElxcVdV' },
  { name: 'Gaming', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uX3NmUVV4Vzl3WGQ0' },
  { name: 'Navidad', browseId: 'FEmusic_moods_and_genres_category', params: 'ggMPOg1uXzdRM1lUOVVPUlQy' }
];

function holdList(tracks) { const id = 'L' + (++listSeq); LISTS.set(id, tracks || []); return id; }
function getList(id) { return LISTS.get(id) || []; }

function hiRes(url) {
  if (!url) return '';
  let u = url;
  if (u.includes('i.ytimg.com')) { u = u.replace('hqdefault', 'hq720').replace(/\/default\.jpg/, '/hqdefault.jpg'); return u; }
  u = u.replace(/=w\d+-h\d+[^=]*$/, '=w544-h544-l90-rj');
  return u;
}
function coverImg(thumb, cls) {
  if (!thumb) return `<div class="${cls} thumb-ph"></div>`;
  return `<img class="${cls}" loading="lazy" src="${esc(hiRes(thumb))}" alt="" />`;
}
function moodHref(m) { return `#/mood?name=${encodeURIComponent(m.name || '')}&browseId=${encodeURIComponent(m.browseId || '')}&params=${encodeURIComponent(m.params || '')}`; }
function greeting() { const h = new Date().getHours(); return h < 6 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'; }

function emptyState(iconName, title, sub = '') {
  return `<div class="empty"><div class="big-icon">${ic(iconName, 28)}</div><div style="font-weight:700;color:var(--text);font-size:15px;margin-bottom:4px">${esc(title)}</div><div>${sub}</div></div>`;
}
function skeleton(n = 7) { return `<div class="skeleton hero-skel"></div>${'<div class="skeleton line-skel"></div>'.repeat(n)}`; }

function cardHtml(c) {
  const href = c.kind === 'artist' ? `#/artist/${encodeURIComponent(c.id)}` : c.kind === 'album' ? `#/album/${encodeURIComponent(c.id)}` : `#/playlist/${encodeURIComponent(c.id)}`;
  return `<a class="card" href="${href}" title="${esc(c.title)}">
    <div class="cardart ${c.round ? 'round' : ''}">${coverImg(c.thumb, '')}<span class="cardplay">${ic('play', 18)}</span></div>
    <div class="cardtitle">${esc(c.title)}</div><div class="cardsub">${esc(c.subtitle || (c.kind === 'artist' ? 'Artista' : c.kind === 'album' ? 'Álbum' : 'Lista de reproducción'))}</div>
  </a>`;
}

function trackCardHtml(t, listId, i) {
  return `<button class="card card-btn" data-act="play" data-list="${listId}" data-index="${i}" title="${esc(t.title)}">
    <div class="cardart">${coverImg(t.thumb, '')}<span class="cardplay">${ic('play', 18)}</span></div>
    <div class="cardtitle">${esc(t.title)}</div><div class="cardsub">${esc(t.artist || '')}</div>
  </button>`;
}

function trackRows(tracks, listId, { showAlbum = true, showIndex = true, removePl = '' } = {}) {
  if (!tracks || !tracks.length) return emptyState('music', 'Nada por aquí', 'Añade canciones para verlas aquí.');
  const rows = tracks.map((t, i) => {
    const liked = isLiked(t.id);
    return `<div class="trow" data-act="play" data-list="${listId}" data-index="${i}" role="button" tabindex="0" aria-label="Reproducir ${esc(t.title)}">
      <div class="tindex"><span class="tnum">${showIndex ? i + 1 : ''}</span><span class="tplay">${ic('play', 15)}</span></div>
      ${coverImg(t.thumb, 'tthumb')}
      <div class="tmain"><div class="ttitle">${esc(t.title)}</div><div class="tartist">${esc(t.artist || 'Artista desconocido')}</div></div>
      <div class="talbum">${showAlbum ? esc(t.album || '') : ''}</div>
      <div class="tact">
        <button class="icon-btn small ${liked ? 'liked' : ''}" data-act="like" data-list="${listId}" data-index="${i}" title="Me gusta" aria-label="Me gusta">${liked ? ic('heartFill', 16) : ic('heart', 16)}</button>
        <button class="icon-btn small" data-act="addqueue" data-list="${listId}" data-index="${i}" title="Añadir a la cola" aria-label="Añadir a la cola">${ic('plus', 16)}</button>
        <button class="icon-btn small" data-act="addpl" data-list="${listId}" data-index="${i}" title="Añadir a una lista" aria-label="Añadir a una lista">${ic('list', 16)}</button>
        <button class="icon-btn small" data-act="download" data-list="${listId}" data-index="${i}" title="Descargar para escuchar sin conexión" aria-label="Descargar">${ic('download', 16)}</button>
        ${removePl ? `<button class="icon-btn small" data-act="rmfrompl" data-plid="${removePl}" data-trackid="${esc(t.id)}" title="Quitar de la lista" aria-label="Quitar">${ic('trash', 16)}</button>` : ''}
        <span class="tdur">${t.duration ? fmtTime(t.duration) : (t.durationText || '')}</span>
      </div>
    </div>`;
  }).join('');
  return `<div class="tracklist">${rows}</div>`;
}

function sectionHtml(sec) {
  if (sec.tracks) {
    const id = holdList(sec.tracks);
    return `<section class="section"><div class="section-head"><h2>${esc(sec.title || '')}</h2></div>${trackRows(sec.tracks, id)}</section>`;
  }
  if (!sec.items?.length) return '';
  return `<section class="section"><div class="section-head"><h2>${esc(sec.title || '')}</h2></div><div class="shelf-row">${sec.items.map(cardHtml).join('')}</div></section>`;
}

function heroArt(thumb, round = false) {
  return `<div class="hero-art ${round ? 'round' : ''}">${thumb ? `<img src="${esc(hiRes(thumb))}" alt="" />` : '<div class="thumb-ph" style="width:100%;height:100%"></div>'}</div>`;
}

function detailHtml(d) {
  const isAlbum = d.kind === 'album';
  const listId = holdList(d.tracks);
  const label = isAlbum ? 'Álbum' : d.kind === 'podcast' ? 'Podcast' : 'Lista de reproducción';
  const desc = d.description ? `<div class="hero-desc">${esc(d.description)}</div>` : '';
  return `<div class="hero">
      ${heroArt(d.thumb)}
      <div class="hero-info">
        <div class="eyebrow">${label}</div>
        <h1>${esc(d.title || '')}</h1>
        <div class="hero-meta">${d.artist ? `<a href="#/artist/${encodeURIComponent(d.artistId)}">${esc(d.artist)}</a> · ` : ''}${esc((d.subtitle || '').replace(/^[^·]*·\s*/, ''))}</div>
        <div class="hero-meta">${esc(d.trackCountText || '')}</div>
        ${desc}
        <div class="hero-actions">
          <button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button>
          <button class="btn" data-act="shuffleall" data-list="${listId}">${ic('shuffle', 16)} Aleatorio</button>
          ${d.artistId ? `<a class="btn btn-ghost" href="#/artist/${encodeURIComponent(d.artistId)}">Ver artista</a>` : ''}
          ${!isAlbum && !d.system ? `<button class="btn btn-ghost" data-act="newplaylistfromlist" data-list="${listId}">${ic('plus', 16)} Guardar como lista</button>` : ''}
        </div>
      </div>
    </div>
    <div class="section">
      ${trackRows(d.tracks, listId)}
      ${d.continuation ? `<div class="center mt16"><button class="btn" data-act="loadmore" data-list="${listId}">Cargar más canciones</button></div>` : ''}
    </div>
    ${(d.related || []).map(sectionHtml).join('')}`;
}

function pageHeroSkeleton() { viewEl.innerHTML = skeleton(9); }

function updateNavActive(name) {
  $$('.nav-main a[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
  $$('#mobile-nav a').forEach((a) => { const t = (a.getAttribute('href') || '').replace('#/', '').split('?')[0]; a.classList.toggle('active', t === name); });
  $$('.side-link').forEach((a) => { const t = (a.getAttribute('href') || '').replace('#/', '').split('?')[0]; a.classList.toggle('active', t === name); });
}

// ------------------------------------------------------------------ vistas
async function renderHome(seq) {
  const recent = state.history.slice(0, 14);
  const recentList = recent.length ? holdList(recent) : '';
  viewEl.innerHTML = `<div class="page-head">
      <div><div class="greeting">${greeting()}</div><h1>Escuchar ahora</h1>
      <p class="page-sub">Tu música y el catálogo completo de YouTube Music, sin anuncios.</p></div>
      <div class="row wrap"><a class="btn" href="#/search">${ic('search', 16)} Buscar</a></div>
    </div>
    <div class="suggestions">${MOOD_SHORTCUTS.slice(0, 8).map((m) => `<a class="suggestion" href="${moodHref(m)}">${esc(m.name)}</a>`).join('')}</div>
    <div class="skeleton hero-skel" style="height:150px"></div>
    <div class="skeleton line-skel"></div><div class="skeleton line-skel"></div>`;

  let home = [];
  try { home = await getHome(); } catch (e) { console.warn('home', e); }
  if (seq !== renderSeq) return;

  viewEl.innerHTML = `<div class="page-head">
      <div><div class="greeting">${greeting()}</div><h1>Escuchar ahora</h1>
      <p class="page-sub">Tu música y el catálogo completo de YouTube Music, sin anuncios.</p></div>
      <div class="row wrap"><a class="btn" href="#/search">${ic('search', 16)} Buscar</a>
      ${recent.length ? '<button class="btn btn-primary" data-act="shuffleall" data-list="' + recentList + '">' + ic('shuffle', 16) + ' Aleatorio</button>' : ''}</div>
    </div>
    <div class="suggestions">${MOOD_SHORTCUTS.slice(0, 8).map((m) => `<a class="suggestion" href="${moodHref(m)}">${esc(m.name)}</a>`).join('')}</div>
    ${recent.length ? `<section class="section"><div class="section-head"><h2>Escuchado recientemente</h2><a class="more" href="#/history">Ver todo</a></div><div class="shelf-row">${recent.map((t, i) => trackCardHtml(t, recentList, i)).join('')}</div></section>` : ''}
    ${home.length ? home.map(sectionHtml).join('') : (recent.length ? '' : emptyState('music', 'Empieza a escuchar', 'Busca tu primera canción en la barra de arriba.'))}
    <div class="section"><div class="section-head"><h2>Tu biblioteca</h2></div>
      <div class="stat-cards">
        <a class="stat-card" href="#/liked"><div class="ic">${ic('heart', 22)}</div><div class="num">${state.likes.length}</div><div class="lbl">Me gusta</div></a>
        <a class="stat-card" href="#/library"><div class="ic">${ic('list', 22)}</div><div class="num">${state.playlists.length}</div><div class="lbl">Listas propias</div></a>
        <a class="stat-card" href="#/downloads"><div class="ic">${ic('download', 22)}</div><div class="num">${state.downloads.length}</div><div class="lbl">Descargas</div></a>
        <a class="stat-card" href="#/stats"><div class="ic">${ic('chart', 22)}</div><div class="num">${Math.round(state.stats.totalSeconds / 60)}</div><div class="lbl">Minutos escuchados</div></a>
      </div>
    </div>`;
}

function searchTabs(q, tab) {
  const tabs = [['songs', 'Canciones'], ['albums', 'Álbumes'], ['artists', 'Artistas'], ['playlists', 'Listas'], ['podcasts', 'Podcasts']];
  return `<div class="tabs">${tabs.map(([k, n]) => `<a class="tab ${k === tab ? 'on' : ''}" href="#/search?q=${encodeURIComponent(q)}&tab=${k}">${n}</a>`).join('')}</div>`;
}

async function renderSearch(seq, params) {
  const q = (params.get('q') || '').trim();
  const tab = params.get('tab') || 'songs';
  const input = document.getElementById('search-input');
  if (input.value !== q) input.value = q;

  if (!q) {
    const rec = state.recentSearches.map((x) => `<a class="suggestion" href="#/search?q=${encodeURIComponent(x)}">${esc(x)}</a>`).join('');
    viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Explora el catálogo</div><h1>Buscar</h1><p class="page-sub">Canciones, álbumes, artistas, listas y podcasts de YouTube Music.</p></div></div>
      ${rec ? `<div class="section"><div class="section-head"><h2>Búsquedas recientes</h2></div><div class="suggestions">${rec}</div></div>` : ''}
      <div class="section"><div class="section-head"><h2>Estados de ánimo</h2><a class="more" href="#/moods">Ver todos</a></div><div class="moodgrid">${MOOD_SHORTCUTS.map((m) => `<a class="moodtile" href="${moodHref(m)}">${esc(m.name)} ${ic('chevronRight', 18)}</a>`).join('')}</div></section>`;
    return;
  }

  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Resultados</div><h1>«${esc(q)}»</h1></div></div>${searchTabs(q, tab)}<div class="spinner"></div>`;
  let items;
  try { items = await searchMusic(q, tab); } catch (e) {
    if (seq !== renderSeq) return; viewEl.innerHTML = `<div class="page-head"><div><h1>«${esc(q)}»</h1></div></div>${searchTabs(q, tab)}${emptyState('wifi', 'No se pudo buscar', esc(e.message))}`; return;
  }
  if (seq !== renderSeq) return;
  addSearch(q);
  let body;
  if (tab === 'songs' || tab === 'podcasts' || tab === 'videos') {
    const id = holdList(items);
    body = items.length
      ? `<div class="track-heading"><button class="btn btn-primary" data-act="playall" data-list="${id}">${ic('play', 16)} Reproducir todo</button><button class="btn" data-act="shuffleall" data-list="${id}">${ic('shuffle', 16)} Aleatorio</button><span class="muted tiny">${items.length} resultados</span></div>${trackRows(items, id)}`
      : emptyState('search', 'Sin resultados', 'Prueba con otras palabras o cambia de pestaña.');
  } else {
    body = items.length ? `<div class="card-grid">${items.map(cardHtml).join('')}</div>` : emptyState('search', 'Sin resultados', 'Prueba con otras palabras o cambia de pestaña.');
  }
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Resultados</div><h1>«${esc(q)}»</h1></div></div>${searchTabs(q, tab)}${body}`;
  refreshSidebarPlaylists();
}

async function renderAlbum(seq, id) {
  pageHeroSkeleton();
  const d = await getAlbum(id);
  if (seq !== renderSeq) return;
  pageData = d;
  viewEl.innerHTML = detailHtml(d);
}

async function renderPlaylist(seq, id) {
  pageHeroSkeleton();
  const d = await getPlaylist(id);
  if (seq !== renderSeq) return;
  pageData = d;
  viewEl.innerHTML = detailHtml(d);
}

function userPlaylistById(id) { return state.playlists.find((p) => p.id === id); }

function renderUserPlaylist(id) {
  const p = userPlaylistById(id);
  if (!p) { viewEl.innerHTML = emptyState('list', 'Lista no encontrada', ''); return; }
  const listId = holdList(p.tracks);
  viewEl.innerHTML = `<div class="hero">
      ${heroArt(p.tracks[0]?.thumb || '')}
      <div class="hero-info"><div class="eyebrow">Tu lista</div><h1>${esc(p.name)}</h1>
        <div class="hero-meta">${p.tracks.length} canciones${p.description ? ' · ' + esc(p.description) : ''}</div>
        <div class="hero-actions">
          <button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button>
          <button class="btn" data-act="shuffleall" data-list="${listId}">${ic('shuffle', 16)} Aleatorio</button>
          <button class="btn btn-ghost" data-act="renamepl" data-plid="${p.id}">Renombrar</button>
          <button class="btn btn-ghost btn-danger" data-act="deletepl" data-plid="${p.id}">Eliminar</button>
        </div>
      </div>
    </div><div class="section">${trackRows(p.tracks, listId, { removePl: p.id })}</div>`;
}

function renderLiked() {
  const tracks = state.likes;
  const listId = holdList(tracks);
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Colección</div><h1>Me gusta</h1><p class="page-sub">${tracks.length} canciones que te encantan.</p></div>
    <div class="row wrap">${tracks.length ? `<button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button><button class="btn" data-act="shuffleall" data-list="${listId}">${ic('shuffle', 16)} Aleatorio</button>` : ''}</div></div>
    <div class="section">${trackRows(tracks, listId)}</div>`;
}

function renderHistory() {
  const tracks = state.history;
  const listId = holdList(tracks);
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Colección</div><h1>Recientes</h1><p class="page-sub">Lo último que has escuchado.</p></div>
    <div class="row wrap">${tracks.length ? `<button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button><button class="btn btn-ghost" data-act="clearhistory">Limpiar historial</button>` : ''}</div></div>
    <div class="section">${tracks.length ? trackRows(tracks, listId) : emptyState('clock', 'Aún no hay historial', 'Reproduce una canción y aparecerá aquí.')}</div>`;
}

function renderDownloads() {
  const tracks = state.downloads;
  const listId = holdList(tracks);
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Sin conexión</div><h1>Descargas</h1><p class="page-sub">Tus canciones guardadas para escuchar sin internet.</p></div>
    <div class="row wrap">${tracks.length ? `<button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button><button class="btn" data-act="shuffleall" data-list="${listId}">${ic('shuffle', 16)} Aleatorio</button>` : ''}</div></div>
    <div class="section">${tracks.length ? trackRows(tracks, listId) : emptyState('download', 'Sin descargas', 'Pulsa el icono de descarga en cualquier canción para guardarla aquí.')}</div>`;
}

function renderLocals() {
  const tracks = state.locals;
  const listId = holdList(tracks);
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Tu música</div><h1>Archivos locales</h1><p class="page-sub">Reproduce tu propia música: MP3, FLAC, WAV, OGG…</p></div>
    <div class="row wrap"><button class="btn btn-primary" data-act="importlocal">${ic('plus', 16)} Importar archivos</button>${tracks.length ? `<button class="btn" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button>` : ''}</div></div>
    <div class="section">${tracks.length ? trackRows(tracks, listId, { showAlbum: false }) : emptyState('disc', 'Aún no has importado música', 'Añade archivos de audio desde tu dispositivo. Se guardan en tu navegador.')}</div>`;
}

async function renderArtist(seq, id) {
  pageHeroSkeleton();
  const d = await getArtist(id);
  if (seq !== renderSeq) return;
  pageData = d;
  const listId = holdList(d.topTracks);
  viewEl.innerHTML = `<div class="hero">
      ${heroArt(d.thumb, true)}
      <div class="hero-info"><div class="eyebrow">Artista</div><h1>${esc(d.title)}</h1>
        ${d.description ? `<div class="hero-desc">${esc(d.description)}</div>` : ''}
        <div class="hero-actions">
          ${d.topTracks.length ? `<button class="btn btn-primary" data-act="playall" data-list="${listId}">${ic('play', 16)} Reproducir</button><button class="btn" data-act="shuffleall" data-list="${listId}">${ic('shuffle', 16)} Aleatorio</button>` : ''}
        </div>
      </div>
    </div>
    ${d.topTracks.length ? `<section class="section"><div class="section-head"><h2>Canciones más escuchadas</h2></div>${trackRows(d.topTracks, listId)}</section>` : ''}
    ${d.sections.map(sectionHtml).join('')}`;
}

async function renderMoods(seq) {
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Encuentra tu sonido</div><h1>Estados de ánimo y géneros</h1><p class="page-sub">Listas seleccionadas para cada momento.</p></div></div><div class="spinner"></div>`;
  const data = await getMoods();
  if (seq !== renderSeq) return;
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Encuentra tu sonido</div><h1>Estados de ánimo y géneros</h1><p class="page-sub">Listas seleccionadas para cada momento.</p></div></div>
    ${data.groups.map((g) => `<section class="section"><div class="section-head"><h2>${esc(g.title || 'Explorar')}</h2></div><div class="moodgrid">${g.items.map((m) => `<a class="moodtile" href="${moodHref(m)}">${esc(m.name)} ${ic('chevronRight', 18)}</a>`).join('')}</div></section>`).join('')}`;
}

async function renderMood(seq, params) {
  const mood = { name: params.get('name') || 'Estado de ánimo', browseId: params.get('browseId') || 'FEmusic_moods_and_genres_category', params: params.get('params') || '' };
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/moods">Estados de ánimo</a></div><h1>${esc(mood.name)}</h1></div></div><div class="spinner"></div>`;
  const sections = await getMoodCategory(mood);
  if (seq !== renderSeq) return;
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/moods">Estados de ánimo</a></div><h1>${esc(mood.name)}</h1></div></div>${sections.length ? sections.map(sectionHtml).join('') : emptyState('compass', 'Sin contenido', 'Prueba con otro estado de ánimo.')}`;
}

function renderLibrary() {
  const ps = state.playlists;
  const cards = ps.map((p) => `<a class="card" href="#/userplaylist/${encodeURIComponent(p.id)}">
      <div class="cardart">${coverImg(p.tracks[0]?.thumb || '', '')}<span class="cardplay">${ic('play', 18)}</span></div>
      <div class="cardtitle">${esc(p.name)}</div><div class="cardsub">${p.tracks.length} canciones</div></a>`).join('');
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Tu música</div><h1>Tu biblioteca</h1><p class="page-sub">Me gusta, listas, descargas y archivos locales.</p></div>
      <div class="row wrap"><button class="btn btn-primary" data-act="newplaylist">${ic('plus', 16)} Nueva lista</button><button class="btn" data-act="importlocal">${ic('disc', 16)} Importar archivos</button></div></div>
    <div class="stat-cards">
      <a class="stat-card" href="#/liked"><div class="ic">${ic('heart', 22)}</div><div class="num">${state.likes.length}</div><div class="lbl">Me gusta</div></a>
      <a class="stat-card" href="#/history"><div class="ic">${ic('clock', 22)}</div><div class="num">${state.history.length}</div><div class="lbl">Recientes</div></a>
      <a class="stat-card" href="#/downloads"><div class="ic">${ic('download', 22)}</div><div class="num">${state.downloads.length}</div><div class="lbl">Descargas</div></a>
      <a class="stat-card" href="#/locals"><div class="ic">${ic('disc', 22)}</div><div class="num">${state.locals.length}</div><div class="lbl">Archivos locales</div></a>
    </div>
    <div class="section"><div class="section-head"><h2>Tus listas</h2></div>
      ${ps.length ? `<div class="card-grid">${cards}</div>` : emptyState('list', 'Aún no tienes listas', 'Crea una y añade las canciones que quieras.')}
    </div>
    <div class="section"><div class="section-head"><h2>Reproducir tus archivos</h2></div>
      <div class="panel"><p class="muted" style="margin:0 0 12px">Auriton también reproduce tu música local junto con el resto del catálogo.</p>
      <button class="btn" data-act="importlocal">${ic('plus', 16)} Elegir archivos de audio</button></div>
    </div>`;
}

function computeProfile(entries, hours) {
  if (!entries.length) return { name: 'Oyente nuevo', desc: 'Aún no sabemos qué tipo de oyente eres. Dale al play y tu perfil crecerá contigo.' };
  const sum = hours.reduce((a, b) => a + b, 0) || 1;
  const night = [22, 23, 0, 1, 2, 3, 4, 5].reduce((a, h) => a + (hours[h] || 0), 0);
  const morning = hours.slice(6, 12).reduce((a, b) => a + (b || 0), 0);
  const evening = hours.slice(18, 23).reduce((a, b) => a + (b || 0), 0);
  const total = entries.reduce((a, e) => a + e.seconds, 0) || 1;
  const topShare = entries[0].seconds / total;
  if (night / sum > 0.3) return { name: 'Búho nocturno', desc: 'La música cobra vida cuando todos duermen. Tus auriculares son la mejor compañía de la madrugada.' };
  if (morning / sum > 0.35) return { name: 'Madrugador', desc: 'Empiezas el día con el pie derecho, y con tu banda sonora bien elegida.' };
  if (evening / sum > 0.35) return { name: 'Alma de atardecer', desc: 'La hora dorada es tuya. Te gusta dejar que la música baje la intensidad del día.' };
  if (topShare > 0.45) return { name: 'Fiel a tu artista', desc: 'Cuando te gusta algo, lo exprimas hasta la última canción. Tus artistas favoritos tienen un lugar seguro.' };
  if (entries.length >= 25) return { name: 'Explorador musical', desc: 'Saltas de un género a otro sin miedo. Tu curiosidad es tu mejor lista de reproducción.' };
  return { name: 'Melómano en construcción', desc: 'Estás construyendo tu identidad sonora. Cada escucha te acerca a tu próximo artista favorito.' };
}

function renderStats(params) {
  const range = params.get('range') || 'all';
  const st = statsForRange(range);
  const entries = Array.from(st.tracks.values()).sort((a, b) => b.seconds - a.seconds);
  const artists = new Map();
  for (const e of entries) { const a = e.track.artist || 'Desconocido'; artists.set(a, (artists.get(a) || 0) + e.seconds); }
  const topArtists = Array.from(artists.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topSongs = entries.slice(0, 8);
  const hours = st.hours; const maxHour = Math.max(1, ...hours);
  const profile = computeProfile(entries, hours);
  const totalMin = Math.round(st.total / 60);
  const days = Object.keys(state.stats.days || {}).length;

  const ranges = [['month', 'Este mes'], ['year', 'Este año'], ['all', 'Todo el tiempo']];
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Tu historia musical</div><h1>Resumen</h1><p class="page-sub">Tus minutos, tus canciones y tus artistas favoritos.</p></div></div>
    <div class="tabs">${ranges.map(([k, n]) => `<a class="tab ${k === range ? 'on' : ''}" href="#/stats?range=${k}">${n}</a>`).join('')}</div>
    <div class="profile-banner"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.12em">Tu perfil de escucha</div><div class="pname">${esc(profile.name)}</div><p>${esc(profile.desc)}</p></div>
    <div class="stat-cards">
      <div class="stat-card"><div class="ic">${ic('clock', 22)}</div><div class="num">${totalMin.toLocaleString('es')}</div><div class="lbl">Minutos escuchados</div></div>
      <div class="stat-card"><div class="ic">${ic('music', 22)}</div><div class="num">${entries.length}</div><div class="lbl">Canciones distintas</div></div>
      <div class="stat-card"><div class="ic">${ic('user', 22)}</div><div class="num">${artists.size}</div><div class="lbl">Artistas distintos</div></div>
      <div class="stat-card"><div class="ic">${ic('sparkles', 22)}</div><div class="num">${days}</div><div class="lbl">Días con música</div></div>
    </div>
    ${entries.length ? `
    <div class="panel"><h3>Horas en que más escuchas</h3>
      <div class="barchart">${hours.map((v, i) => `<div class="bcol" title="${i}:00 — ${Math.round(v / 60)} min"><div class="bar" style="height:${Math.max(2, Math.round((v / maxHour) * 100))}%"></div><span class="bl">${i % 3 === 0 ? i : ''}</span></div>`).join('')}</div>
      <div class="tiny muted mt8">0 h — 23 h · tu hora favorita: ${hours.indexOf(Math.max(...hours))}:00</div>
    </div>
    <div class="panel"><h3>Tus canciones más escuchadas</h3><div class="hbars">
      ${topSongs.map((e) => `<div class="hbar"><span class="hname">${esc(e.track.title)}</span><span class="htrack"><span class="hfill" style="width:${Math.max(3, Math.round((e.seconds / topSongs[0].seconds) * 100))}%"></span></span><span class="hval">${Math.round(e.seconds / 60)} min</span></div>`).join('')}
    </div></div>
    <div class="panel"><h3>Tus artistas más escuchados</h3><div class="hbars">
      ${topArtists.map(([n, sec]) => `<div class="hbar"><span class="hname">${esc(n)}</span><span class="htrack"><span class="hfill" style="width:${Math.max(3, Math.round((sec / topArtists[0][1]) * 100))}%"></span></span><span class="hval">${Math.round(sec / 60)} min</span></div>`).join('')}
    </div></div>
    ` : `<div class="panel">${emptyState('chart', 'Tu resumen está vacío', 'Reproduce algunas canciones y volverás a ver tus estadísticas aquí.')}<div class="center"><a class="btn btn-primary" href="#/home">Escuchar ahora</a></div></div>`}`;
}

function renderSettings() {
  const s = state.settings;
  const themeCards = THEMES.map((t) => `<button class="theme-card ${state.theme === t.id ? 'on' : ''}" data-act="theme" data-theme="${t.id}">
      <div class="theme-swatch" style="background:linear-gradient(135deg, ${t.accent}, ${t.accent2})"></div>
      <div class="tname">${esc(t.name)}</div><div class="ttag">${esc(t.tag)}</div>
      ${state.theme === t.id ? '<span class="tcheck">✓</span>' : ''}
    </button>`).join('');
  const sw = (key) => `<button class="switch ${s[key] ? 'on' : ''}" data-act="toggle-setting" data-key="${key}" aria-label="${key}" aria-pressed="${s[key] ? 'true' : 'false'}"></button>`;
  viewEl.innerHTML = `<div class="page-head"><div><div class="eyebrow">Personalización</div><h1>Ajustes</h1><p class="page-sub">Sonido, tema y apariencia de Auriton.</p></div></div>
    <section class="section"><div class="section-head"><h2>Centro de colaboraciones</h2></div>
      <p class="page-sub" style="margin-top:-4px">Nueve identidades visuales. Toca una para transformar la app al instante.</p>
      <div class="theme-grid mt16">${themeCards}</div>
    </section>
    <section class="section"><div class="panel"><h3>Sonido</h3>
      <div class="setting-row"><div><div class="sname">Ecualizador de 10 bandas</div><div class="sdesc">Ajusta cada frecuencia o elige un preajuste.</div></div><button class="btn small" data-act="openeq">Abrir</button></div>
      <div class="setting-row"><div><div class="sname">Audio espacial 3D</div><div class="sdesc">Sonido envolvente HRTF que gira alrededor de tu cabeza.</div></div>${sw('spatial')}</div>
      <div class="setting-row"><div><div class="sname">Dolby Resonance</div><div class="sdesc">Un escenario más amplio y profundo con reverberación.</div></div>${sw('resonance')}</div>
      <div class="setting-row"><div><div class="sname">Realce de graves</div><div class="sdesc">Refuerza las frecuencias bajas.</div></div><div class="scontrol"><input type="range" data-setting-range="bass" min="0" max="12" step="1" value="${s.bass}" aria-label="Realce de graves" /><output data-output="bass">${s.bass} dB</output></div></div>
      <div class="setting-row"><div><div class="sname">Calidez de válvulas</div><div class="sdesc">Saturación suave, cálida, como un amplificador de válvulas.</div></div><div class="scontrol"><input type="range" data-setting-range="warmth" min="0" max="10" step="1" value="${s.warmth}" aria-label="Calidez" /><output data-output="warmth">${s.warmth}</output></div></div>
      <div class="setting-row"><div><div class="sname">Transición suave</div><div class="sdesc">Fundido de salida y entrada entre canciones (segundos).</div></div><div class="scontrol"><input type="range" data-setting-range="crossfade" min="0" max="10" step="0.5" value="${s.crossfade}" aria-label="Transición suave" /><output data-output="crossfade">${s.crossfade} s</output></div></div>
    </div></section>
    <section class="section"><div class="panel"><h3>Aplicación</h3>
      <div class="setting-row"><div><div class="sname">Instalar Auriton Music</div><div class="sdesc">Funciona como app: icono en el escritorio, pantalla completa y sin conexión.</div></div><button class="btn small" data-act="install">Instalar</button></div>
      <div class="setting-row"><div><div class="sname">Borrar datos locales</div><div class="sdesc">Elimina gustos, listas, historial, estadísticas y descargas.</div></div><button class="btn small btn-danger" data-act="reset">Restablecer</button></div>
      <div class="setting-row"><div><div class="sname">Acerca de Auriton Music</div><div class="sdesc">v1.0 · Reproductor audiófilo con el catálogo de YouTube Music. Inspirado en la experiencia de Voxtrona Music.</div></div></div>
    </div></section>`;
}

// ------------------------------------------------------------------ hoja (modal)
const sheet = document.getElementById('sheet');
const sheetTitle = document.getElementById('sheet-title');
const sheetBody = document.getElementById('sheet-body');
let lyricsTimer = null;

function openSheet(title, html, { wide = false } = {}) {
  sheetTitle.textContent = title;
  sheetBody.innerHTML = html;
  sheet.classList.toggle('wide', wide);
  if (!sheet.open) sheet.showModal();
}
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener('close', () => { stopLyricsTicker(); currentSheet = ''; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
document.getElementById('sheet-close').addEventListener('click', closeSheet);

function stopLyricsTicker() { if (lyricsTimer) { clearInterval(lyricsTimer); lyricsTimer = null; } }

function showEQ() {
  const g = state.settings.eqGains;
  currentSheet = 'eq';
  openSheet('Ecualizador y sonido', `
    <div class="eq-presets">${Object.entries(EQ_PRESETS).map(([k, p]) => `<button class="${state.settings.eqPreset === k ? 'on' : ''}" data-act="eqpreset" data-preset="${k}">${esc(p.name)}</button>`).join('')}</div>
    <div class="eq-bands">${EQ_FREQS.map((f, i) => `<label class="eq-band"><span class="eqv">${g[i] > 0 ? '+' : ''}${g[i]}</span><input type="range" data-eqband="${i}" min="-12" max="12" step="1" value="${g[i]}" aria-label="${f} Hz" /><span class="eqf">${f >= 1000 ? (f / 1000) + 'k' : f}</span></label>`).join('')}</div>
    <div class="eq-foot"><span class="muted tiny">−12 dB · 0 · +12 dB por banda</span><button class="btn small" data-act="eqreset">Restablecer EQ</button></div>
    <div class="sheet-actions">
      <button class="btn small ${state.settings.spatial ? 'btn-primary' : ''}" data-act="toggle-setting" data-key="spatial">Audio espacial 3D</button>
      <button class="btn small ${state.settings.resonance ? 'btn-primary' : ''}" data-act="toggle-setting" data-key="resonance">Dolby Resonance</button>
    </div>`);
}

function showQueue() {
  currentSheet = 'queue';
  const q = player.queue;
  if (!q.length) { openSheet('Cola de reproducción', emptyState('list', 'La cola está vacía', 'Añade canciones con el botón + de cualquier lista.')); return; }
  openSheet('Cola de reproducción', `${q.map((t, i) => `<div class="qrow ${i === player.index ? 'current' : ''}" data-act="queueplay" data-index="${i}" role="button" tabindex="0">
      <span class="qi">${i === player.index ? ic('play', 14) : i + 1}</span>${coverImg(t.thumb, '')}
      <div style="min-width:0"><div class="qt">${esc(t.title)}</div><div class="qa">${esc(t.artist || '')}</div></div>
      <button class="icon-btn" data-act="queueremove" data-index="${i}" aria-label="Quitar de la cola">${ic('x', 14)}</button></div>`).join('')}
    <div class="sheet-actions"><button class="btn small" data-act="clearqueue">Vaciar cola</button></div>`);
}

function parseLrc(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const times = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!times.length) continue;
    const t = line.replace(/\[[^\]]+\]/g, '').trim();
    if (!t) continue;
    for (const m of times) {
      const frac = m[3] ? Number('0.' + m[3].padEnd(3, '0')) : 0;
      out.push({ time: Number(m[1]) * 60 + Number(m[2]) + frac, text: t });
    }
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

async function showLyrics() {
  const t = player.current;
  if (!t) { toast('Pon una canción para ver su letra'); return; }
  stopLyricsTicker();
  currentSheet = 'lyrics';
  openSheet('Letra', `<div class="lyrics-empty"><div class="spinner"></div><div>Buscando letra para «${esc(t.title)}»…</div></div>`, { wide: true });
  let data = {};
  try {
    const q = new URLSearchParams({ title: t.title || '', artist: t.artist || '', album: t.album || '', duration: String(t.duration || 0) });
    data = await (await fetch('/api/lyrics?' + q)).json();
  } catch (e) { data = {}; }
  if (currentSheet !== 'lyrics' || player.current?.id !== t.id) return;

  if (data.synced) {
    const lines = parseLrc(data.synced);
    if (!lines.length) return renderPlainLyrics(data, t);
    sheetBody.innerHTML = `<div class="lyrics-meta">${esc(t.title)} — ${esc(t.artist || '')} · letra sincronizada</div>
      <div class="lyrics" id="lyrics-lines">${lines.map((l, i) => `<div class="lyric-line" data-time="${l.time}" data-i="${i}">${l.text.split(/\s+/).map((w) => `<span class="lw w">${esc(w)} </span>`).join('')}</div>`).join('')}</div>`;
    const container = document.getElementById('lyrics-lines');
    const els = $$('.lyric-line', container);
    let lastIdx = -1;
    lyricsTimer = setInterval(() => {
      const ct = player.audio.currentTime;
      let idx = -1;
      for (let i = 0; i < lines.length; i++) { if (lines[i].time <= ct) idx = i; else break; }
      if (idx !== lastIdx) {
        lastIdx = idx;
        els.forEach((el, i) => el.classList.toggle('active', i === idx));
        if (idx >= 0) { try { els[idx].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {} }
      }
      if (idx >= 0) {
        const start = lines[idx].time, end = idx + 1 < lines.length ? lines[idx + 1].time : start + 5;
        const prog = Math.max(0, Math.min(1, (ct - start) / Math.max(0.3, end - start)));
        const words = $$('.lw', els[idx]);
        const sung = Math.floor(prog * words.length);
        words.forEach((w, i) => w.classList.toggle('on', i <= sung));
      }
    }, 120);
    els.forEach((el, i) => el.addEventListener('click', () => player.seek(lines[i].time)));
  } else if (data.plain) {
    renderPlainLyrics(data, t);
  } else {
    sheetBody.innerHTML = `<div class="lyrics-empty"><div class="big-icon" style="margin:0 auto 12px;width:56px;height:56px;display:flex;align-items:center;justify-content:center;border-radius:16px;background:var(--panel)">${ic('mic', 28)}</div><div style="font-weight:700;color:var(--text)">No hay letra para «${esc(t.title)}»</div><div>LRCLIB no tiene una letra sincronizada de esta canción.</div></div>`;
  }
}

function renderPlainLyrics(data, t) {
  sheetBody.innerHTML = `<div class="lyrics-meta">${esc(t.title)} — ${esc(t.artist || '')} · letra</div><div class="lyrics-plain">${esc(data.plain)}</div>`;
}

function showNowPlaying() {
  const t = player.current;
  if (!t) { toast('Nada sonando todavía'); return; }
  currentSheet = 'nowplaying';
  openSheet('Ahora sonando', `<div class="np">
      <div class="np-art">${coverImg(t.thumb, '')}</div>
      <div><div class="eyebrow">Sonando ahora</div><div class="np-title">${esc(t.title)}</div><div class="np-artist">${esc(t.artist || '')}${t.album ? ' · ' + esc(t.album) : ''}</div>
        <button class="btn btn-primary" data-act="nptoggle">${player.playing ? ic('pause', 16) + ' Pausa' : ic('play', 16) + ' Reproducir'}</button>
        <div class="np-row">
          <button class="btn small" data-act="nplyrics">${ic('mic', 16)} Letra</button>
          <button class="btn small" data-act="npeq">${ic('sliders', 16)} Ecualizador</button>
          <button class="btn small" data-act="npqueue">${ic('list', 16)} Cola</button>
          <button class="btn small" data-act="nplike">${isLiked(t.id) ? ic('heartFill', 16) : ic('heart', 16)} Me gusta</button>
        </div>
      </div></div>`);
}

function openAddToPlaylist(track) {
  pendingTrack = track;
  currentSheet = 'addpl';
  const list = state.playlists.map((p) => `<button class="btn" style="justify-content:flex-start;width:100%" data-act="addtopl" data-plid="${p.id}">${ic('list', 16)} ${esc(p.name)} <span class="muted">· ${p.tracks.length}</span></button>`).join('');
  openSheet('Añadir a una lista', `<div class="muted" style="margin-bottom:12px">${esc(track.title)} — ${esc(track.artist || '')}</div>
    <div style="display:flex;flex-direction:column;gap:8px">${list || '<div class="muted">Todavía no tienes listas propias.</div>'}</div>
    <div class="sheet-actions"><button class="btn btn-primary" data-act="newplaylistfromtrack">${ic('plus', 16)} Crear lista nueva</button></div>`);
}

// ------------------------------------------------------------------ acciones
function toast(msg, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.getElementById('toast-wrap').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, ms);
}

function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  state.theme = t.id;
  const root = document.documentElement;
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent2', t.accent2);
  root.style.setProperty('--bg', t.bg);
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', t.bg);
  save();
}

function refreshSidebarPlaylists() {
  const wrap = document.getElementById('sidebar-playlists');
  if (!wrap) return;
  wrap.innerHTML = state.playlists.length
    ? state.playlists.map((p) => `<a href="#/userplaylist/${encodeURIComponent(p.id)}">${esc(p.name)}</a>`).join('')
    : '<div class="empty-link">Sin listas todavía</div>';
}

function renderSidebarMoods() {
  const wrap = document.getElementById('sidebar-moods');
  if (wrap) wrap.innerHTML = MOOD_SHORTCUTS.slice(0, 6).map((m) => `<a href="${moodHref(m)}">${esc(m.name)}</a>`).join('');
}

function pickFormat(formats) {
  const a = document.createElement('audio');
  const webmOk = a.canPlayType('audio/webm; codecs="opus"') !== '';
  const mp4Ok = a.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '';
  let fs = formats.filter((f) => (f.mime.includes('webm') ? webmOk : f.mime.includes('mp4') ? mp4Ok : true));
  if (!fs.length) fs = formats;
  return [...fs].sort((a2, b) => b.bitrate - a2.bitrate)[0];
}

async function downloadTrack(track) {
  if (!track || track.source === 'local') { toast('Esta pista ya es local'); return; }
  if (state.downloads.some((t) => t.id === track.id)) { toast('Ya está en tus descargas'); return; }
  try {
    toast('Descargando «' + track.title + '»…');
    const jr = await fetch('/api/resolve?v=' + encodeURIComponent(track.videoId));
    const j = await jr.json();
    if (!jr.ok || !j.formats?.length) throw new Error(j.error || 'No se pudo resolver el audio');
    const f = pickFormat(j.formats);
    const r = await fetch(`/api/audio?v=${encodeURIComponent(track.videoId)}&itag=${f.itag}`);
    if (!r.ok) throw new Error('Descarga fallida (' + r.status + ')');
    const blob = await r.blob();
    await idbSet('dl:' + track.videoId, blob);
    state.downloads.unshift({ ...track, offline: true, size: blob.size, downloadedAt: Date.now() });
    save();
    toast('Descarga lista: ' + track.title);
    if (parseHash().name === 'downloads') route();
  } catch (e) { toast('No se pudo descargar: ' + e.message); }
}

function parseLocalName(filename) {
  const base = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(.+?)\s+[-—–]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: 'Archivo local', title: base || filename };
}

function probeDuration(url) {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? Math.round(a.duration) : 0);
    a.onerror = () => resolve(0);
    a.src = url;
  });
}

async function importLocalFiles(files) {
  const arr = Array.from(files || []);
  if (!arr.length) return;
  toast('Importando ' + arr.length + ' archivo(s)…');
  let n = 0;
  for (const file of arr) {
    try {
      const id = uid('loc_');
      const key = 'local:' + id;
      const blob = new Blob([await file.arrayBuffer()], { type: file.type || 'audio/mpeg' });
      await idbSet(key, blob);
      const url = URL.createObjectURL(blob);
      const dur = await probeDuration(url);
      URL.revokeObjectURL(url);
      const { artist, title } = parseLocalName(file.name);
      state.locals.unshift({ id: key, localKey: key, source: 'local', title, artist, album: 'Archivo local', duration: dur, durationText: dur ? fmtTime(dur) : '', thumb: '', filename: file.name, size: blob.size });
      n++;
    } catch (e) { console.warn(e); }
  }
  save();
  toast(n + ' archivo(s) añadido(s) a tu música local');
  if (parseHash().name === 'locals') route();
}

function newPlaylistFlow() {
  const name = window.prompt('Nombre de la nueva lista de reproducción:');
  if (name && name.trim()) {
    const p = createPlaylist(name.trim());
    refreshSidebarPlaylists();
    toast('Lista «' + p.name + '» creada');
    if (parseHash().name === 'library') route();
    return p;
  }
  return null;
}

async function handleAction(el) {
  const act = el.dataset.act;
  const listId = el.dataset.list;
  const idx = Number(el.dataset.index);
  const track = Number.isFinite(idx) && listId ? getList(listId)[idx] : null;

  switch (act) {
    case 'play': {
      if (!track) break;
      const tracks = getList(listId);
      player.playQueue(tracks, idx);
      break;
    }
    case 'playall': {
      const tracks = getList(listId);
      if (tracks.length) player.playQueue(tracks, 0);
      break;
    }
    case 'shuffleall': {
      const tracks = getList(listId);
      if (!tracks.length) break;
      player.shuffle = true; player.emit('queue'); updatePlayerButtons();
      player.playQueue(tracks, Math.floor(Math.random() * tracks.length));
      break;
    }
    case 'like': {
      if (!track) break;
      const now = toggleLike(track);
      toast(now ? 'Añadida a Me gusta' : 'Quitada de Me gusta');
      syncLikeButtons();
      break;
    }
    case 'addqueue': {
      if (!track) break;
      player.enqueue(track);
      toast('Añadida a la cola: ' + track.title);
      break;
    }
    case 'addpl': {
      if (track) openAddToPlaylist(track);
      break;
    }
    case 'download': {
      if (track) downloadTrack(track);
      break;
    }
    case 'addtopl': {
      const plid = el.dataset.plid;
      if (pendingTrack && addToPlaylist(plid, pendingTrack)) { toast('Añadida a la lista'); refreshSidebarPlaylists(); closeSheet(); }
      else toast('Ya estaba en esa lista');
      break;
    }
    case 'newplaylistfromtrack': {
      const p = newPlaylistFlow();
      if (p && pendingTrack) { addToPlaylist(p.id, pendingTrack); toast('Añadida a «' + p.name + '»'); closeSheet(); refreshSidebarPlaylists(); }
      break;
    }
    case 'newplaylistfromlist': {
      const name = window.prompt('Nombre de la lista:');
      if (!name) break;
      const p = createPlaylist(name.trim());
      for (const t of getList(listId)) addToPlaylist(p.id, t);
      refreshSidebarPlaylists(); toast('Lista importada');
      location.hash = '#/userplaylist/' + encodeURIComponent(p.id);
      break;
    }
    case 'newplaylist': {
      newPlaylistFlow(); break;
    }
    case 'renamepl': {
      const p = userPlaylistById(el.dataset.plid);
      if (!p) break;
      const n = window.prompt('Nuevo nombre para la lista:', p.name);
      if (n && n.trim()) { p.name = n.trim(); save(); refreshSidebarPlaylists(); route(); }
      break;
    }
    case 'deletepl': {
      const p = userPlaylistById(el.dataset.plid);
      if (!p) break;
      if (window.confirm('¿Eliminar la lista «' + p.name + '»?')) { deletePlaylist(p.id); refreshSidebarPlaylists(); toast('Lista eliminada'); location.hash = '#/library'; }
      break;
    }
    case 'rmfrompl': {
      removeFromPlaylist(el.dataset.plid, el.dataset.trackid);
      toast('Canción quitada de la lista');
      route();
      break;
    }
    case 'loadmore': {
      const d = pageData;
      if (!d || !d.continuation) break;
      el.disabled = true; el.textContent = 'Cargando…';
      const more = await getPlaylistMore(d.continuation);
      d.tracks.push(...more.tracks);
      d.continuation = more.continuation || '';
      viewEl.innerHTML = detailHtml(d);
      break;
    }
    case 'clearhistory': {
      if (!window.confirm('¿Limpiar el historial de reproducción?')) break;
      state.history = []; save(); route(); toast('Historial limpiado');
      break;
    }
    case 'importlocal': {
      document.getElementById('local-file-input').click();
      break;
    }
    case 'theme': {
      applyTheme(el.dataset.theme);
      route();
      break;
    }
    case 'eqpreset': {
      const p = EQ_PRESETS[el.dataset.preset];
      if (!p) break;
      state.settings.eqPreset = el.dataset.preset;
      state.settings.eqGains = [...p.gains]; save(); player.applySettings();
      showEQ();
      break;
    }
    case 'eqreset': {
      state.settings.eqPreset = 'flat'; state.settings.eqGains = new Array(10).fill(0); save(); player.applySettings(); showEQ();
      break;
    }
    case 'openeq': { showEQ(); break; }
    case 'toggle-setting': {
      const key = el.dataset.key;
      state.settings[key] = !state.settings[key];
      save(); player.applySettings();
      el.classList.toggle('on', state.settings[key]);
      el.setAttribute('aria-pressed', String(!!state.settings[key]));
      if (currentSheet === 'eq') { const keep = currentSheet; currentSheet = keep; showEQ(); }
      if (parseHash().name === 'settings') renderSettings();
      break;
    }
    case 'queueplay': player.playAt(idx); showQueue(); break;
    case 'queueremove': player.removeFromQueue(idx); showQueue(); break;
    case 'clearqueue': {
      player.pause(); player.queue = []; player.index = -1; player.current = null;
      player.emit('track', null); player.emit('queue'); showQueue(); break;
    }
    case 'nptoggle': player.toggle(); showNowPlaying(); break;
    case 'nplyrics': showLyrics(); break;
    case 'npeq': showEQ(); break;
    case 'npqueue': showQueue(); break;
    case 'nplike': { if (player.current) { toggleLike(player.current); syncLikeButtons(); toast(isLiked(player.current.id) ? 'Añadida a Me gusta' : 'Quitada de Me gusta'); showNowPlaying(); } break; }
    case 'install': doInstall(); break;
    case 'reset': {
      if (window.confirm('¿Borrar todos los datos locales de Auriton Music?')) {
        try { await Promise.all((await idbKeysSafe()).map((k) => idbDel(k))); } catch {}
        localStorage.removeItem('auriton.state.v1'); location.hash = '#/home'; location.reload();
      }
      break;
    }
    case 'retry': route(); break;
  }
}

async function idbKeysSafe() {
  try { const mod = await import('./store.js'); return await mod.idbKeys(); } catch { return []; }
}

function syncLikeButtons() {
  $$('#view [data-act="like"]').forEach((b) => {
    const t = getList(b.dataset.list)[Number(b.dataset.index)];
    if (!t) return;
    const liked = isLiked(t.id);
    b.classList.toggle('liked', liked);
    b.innerHTML = liked ? ic('heartFill', 16) : ic('heart', 16);
  });
  const pb = document.getElementById('pb-like');
  if (player.current) {
    const liked = isLiked(player.current.id);
    pb.classList.toggle('liked', liked);
    pb.innerHTML = liked ? ic('heartFill', 18) : ic('heart', 18);
  }
  $$('#view .trow').forEach((r) => {
    const t = getList(r.dataset.list)[Number(r.dataset.index)];
    if (t) r.classList.toggle('playing', !!player.current && player.current.id === t.id);
  });
}

// ------------------------------------------------------------------ UI del reproductor
function updatePlayBtn() {
  const b = document.getElementById('pb-play');
  if (!b) return;
  b.innerHTML = player.playing ? ic('pause', 20) : ic('play', 20);
  b.title = player.playing ? 'Pausar' : 'Reproducir';
  b.setAttribute('aria-label', b.title);
}
function updatePlayerButtons() {
  const sh = document.getElementById('pb-shuffle');
  sh.classList.toggle('on', player.shuffle);
  const rp = document.getElementById('pb-repeat');
  rp.classList.toggle('on', player.repeat !== 'off');
  rp.innerHTML = player.repeat === 'one' ? ic('repeat1', 18) : ic('repeat', 18);
  rp.title = player.repeat === 'off' ? 'Repetir: off' : player.repeat === 'all' ? 'Repetir: todo' : 'Repetir: una';
  const likes = document.getElementById('pb-like');
  if (player.current) { const liked = isLiked(player.current.id); likes.classList.toggle('liked', liked); likes.innerHTML = liked ? ic('heartFill', 18) : ic('heart', 18); }
  else { likes.classList.remove('liked'); likes.innerHTML = ic('heart', 18); }
}
function updateNowPlaying(t) {
  if (!t) {
    document.getElementById('pb-title').textContent = 'Auriton Music';
    document.getElementById('pb-artist').textContent = 'Elige algo para escuchar';
    document.getElementById('pb-cover-img').removeAttribute('src');
    document.getElementById('pb-cover-img').style.display = 'none';
    document.getElementById('pb-dur').textContent = '0:00';
    document.getElementById('pb-cur').textContent = '0:00';
    document.getElementById('pb-seek').value = 0;
    document.title = 'Auriton Music';
    updatePlayerButtons();
    return;
  }
  const img = document.getElementById('pb-cover-img');
  if (t.thumb) { img.src = hiRes(t.thumb); img.style.display = 'block'; } else { img.removeAttribute('src'); img.style.display = 'none'; }
  document.getElementById('pb-title').textContent = t.title || '';
  document.getElementById('pb-artist').textContent = (t.artist || '') + (t.album ? ' · ' + t.album : '');
  document.getElementById('pb-dur').textContent = t.duration ? fmtTime(t.duration) : '0:00';
  document.title = (t.title || 'Auriton Music') + ' · Auriton Music';
  updatePlayerButtons();
  syncLikeButtons();
}
let seekDrag = false;
function updateTimeUI() {
  const a = player.audio;
  const ct = a.currentTime || 0;
  const dur = Number.isFinite(a.duration) ? a.duration : (player.current?.duration || 0);
  if (!seekDrag) {
    document.getElementById('pb-seek').value = dur ? Math.round((ct / dur) * 1000) : 0;
    document.getElementById('pb-cur').textContent = fmtTime(ct);
  }
  if (dur) document.getElementById('pb-dur').textContent = fmtTime(dur);

  const bar = document.getElementById('nowbar-fill');
  if (bar) bar.style.width = dur ? (ct / dur * 100) + '%' : '0%';
}

function wirePlayerUI() {
  document.getElementById('pb-play').addEventListener('click', () => player.toggle());
  document.getElementById('pb-prev').addEventListener('click', () => player.prev());
  document.getElementById('pb-next').addEventListener('click', () => player.next());
  document.getElementById('pb-shuffle').addEventListener('click', () => { player.toggleShuffle(); updatePlayerButtons(); toast(player.shuffle ? 'Aleatorio activado' : 'Aleatorio desactivado'); });
  document.getElementById('pb-repeat').addEventListener('click', () => { player.cycleRepeat(); updatePlayerButtons(); toast(player.repeat === 'off' ? 'Repetir desactivado' : player.repeat === 'all' ? 'Repetir todo' : 'Repetir una canción'); });
  document.getElementById('pb-like').addEventListener('click', () => { if (!player.current) return; toggleLike(player.current); syncLikeButtons(); toast(isLiked(player.current.id) ? 'Añadida a Me gusta' : 'Quitada de Me gusta'); });
  document.getElementById('pb-lyrics').addEventListener('click', showLyrics);
  document.getElementById('pb-queue').addEventListener('click', showQueue);
  document.getElementById('pb-eq').addEventListener('click', showEQ);
  document.getElementById('pb-expand').addEventListener('click', showNowPlaying);
  document.getElementById('pb-cover').addEventListener('click', showNowPlaying);
  const seek = document.getElementById('pb-seek');
  seek.addEventListener('input', () => { seekDrag = true; const d = player.audio.duration; if (isFinite(d)) document.getElementById('pb-cur').textContent = fmtTime((seek.value / 1000) * d); });
  seek.addEventListener('change', () => { seekDrag = false; player.seekPct(seek.value); });
  const vol = document.getElementById('pb-volume');
  vol.value = Math.round(player.volume * 100);
  lastVolume = player.volume || 0.9;
  vol.addEventListener('input', () => { player.setVolume(vol.value / 100); document.getElementById('pb-mute').innerHTML = player.volume === 0 ? ic('mute', 18) : ic('volume', 18); });
  document.getElementById('pb-mute').addEventListener('click', () => {
    if (player.volume > 0) { lastVolume = player.volume; player.setVolume(0); } else player.setVolume(lastVolume || 0.9);
    vol.value = Math.round(player.volume * 100);
    document.getElementById('pb-mute').innerHTML = player.volume === 0 ? ic('mute', 18) : ic('volume', 18);
  });

  const iconMap = { 'pb-prev': ['prev', 20], 'pb-next': ['next', 20], 'pb-shuffle': ['shuffle', 18], 'pb-repeat': ['repeat', 18], 'pb-like': ['heart', 18], 'pb-lyrics': ['mic', 18], 'pb-queue': ['list', 18], 'pb-eq': ['sliders', 18], 'pb-mute': ['volume', 18], 'pb-expand': ['expand', 18] };
  for (const [id, [name, size]] of Object.entries(iconMap)) document.getElementById(id).innerHTML = ic(name, size);
  document.getElementById('pb-play').innerHTML = ic('play', 20);
  updatePlayBtn(); updatePlayerButtons();
  const volIcon = document.getElementById('pb-mute'); if (volIcon) volIcon.innerHTML = player.volume === 0 ? ic('mute', 18) : ic('volume', 18);

  player.on('track', (t) => { updateNowPlaying(t); if (currentSheet === 'nowplaying') showNowPlaying(); if (currentSheet === 'queue') showQueue(); if (currentSheet === 'lyrics') showLyrics(); });
  player.on('state', () => { updatePlayBtn(); if (currentSheet === 'nowplaying') showNowPlaying(); });
  player.on('time', updateTimeUI);
  player.on('queue', updatePlayerButtons);
  player.on('loading', () => {});
  player.on('error', (d) => toast(d?.message || 'Error de reproducción'));
}

// ------------------------------------------------------------------ instalación / service worker
let deferredPrompt = null;
function doInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => { deferredPrompt = null; });
  } else toast('Usa el menú del navegador → «Instalar aplicación»');
}
function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; for (const id of ['install-btn', 'top-install']) { const b = document.getElementById(id); if (b) b.hidden = false; } });
  window.addEventListener('appinstalled', () => { toast('Auriton Music instalada'); for (const id of ['install-btn', 'top-install']) { const b = document.getElementById(id); if (b) b.hidden = true; } });
  document.getElementById('install-btn')?.addEventListener('click', doInstall);
  document.getElementById('top-install')?.addEventListener('click', doInstall);
}

// ------------------------------------------------------------------ eventos globales
function wireGlobalEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    e.preventDefault();
    Promise.resolve(handleAction(el)).catch((err) => { console.error(err); toast(err.message || 'Error'); });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest?.('.trow, .qrow');
    if (el && !e.target.closest('button')) { e.preventDefault(); el.click(); }
  });
  document.getElementById('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.getElementById('search-input').value.trim();
    if (!q) return;
    addSearch(q);
    location.hash = '#/search?q=' + encodeURIComponent(q) + '&tab=songs';
  });
  document.getElementById('nav-back').addEventListener('click', () => history.back());
  document.getElementById('nav-fwd').addEventListener('click', () => history.forward());
  document.getElementById('side-new-playlist').addEventListener('click', () => newPlaylistFlow());
  const fi = document.getElementById('local-file-input');
  fi.addEventListener('change', async () => { await importLocalFiles(fi.files); fi.value = ''; });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset?.eqband !== undefined) {
      const i = Number(t.dataset.eqband);
      state.settings.eqGains[i] = Number(t.value);
      state.settings.eqPreset = 'custom'; save(); player.applySettings();
      const v = t.closest('.eq-band')?.querySelector('.eqv'); if (v) v.textContent = (Number(t.value) > 0 ? '+' : '') + t.value;
      $$('#sheet .eq-presets button').forEach((b) => b.classList.remove('on'));
    } else if (t.dataset?.settingRange) {
      const key = t.dataset.settingRange; const v = Number(t.value);
      state.settings[key] = v; save(); player.applySettings();
      const out = document.querySelector(`[data-output="${key}"]`);
      if (out) out.textContent = key === 'bass' ? v + ' dB' : key === 'crossfade' ? v + ' s' : String(v);
    }
  });
}

function fillIcons() {
  $$('[data-ico]').forEach((el) => { el.innerHTML = ic(el.dataset.ico); });
  $$('[data-ico-btn]').forEach((el) => { const name = (el.dataset.icoBtn || '').replace(/-([a-z])/g, (m, c) => c.toUpperCase()); el.innerHTML = ic(name, 20); });
}

// ------------------------------------------------------------------ router
function parseHash() {
  const raw = (location.hash || '#/home').slice(1);
  const qi = raw.indexOf('?');
  const pp = qi >= 0 ? raw.slice(0, qi) : raw;
  const qs = qi >= 0 ? raw.slice(qi + 1) : '';
  let seg = pp.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  if (!seg.length) seg = ['home'];
  return { name: seg[0], seg, params: new URLSearchParams(qs) };
}

async function route() {
  const r = parseHash();
  renderSeq++;
  const seq = renderSeq;
  LISTS.clear(); pageData = null;
  updateNavActive(r.name);
  viewEl.scrollTop = 0;
  try {
    switch (r.name) {
      case 'home': await renderHome(seq); break;
      case 'search': await renderSearch(seq, r.params); break;
      case 'album': await renderAlbum(seq, r.seg[1]); break;
      case 'playlist': await renderPlaylist(seq, r.seg[1]); break;
      case 'artist': await renderArtist(seq, r.seg[1]); break;
      case 'moods': await renderMoods(seq); break;
      case 'mood': await renderMood(seq, r.params); break;
      case 'library': renderLibrary(); break;
      case 'liked': renderLiked(); break;
      case 'history': renderHistory(); break;
      case 'downloads': renderDownloads(); break;
      case 'locals': renderLocals(); break;
      case 'stats': renderStats(r.params); break;
      case 'settings': renderSettings(); break;
      case 'userplaylist': renderUserPlaylist(r.seg[1]); break;
      default: viewEl.innerHTML = emptyState('search', 'Página no encontrada', '<a href="#/home" style="color:var(--accent2)">Volver al inicio</a>');
    }
    syncLikeButtons();
  } catch (e) {
    console.error(e);
    if (seq === renderSeq) {
      viewEl.innerHTML = `<div class="empty"><div class="big-icon">${ic('wifi', 28)}</div><div style="font-weight:700;color:var(--text);font-size:15px;margin-bottom:4px">Algo salió mal</div><div>${esc(e.message)}</div></div><div class="center"><button class="btn" data-act="retry">Reintentar</button></div>`;
    }
  }
}

function init() {
  window.auriton = { player, state }; // acceso de depuración
  applyTheme(state.theme);
  fillIcons();
  wireGlobalEvents();
  wirePlayerUI();
  initInstall();
  refreshSidebarPlaylists();
  renderSidebarMoods();
  window.addEventListener('hashchange', route);
  if (!location.hash) location.hash = '#/home'; else route();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e)));
}

init();
