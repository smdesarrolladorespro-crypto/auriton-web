// api.js — catálogo de YouTube Music a través del proxy local /api/yt
export const FILTERS = {
  songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
  albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D',
  artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D',
  playlists: 'EgWKAQIoAWoKEAkQChAFEAMQBA%3D%3D',
  podcasts: 'EgWKAQJIAWoKEAkQChAFEAMQBA%3D%3D',
  videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D'
};

export async function yt(endpoint, body) {
  const r = await fetch('/api/yt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, body })
  });
  if (!r.ok) throw new Error('Catálogo no disponible (' + r.status + ')');
  return r.json();
}

// ------------------------------------------------------------------ utilidades de parseo
export function runsToStr(runs) { return (runs || []).map((r) => r.text || '').join(''); }

function pickThumb(thumbnails) {
  const arr = thumbnails || [];
  if (!arr.length) return '';
  return arr[arr.length - 1].url || '';
}
function thumbOf(x) {
  if (!x) return '';
  return pickThumb(
    x.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    x.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    x.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
    x.thumbnail?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    x.thumbnail?.backstageImageRenderer?.image?.thumbnails
  );
}
export function parseDuration(str) {
  if (!str) return 0;
  const p = String(str).trim().split(':').map(Number);
  if (p.some((n) => Number.isNaN(n))) return 0;
  return p.reduce((a, n) => a * 60 + n, 0);
}
export function fmtTime(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ pistas
export function parseTrack(raw) {
  const r = raw?.musicResponsiveListItemRenderer || raw;
  if (!r || !Array.isArray(r.flexColumns)) return null;
  const flex = r.flexColumns.map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
  const title = runsToStr(flex[0]).trim();
  if (!title) return null;

  const videoId = r.playlistItemData?.videoId
    || r.navigationEndpoint?.watchEndpoint?.videoId
    || flex.flat().find((run) => run.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint.watchEndpoint.videoId;
  if (!videoId) return null;

  const col1 = flex[1] || [];
  const col1Text = runsToStr(col1).trim();
  const parts = col1Text.split(/\s*[•·]\s*/).map((s) => s.trim()).filter(Boolean);

  const artistRuns = col1.filter((run) => {
    const id = run.navigationEndpoint?.browseEndpoint?.browseId || '';
    return id.startsWith('UC');
  });
  let artist = [...new Set(artistRuns.map((r) => r.text).filter(Boolean))].join(', ');
  if (!artist) artist = parts[0] || 'Artista desconocido';
  const artistId = artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';

  const albumRun = col1.find((run) => (run.navigationEndpoint?.browseEndpoint?.browseId || '').startsWith('MPRE'));
  let album = albumRun?.text || '';
  const albumId = albumRun?.navigationEndpoint?.browseEndpoint?.browseId || '';
  if (!album) {
    const cand = parts.find((p) => p !== artist && !/^\d/.test(p) && !/reproduc|visualiz|video/i.test(p));
    if (cand) album = cand;
  }

  let durationText = '';
  for (const col of r.fixedColumns || []) {
    const t = runsToStr(col.musicResponsiveListItemFixedColumnRenderer?.text?.runs).trim();
    if (/^\d+(:\d+)+$/.test(t)) durationText = t;
  }
  if (!durationText) {
    const dt = parts.find((p) => /^\d+(:\d+)+$/.test(p));
    if (dt) durationText = dt;
  }
  const duration = parseDuration(durationText);

  return {
    source: 'youtube', id: videoId, videoId, title, artist, artistId, album, albumId,
    duration, durationText: durationText || '', thumb: thumbOf(r)
  };
}

// ------------------------------------------------------------------ tarjetas (álbum/artista/lista/podcast)
function kindFromPage(browseId, pageType) {
  if ((pageType || '').includes('ARTIST') || (browseId || '').startsWith('UC')) return 'artist';
  if ((pageType || '').includes('ALBUM') || (browseId || '').startsWith('MPRE')) return 'album';
  if ((pageType || '').includes('PODCAST')) return 'podcast';
  return 'playlist';
}

export function parseCard(raw) {
  const tw = raw?.musicTwoRowItemRenderer;
  if (tw) {
    const be = tw.navigationEndpoint?.browseEndpoint;
    const id = be?.browseId || '';
    if (!id) return null;
    const pageType = be?.browseEndpointContextMusicConfig?.pageType;
    return {
      kind: kindFromPage(id, pageType),
      id, title: runsToStr(tw.title?.runs).trim(),
      subtitle: runsToStr(tw.subtitle?.runs).trim(),
      thumb: pickThumb(tw.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails),
      round: kindFromPage(id, pageType) === 'artist'
    };
  }
  const rl = raw?.musicResponsiveListItemRenderer;
  if (rl) {
    const flex = rl.flexColumns?.map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []) || [];
    const title = runsToStr(flex[0]).trim();
    const be = rl.navigationEndpoint?.browseEndpoint
      || flex[0]?.find((r) => r.navigationEndpoint?.browseEndpoint)?.navigationEndpoint.browseEndpoint;
    if (!be?.browseId) return null;
    const pageType = be.browseEndpointContextMusicConfig?.pageType;
    return {
      kind: kindFromPage(be.browseId, pageType), id: be.browseId, title,
      subtitle: runsToStr(flex[1]).trim(), thumb: thumbOf(rl),
      round: kindFromPage(be.browseId, pageType) === 'artist'
    };
  }
  return null;
}

// ------------------------------------------------------------------ búsqueda
export async function searchMusic(query, tab = 'songs') {
  const params = FILTERS[tab] || FILTERS.songs;
  const j = await yt('search', { query, params });
  const tabs = j?.contents?.tabbedSearchResultsRenderer?.tabs ?? [];
  const secs = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const out = [];
  for (const s of secs) {
    const shelf = s.musicShelfRenderer;
    if (!shelf?.contents) continue;
    for (const it of shelf.contents) {
      if (tab === 'songs' || tab === 'podcasts' || tab === 'videos') {
        const t = parseTrack(it);
        if (t) out.push(t);
      } else {
        const c = parseCard(it);
        if (c) out.push(c);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ inicio
export async function getHome() {
  const j = await yt('browse', { browseId: 'FEmusic_home' });
  const secs = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const sections = [];
  for (const s of secs) {
    if (s.musicCarouselShelfRenderer) {
      const c = s.musicCarouselShelfRenderer;
      const title = runsToStr(c.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs).trim();
      const items = (c.contents || []).map(parseCard).filter(Boolean);
      if (items.length) sections.push({ title, items });
    } else if (s.musicShelfRenderer) {
      const title = runsToStr(s.musicShelfRenderer.title?.runs).trim();
      const items = (s.musicShelfRenderer.contents || []).map((it) => parseTrack(it)).filter(Boolean);
      if (items.length) sections.push({ title, tracks: items });
    }
  }
  return sections;
}

// ------------------------------------------------------------------ álbum
function findHeader(secs) {
  for (const s of secs) {
    if (s.musicResponsiveHeaderRenderer) return s.musicResponsiveHeaderRenderer;
    if (s.musicEditablePlaylistDetailHeaderRenderer) return s.musicEditablePlaylistDetailHeaderRenderer;
  }
  return null;
}

export async function getAlbum(browseId) {
  const j = await yt('browse', { browseId });
  const c = j?.contents?.twoColumnBrowseResultsRenderer;
  if (!c) throw new Error('Álbum no encontrado');
  const tabSecs = c.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const head = findHeader(tabSecs);
  const secs = c.secondaryContents?.sectionListRenderer?.contents ?? [];
  let tracks = [];
  for (const s of secs) {
    if (s.musicShelfRenderer?.contents) tracks = s.musicShelfRenderer.contents.map(parseTrack).filter(Boolean);
  }
  let related = [];
  for (const s of secs) {
    if (s.musicCarouselShelfRenderer) {
      const title = runsToStr(s.musicCarouselShelfRenderer.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs).trim();
      const items = (s.musicCarouselShelfRenderer.contents || []).map(parseCard).filter(Boolean);
      if (items.length) related.push({ title, items });
    }
  }
  const artistRun = head?.straplineTextOne?.runs?.find((r) => (r.navigationEndpoint?.browseEndpoint?.browseId || '').startsWith('UC'));
  return {
    kind: 'album', id: browseId,
    title: runsToStr(head?.title?.runs).trim() || 'Álbum',
    subtitle: runsToStr(head?.subtitle?.runs).replace(/\s*•\s*/g, ' · ').trim(),
    artist: artistRun?.text || '', artistId: artistRun?.navigationEndpoint?.browseEndpoint?.browseId || '',
    description: runsToStr(head?.description?.runs || head?.description?.musicDescriptionShelfRenderer?.description?.runs).trim(),
    trackCountText: runsToStr(head?.secondSubtitle?.runs).trim(),
    thumb: pickThumb(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
    tracks, related
  };
}

// ------------------------------------------------------------------ playlist
export async function getPlaylist(browseId) {
  const j = await yt('browse', { browseId });
  const c = j?.contents?.twoColumnBrowseResultsRenderer;
  if (!c) throw new Error('Lista no encontrada');
  const tabSecs = c.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const head = findHeader(tabSecs);
  const secs = c.secondaryContents?.sectionListRenderer?.contents ?? [];
  let shelf = secs.find((s) => s.musicPlaylistShelfRenderer)?.musicPlaylistShelfRenderer;
  if (!shelf) shelf = secs.find((s) => s.musicShelfRenderer)?.musicShelfRenderer;
  const contents = shelf?.contents ?? [];
  const tracks = contents.map(parseTrack).filter(Boolean);
  let continuation = '';
  const last = contents[contents.length - 1];
  if (last?.continuationItemRenderer) continuation = last.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || '';
  if (!continuation && shelf?.continuations?.[0]) continuation = shelf.continuations[0].nextContinuationData?.continuation || '';
  return {
    kind: 'playlist', id: browseId,
    title: runsToStr(head?.title?.runs).trim() || 'Lista de reproducción',
    subtitle: runsToStr(head?.subtitle?.runs).replace(/\s*•\s*/g, ' · ').trim(),
    description: runsToStr(head?.description?.runs || head?.description?.musicDescriptionShelfRenderer?.description?.runs).trim(),
    trackCountText: runsToStr(head?.secondSubtitle?.runs).trim(),
    thumb: pickThumb(head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
    tracks, continuation
  };
}

export async function getPlaylistMore(continuation) {
  const j = await yt('browse', { continuation });
  const cc = j?.continuationContents?.musicPlaylistShelfContinuation;
  const contents = cc?.contents ?? [];
  const tracks = contents.map(parseTrack).filter(Boolean);
  const last = contents[contents.length - 1];
  return {
    tracks,
    continuation: last?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token || ''
  };
}

// ------------------------------------------------------------------ artista
export async function getArtist(channelId) {
  const j = await yt('browse', { browseId: channelId });
  const sc = j?.contents?.singleColumnBrowseResultsRenderer;
  if (!sc) throw new Error('Artista no encontrado');
  const header = j?.header?.musicImmersiveHeaderRenderer || j?.header?.musicVisualHeaderRenderer || {};
  const secs = sc.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  let topTracks = [];
  const sections = [];
  for (const s of secs) {
    if (s.musicShelfRenderer) {
      const tracks = (s.musicShelfRenderer.contents || []).map(parseTrack).filter(Boolean);
      if (tracks.length) topTracks = topTracks.length ? topTracks : tracks;
    } else if (s.musicCarouselShelfRenderer) {
      const title = runsToStr(s.musicCarouselShelfRenderer.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs).trim();
      const items = (s.musicCarouselShelfRenderer.contents || []).map(parseCard).filter(Boolean);
      if (items.length) sections.push({ title, items });
    }
  }
  return {
    kind: 'artist', id: channelId,
    title: runsToStr(header.title?.runs).trim() || 'Artista',
    description: runsToStr(header.description?.runs).trim(),
    thumb: pickThumb(header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
    topTracks, sections
  };
}

// ------------------------------------------------------------------ estados de ánimo / géneros
export async function getMoods() {
  const j = await yt('browse', { browseId: 'FEmusic_moods_and_genres' });
  const secs = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const groups = [];
  for (const s of secs) {
    const grid = s.gridRenderer;
    if (!grid) continue;
    const items = (grid.items || []).map((it) => {
      const b = it.musicNavigationButtonRenderer;
      if (!b) return null;
      const be = b.clickCommand?.browseEndpoint;
      return {
        name: runsToStr(b.buttonText?.runs).trim(),
        browseId: be?.browseId || 'FEmusic_moods_and_genres_category',
        params: be?.params || '',
        color: b.impressionEndpoint?.feedbackEndpoint?.feedbackToken ? '' : ''
      };
    }).filter(Boolean);
    if (items.length) groups.push({ title: runsToStr(grid.header?.gridHeaderRenderer?.title?.runs).trim(), items });
  }
  const seen = new Set();
  const all = [];
  for (const g of groups) for (const it of g.items) if (!seen.has(it.name)) { seen.add(it.name); all.push(it); }
  return { groups, items: all };
}

export async function getMoodCategory(mood) {
  const j = await yt('browse', { browseId: mood.browseId || 'FEmusic_moods_and_genres_category', params: mood.params || '' });
  const secs = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const sections = [];
  for (const s of secs) {
    if (s.musicCarouselShelfRenderer) {
      const title = runsToStr(s.musicCarouselShelfRenderer.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs).trim();
      const items = (s.musicCarouselShelfRenderer.contents || []).map(parseCard).filter(Boolean);
      if (items.length) sections.push({ title, items });
    } else if (s.musicShelfRenderer) {
      const title = runsToStr(s.musicShelfRenderer.title?.runs).trim();
      const items = (s.musicShelfRenderer.contents || []).map(parseTrack).filter(Boolean);
      if (items.length) sections.push({ title, tracks: items });
    }
  }
  return sections;
}
