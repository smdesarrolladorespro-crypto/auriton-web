// player.js — motor de audio de Auriton Music (Web Audio + cola + Media Session)
import { state, save, addHistory, addListening, countPlay, idbGet } from './store.js';

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS = {
  flat: { name: 'Plano', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  rock: { name: 'Rock', gains: [5, 4, 2, 0, -1, 0, 2, 4, 5, 5] },
  pop: { name: 'Pop', gains: [-1, 1, 3, 4, 3, 1, -1, -1, 1, 2] },
  jazz: { name: 'Jazz', gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  clasica: { name: 'Clásica', gains: [4, 3, 2, 0, -1, -1, 0, 2, 3, 4] },
  electronica: { name: 'Electrónica', gains: [5, 4, 1, 0, -2, 1, 2, 4, 5, 4] },
  hiphop: { name: 'Hip-Hop', gains: [6, 5, 2, 0, -1, -1, 1, 2, 2, 3] },
  vocal: { name: 'Vocal', gains: [-2, -1, 0, 2, 4, 5, 4, 2, 0, -1] },
  bass: { name: 'Graves', gains: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0] },
  noche: { name: 'Noche', gains: [2, 1, 0, 0, -1, -2, -2, 0, 1, 2] }
};

export class Player {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    let vol = 0.9;
    try { const v = localStorage.getItem('auriton.volume'); if (v !== null) vol = Number(v); } catch {}
    this.volume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.9;
    this.audio.volume = this.volume;

    this.queue = [];
    this.index = -1;
    this.current = null;
    this.playing = false;
    this.loading = false;
    this.shuffle = false;
    this.repeat = 'off';
    this._listeners = {};
    this._loadSeq = 0;
    this._lastCT = 0;
    this._fadingOut = false;
    this._blobUrl = '';
    this._spatialTimer = null;
    this._ctxReady = false;

    this._bindAudio();
    this._bindMediaSession();
  }

  on(type, fn) { (this._listeners[type] ||= []).push(fn); return () => { const a = this._listeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }; }
  emit(type, detail) { for (const fn of this._listeners[type] || []) { try { fn(detail); } catch (e) { console.error(e); } } }

  // ------------------------------------------------------------------ grafo Web Audio
  ensureGraph() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this.source = this.ctx.createMediaElementSource(this.audio);
    this.preamp = this.ctx.createGain(); this.preamp.gain.value = 1;

    this.eq = EQ_FREQS.map((f) => {
      const b = this.ctx.createBiquadFilter();
      b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0; return b;
    });
    this.bass = this.ctx.createBiquadFilter(); this.bass.type = 'lowshelf'; this.bass.frequency.value = 110; this.bass.gain.value = 0;

    this.shaper = this.ctx.createWaveShaper(); this.shaper.oversample = '2x';
    this._setWarmthCurve(0);

    this.direct = this.ctx.createGain(); this.direct.gain.value = 1;
    this.spatialGain = this.ctx.createGain(); this.spatialGain.gain.value = 0;
    this.panner = this.ctx.createPanner();
    this.panner.panningModel = 'HRTF'; this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1; this.panner.maxDistance = 20; this.panner.rolloffFactor = 0.7;
    if (this.panner.positionX) { this.panner.positionX.value = 0; this.panner.positionY.value = 0; this.panner.positionZ.value = 1.2; }

    this.convolver = this.ctx.createConvolver();
    this.convolver.buffer = this._makeImpulse(2.2, 2.4);
    this.resGain = this.ctx.createGain(); this.resGain.gain.value = 0;

    this.master = this.ctx.createGain(); this.master.gain.value = 1;
    this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 256;

    let prev = this.source;
    const chain = [this.preamp, ...this.eq, this.bass, this.shaper];
    for (const node of chain) { prev.connect(node); prev = node; }
    prev.connect(this.direct); this.direct.connect(this.master);
    prev.connect(this.panner); this.panner.connect(this.spatialGain); this.spatialGain.connect(this.master);
    prev.connect(this.convolver); this.convolver.connect(this.resGain); this.resGain.connect(this.master);
    this.master.connect(this.analyser); this.analyser.connect(this.ctx.destination);

    this._ctxReady = true;
    this.applySettings();
  }

  _makeImpulse(duration, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _setWarmthCurve(amount) {
    const n = 1024; const curve = new Float32Array(n);
    const k = Number(amount) || 0;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = k <= 0 ? x : Math.tanh(x * (1 + k * 0.35)) / Math.tanh(1 + k * 0.35);
    }
    this.shaper.curve = curve;
  }

  applySettings() {
    if (!this.ctx) return;
    const s = state.settings;
    const now = this.ctx.currentTime;
    (s.eqGains || []).forEach((g, i) => { if (this.eq[i]) this.eq[i].gain.setTargetAtTime(Number(g) || 0, now, 0.02); });
    this.bass.gain.setTargetAtTime(Number(s.bass) || 0, now, 0.03);
    this._setWarmthCurve(s.warmth || 0);
    const sp = !!s.spatial;
    this.spatialGain.gain.setTargetAtTime(sp ? 1 : 0, now, 0.05);
    this.direct.gain.setTargetAtTime(sp ? 0 : 1, now, 0.05);
    this.resGain.gain.setTargetAtTime(s.resonance ? 0.30 : 0, now, 0.05);
    if (sp) this._startSpatial(); else this._stopSpatial();
  }

  _startSpatial() {
    if (this._spatialTimer) return;
    const p = this.panner;
    this._spatialTimer = setInterval(() => {
      if (!this.ctx) return;
      const t = performance.now() / 1000;
      const x = Math.sin(t * 0.6) * 1.6, z = Math.cos(t * 0.6) * 1.6, y = Math.sin(t * 0.31) * 0.35;
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
      else if (p.setPosition) p.setPosition(x, y, z);
    }, 40);
  }
  _stopSpatial() { if (this._spatialTimer) { clearInterval(this._spatialTimer); this._spatialTimer = null; } }

  // ------------------------------------------------------------------ eventos del <audio>
  _bindAudio() {
    const a = this.audio;
    a.addEventListener('play', () => { this.playing = true; this.emit('state'); this._syncMediaSession(); });
    a.addEventListener('pause', () => { this.playing = false; this.emit('state'); this._syncMediaSession(); });
    a.addEventListener('waiting', () => { this.loading = true; this.emit('loading'); });
    a.addEventListener('playing', () => { this.loading = false; this.emit('loading'); });
    a.addEventListener('canplay', () => { this.loading = false; this.emit('loading'); });
    a.addEventListener('loadedmetadata', () => { this.emit('time'); });
    a.addEventListener('timeupdate', () => this._onTime());
    a.addEventListener('ended', () => this._onEnded());
    a.addEventListener('error', () => {
      this.loading = false;
      if (this._loadSeq > 0) this.emit('error', { track: this.current, message: 'No se pudo reproducir esta pista' });
    });
  }

  _onTime() {
    const a = this.audio; const ct = a.currentTime;
    if (!a.paused && this.current && ct > this._lastCT) {
      const dt = ct - this._lastCT;
      if (dt > 0 && dt < 3) addListening(this.current, dt);
    }
    this._lastCT = ct;
    this.emit('time');

    const cf = Number(state.settings.crossfade) || 0;
    const dur = a.duration;
    if (cf > 0 && this._ctxReady && isFinite(dur) && dur > cf + 0.2 && !this._fadingOut) {
      const remaining = dur - ct;
      if (remaining <= cf && remaining > 0.05) {
        this._fadingOut = true;
        const g = this.master.gain; const now = this.ctx.currentTime;
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(g.value, 0.0001), now);
        g.linearRampToValueAtTime(0.0001, now + Math.max(remaining, 0.05));
      }
    }
    this._syncPosition();
  }

  _onEnded() {
    if (this.repeat === 'one') { this.audio.currentTime = 0; this.play(); return; }
    const ni = this._nextIndex(true);
    if (ni < 0) { this.playing = false; this.emit('state'); return; }
    this.index = ni;
    this.loadTrack(this.queue[ni], { autoplay: true });
  }

  _nextIndex(auto) {
    const n = this.queue.length;
    if (!n) return -1;
    if (this.shuffle) {
      if (n === 1) return 0;
      let r = this.index;
      for (let i = 0; i < 8 && r === this.index; i++) r = Math.floor(Math.random() * n);
      if (r === this.index) r = (this.index + 1) % n;
      return r;
    }
    if (this.index + 1 < n) return this.index + 1;
    if (auto) return this.repeat === 'all' ? 0 : -1;
    return 0;
  }

  // ------------------------------------------------------------------ reproducción
  async play() {
    try {
      this.ensureGraph();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      await this.audio.play();
    } catch (e) {
      this.emit('error', { track: this.current, message: e.message });
    }
  }
  pause() { this.audio.pause(); }
  toggle() { if (this.audio.paused) this.play(); else this.pause(); }

  async loadTrack(track, { autoplay = true } = {}) {
    if (!track) return;
    const seq = ++this._loadSeq;
    this.current = track;
    this.loading = true; this._fadingOut = false; this._lastCT = 0;
    this.emit('loading'); this.emit('track', track);

    let url = '';
    try {
      if (track.source === 'local') {
        const blob = await idbGet(track.localKey || ('local:' + track.id));
        if (!blob) throw new Error('El archivo local ya no está disponible');
        url = URL.createObjectURL(blob);
      } else if (track.offline) {
        const blob = await idbGet('dl:' + track.videoId);
        if (!blob) throw new Error('La descarga ya no está disponible');
        url = URL.createObjectURL(blob);
      } else {
        if (!track.videoId) throw new Error('Pista sin videoId');
        const r = await fetch('/api/resolve?v=' + encodeURIComponent(track.videoId));
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.formats?.length) throw new Error(j.error || 'No se pudo resolver el audio');
        const webmOk = this.audio.canPlayType('audio/webm; codecs="opus"') !== '';
        const mp4Ok = this.audio.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '';
        let fs = j.formats.filter((f) => (f.mime.includes('webm') ? webmOk : f.mime.includes('mp4') ? mp4Ok : true));
        if (!fs.length) fs = j.formats;
        const f = [...fs].sort((a, b) => b.bitrate - a.bitrate)[0];
        url = `/api/audio?v=${encodeURIComponent(track.videoId)}&itag=${f.itag}`;
      }
    } catch (e) {
      if (seq !== this._loadSeq) return;
      this.loading = false; this.emit('loading');
      this.emit('error', { track, message: e.message });
      return;
    }
    if (seq !== this._loadSeq) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); return; }

    if (this._blobUrl) { try { URL.revokeObjectURL(this._blobUrl); } catch {} this._blobUrl = ''; }
    if (url.startsWith('blob:')) this._blobUrl = url;
    this.audio.src = url;
    this.audio.load();
    if (this._ctxReady) {
      const g = this.master.gain; const now = this.ctx.currentTime;
      const cf = Math.min(Math.max(Number(state.settings.crossfade) || 0.15, 0.15), 2.5);
      g.cancelScheduledValues(now); g.setValueAtTime(0.0001, now); g.linearRampToValueAtTime(1, now + cf);
    }
    addHistory(track); countPlay(track);
    this._setMediaMetadata(track);
    if (autoplay) await this.play();
  }

  async playAt(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.index = i;
    await this.loadTrack(this.queue[i], { autoplay: true });
  }
  async playQueue(tracks, start = 0) {
    this.queue = (tracks || []).filter(Boolean).map((t) => ({ ...t }));
    this.emit('queue');
    if (!this.queue.length) return;
    start = Math.max(0, Math.min(start, this.queue.length - 1));
    this.index = start;
    await this.loadTrack(this.queue[start], { autoplay: true });
  }
  async next() {
    if (!this.queue.length) return;
    const ni = this._nextIndex(false);
    if (ni < 0) return;
    this.index = ni; await this.loadTrack(this.queue[ni], { autoplay: true });
  }
  async prev() {
    if (!this.queue.length) return;
    if (this.audio.currentTime > 3) { this.seek(0); return; }
    let ni = this.index - 1;
    if (ni < 0) ni = this.queue.length - 1;
    this.index = ni; await this.loadTrack(this.queue[ni], { autoplay: true });
  }
  enqueue(track, { next = false } = {}) {
    if (!track) return;
    if (next && this.queue.length) this.queue.splice(this.index + 1, 0, { ...track });
    else this.queue.push({ ...track });
    this.emit('queue');
  }
  removeFromQueue(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.queue.splice(i, 1);
    if (i < this.index) this.index--;
    else if (i === this.index) { if (this.queue.length) { this.index = Math.min(this.index, this.queue.length - 1); this.loadTrack(this.queue[this.index], { autoplay: this.playing }); } else { this.index = -1; this.current = null; this.audio.pause(); this.audio.removeAttribute('src'); this.emit('track', null); } }
    this.emit('queue');
  }
  seek(t) { const d = this.audio.duration; if (isFinite(d)) this.audio.currentTime = Math.max(0, Math.min(t, d - 0.05)); }
  seekPct(p) { const d = this.audio.duration; if (isFinite(d)) this.seek((Number(p) / 1000) * d); }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, Number(v))); this.audio.volume = this.volume; try { localStorage.setItem('auriton.volume', String(this.volume)); } catch {} this.emit('state'); }
  toggleShuffle() { this.shuffle = !this.shuffle; this.emit('queue'); }
  cycleRepeat() { this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off'; this.emit('queue'); }

  // ------------------------------------------------------------------ Media Session
  _setMediaMetadata(track) {
    if (!('mediaSession' in navigator)) return;
    const art = [];
    if (track.thumb) for (const s of ['96x96', '256x256', '512x512']) art.push({ src: track.thumb, sizes: s, type: 'image/jpeg' });
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: track.title || 'Auriton Music', artist: track.artist || '', album: track.album || '', artwork: art
      });
    } catch {}
    this._syncMediaSession();
  }
  _syncMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = this.playing ? 'playing' : 'paused'; } catch {}
  }
  _syncPosition() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const d = this.audio.duration;
    if (!isFinite(d) || d <= 0) return;
    try { navigator.mediaSession.setPositionState({ duration: d, playbackRate: this.audio.playbackRate || 1, position: Math.min(this.audio.currentTime, d) }); } catch {}
  }
  _bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (name, fn) => { try { ms.setActionHandler(name, fn); } catch {} };
    set('play', () => this.play());
    set('pause', () => this.pause());
    set('previoustrack', () => this.prev());
    set('nexttrack', () => this.next());
    set('seekto', (e) => { if (typeof e.seekTime === 'number') this.seek(e.seekTime); });
    set('seekbackward', (e) => this.seek(this.audio.currentTime - (e.seekOffset || 10)));
    set('seekforward', (e) => this.seek(this.audio.currentTime + (e.seekOffset || 10)));
  }
}

export const player = new Player();
