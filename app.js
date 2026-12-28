'use strict';

/* ------------------------------------------------------------------ */
/* configuration (localStorage, no server required)                     */
/* ------------------------------------------------------------------ */
const CONFIG_KEY = 'soundtrack.pages.config.v1';
const REGIONS = [
  { id: 'TW', label: '台湾' },
  { id: 'HK', label: '香港' },
  { id: 'US', label: '美国' },
  { id: 'JP', label: '日本' },
  { id: 'CN', label: '中国大陆' },
];

const LOCAL_BACKEND = window.__LOCAL_BACKEND__ || '';
let config = { country: 'TW', backend: LOCAL_BACKEND };
try {
  const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
  if (saved.country) config.country = saved.country;
} catch { /* ignore invalid config */ }

function saveConfig() {
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify({ country: config.country })); } catch { /* ignore */ }
}
function isBackend() { return !!config.backend; }
function api(path) { return config.backend + path; }

/* ------------------------------------------------------------------ */
/* state + refs                                                        */
/* ------------------------------------------------------------------ */
const $ = (s) => document.querySelector(s);
const audio = $('#audio');
const tracks = new Map();          // token -> payload
let queue = [];                    // ordered tokens (play order)
let currentToken = null;
const LOOP_KEY = 'soundtrack.pages.loop.v1';
const LOOP_MODES = ['list', 'single', 'off'];
let loopMode = (() => {
  try { const v = localStorage.getItem(LOOP_KEY); return LOOP_MODES.includes(v) ? v : 'list'; }
  catch { return 'list'; }
})();
let searchES = null;
let searchAbort = null;
let sources = [];
const esc = (s) => (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICON_PLAY = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`;
const ICON_DL = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3v10m0 0l-4-4m4 4l4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* ------------------------------------------------------------------ */
/* sources / chips                                                     */
/* ------------------------------------------------------------------ */
async function loadSources() {
  const wrap = $('#chips');
  wrap.innerHTML = '';
  $('#sourcebarLabel').textContent = isBackend() ? '音乐源' : '曲库';

  if (isBackend()) {
    try {
      sources = await fetch(api('/api/sources')).then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    } catch (err) {
      toast('musicdl 后端不可用，已切回公开曲库');
      config.backend = '';
      syncSettingsView();
      sources = [];
    }
  } else {
    sources = [];
  }

  if (isBackend()) {
    sources.forEach(src => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (src.default ? ' on' : '');
      chip.dataset.id = src.id;
      chip.innerHTML = `<span class="dot"></span>${esc(src.label)}`;
      chip.onclick = () => {
        chip.classList.toggle('on');
        if (!document.querySelectorAll('.chip.on').length) chip.classList.add('on');
      };
      wrap.appendChild(chip);
    });
  } else {
    REGIONS.forEach(r => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (r.id === config.country ? ' on' : '');
      chip.dataset.id = r.id;
      chip.innerHTML = `<span class="dot"></span>${esc(r.label)}`;
      chip.onclick = () => {
        config.country = r.id;
        saveConfig();
        wrap.querySelectorAll('.chip').forEach(c => c.classList.remove('on'));
        chip.classList.add('on');
      };
      wrap.appendChild(chip);
    });
    const note = document.createElement('span');
    note.className = 'mode-note';
    note.textContent = '30 秒试听 · 无需后端';
    wrap.appendChild(note);
  }
  const ph = $('#placeholder');
  ph.querySelector('h2').textContent = '从一句歌词开始';
  ph.querySelector('p').textContent = isBackend()
    ? '已连接 musicdl 后端，输入关键词搜索完整曲目与同步歌词。'
    : '输入关键词，结果会逐条浮现 —— 纯前端直连公开曲库，无需后端。';
}
function activeSources() {
  return [...document.querySelectorAll('.chip.on')].map(c => c.dataset.id);
}

/* ------------------------------------------------------------------ */
/* search: iTunes public API (default) or musicdl SSE backend           */
/* ------------------------------------------------------------------ */
let searching = false;
let searchSeq = 0;

$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (searching) stopSearch();
  else runSearch();
});

function setSearchButton(active) {
  searching = active;
  const btn = $('#searchBtn');
  btn.textContent = active ? '停止搜索' : '搜索';
  btn.classList.toggle('stop', active);
}

function stopSearch() {
  searchSeq++;
  if (searchES) { searchES.close(); searchES = null; }
  if (searchAbort) { searchAbort.abort(); searchAbort = null; }
  setSearchButton(false);
  const count = tracks.size;
  setStatus(false, count ? `已停止 · 共 ${count} 首` : '已停止');
  if (count === 0) {
    $('#resultsHead').hidden = true;
    $('#placeholder').hidden = false;
    $('#placeholder').querySelector('h2').textContent = '已停止搜索';
    $('#placeholder').querySelector('p').textContent = '点击「搜索」重新查找，或换个关键词。';
  }
}

function resetResults() {
  tracks.clear();
  queue = [];
  $('#results').innerHTML = '';
  $('#placeholder').hidden = true;
  $('#resultsHead').hidden = false;
  setSearchButton(true);
}

function finishSearch(count, emptyTitle, emptyText) {
  setSearchButton(false);
  if (count === 0) {
    $('#resultsHead').hidden = true;
    $('#placeholder').hidden = false;
    $('#placeholder').querySelector('h2').textContent = emptyTitle || '没有找到结果';
    $('#placeholder').querySelector('p').textContent = emptyText || '换个关键词，或切换曲库地区。';
    setStatus(false, '');
  } else {
    setStatus(false, `共 ${count} 首`);
  }
}

function runSearch() {
  const q = $('#searchInput').value.trim();
  if (!q) return;
  const seq = ++searchSeq;
  if (searchES) { searchES.close(); searchES = null; }
  if (searchAbort) { searchAbort.abort(); searchAbort = null; }

  resetResults();
  if (isBackend()) runBackendSearch(q, seq);
  else runPublicSearch(q, seq);
}

async function runPublicSearch(q, seq) {
  const controller = new AbortController();
  searchAbort = controller;
  setStatus(true, '搜索中…');
  let count = 0;
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=25&country=${encodeURIComponent(config.country)}`;
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const items = (data.results || []).filter(r => r.previewUrl);
    // reveal one by one to mirror the streaming feel of the original page
    for (let i = 0; i < items.length; i++) {
      if (controller.signal.aborted || seq !== searchSeq) return;
      const t = mapITunes(items[i], i);
      tracks.set(t.token, t);
      queue.push(t.token);
      addRow(t);
      count++;
      setStatus(true, `已找到 ${count} 首…`);
      if (i + 1 < items.length) await new Promise(r => setTimeout(r, 45));
    }
    if (controller.signal.aborted || seq !== searchSeq) return;
    finishSearch(count, '没有找到结果', '换个关键词，或在上方切换曲库地区试试。');
  } catch (err) {
    if (err.name === 'AbortError' || seq !== searchSeq) return;
    console.warn('[search error]', err);
    finishSearch(count, '搜索失败', '无法连接公开曲库，请检查网络后重试。');
    toast('搜索失败，请检查网络');
  } finally {
    if (searchAbort === controller) searchAbort = null;
  }
}

function mapITunes(r, i) {
  const token = `it-${Date.now().toString(36)}-${i}`;
  const ms = Number(r.trackTimeMillis || 0);
  const secs = Math.floor(ms / 1000);
  return {
    token,
    source: 'iTunes',
    source_label: 'iTunes 试听',
    song_name: r.trackName || '未知曲目',
    singers: r.artistName || '未知艺人',
    album: r.collectionName || '',
    ext: 'm4a',
    file_size: '试听',
    duration: secs ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '',
    cover_url: r.artworkUrl100 ? r.artworkUrl100.replace('100x100bb', '600x600bb') : '',
    has_lyric: false,
    lossless: false,
    audio_url: r.previewUrl,
    download_url: r.previewUrl,
    lyric: '',
  };
}

function runBackendSearch(q, seq) {
  const srcs = activeSources();
  const pending = new Set(srcs);
  let count = 0;
  let finished = false;
  setStatus(true, '搜索中…');

  const url = api(`/api/search?q=${encodeURIComponent(q)}&sources=${encodeURIComponent(srcs.join(','))}`);
  const es = new EventSource(url);
  searchES = es;

  es.addEventListener('result', (ev) => {
    if (seq !== searchSeq) return;
    const raw = JSON.parse(ev.data);
    const t = {
      ...raw,
      audio_url: api(`/api/stream/${raw.token}`),
      cover_url: raw.cover_url ? api(`/api/cover/${raw.token}`) : '',
    };
    tracks.set(t.token, t);
    queue.push(t.token);
    addRow(t);
    count++;
    setStatus(true, `已找到 ${count} 首…`);
  });
  es.addEventListener('source_done', (ev) => pending.delete(JSON.parse(ev.data).source));
  es.addEventListener('source_error', (ev) => pending.delete(JSON.parse(ev.data).source));
  es.addEventListener('done', () => {
    if (seq !== searchSeq) return;
    finished = true;
    es.close(); searchES = null;
    finishSearch(count, '没有找到结果', '换个关键词，或在上方启用更多音乐源。');
  });
  es.onerror = () => {
    if (finished || seq !== searchSeq) return;
    es.close(); searchES = null;
    finishSearch(count, '搜索连接中断', '请确认 musicdl 后端已启动并允许跨域访问。');
    if (count === 0) toast('搜索连接中断，请检查后端');
  };
}

function setStatus(busy, text) {
  const el = $('#searchStatus');
  el.innerHTML = (busy ? '<span class="spin"></span>' : '') + (text || '');
}

/* ------------------------------------------------------------------ */
/* result rows                                                         */
/* ------------------------------------------------------------------ */
function addRow(t) {
  const li = document.createElement('li');
  li.className = 'row';
  li.dataset.token = t.token;
  const cover = t.cover_url
    ? `<img src="${esc(t.cover_url)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'"><span class="ph" style="display:none">♪</span>`
    : `<span class="ph">♪</span>`;
  li.innerHTML = `
    <div class="r-cover">
      ${cover}
      <span class="eq"><i></i><i></i><i></i></span>
    </div>
    <div class="r-title">
      <div class="name">${esc(t.song_name)}</div>
      <div class="artist">${esc(t.singers)}</div>
    </div>
    <div class="r-album">${esc(t.album) || '—'}</div>
    <div class="r-dur">${esc(t.duration) || '—'}</div>
    <div class="r-size ${t.lossless ? 'lossless' : ''}">${esc(t.file_size) || '—'}</div>
    <div class="r-ext"><span class="tag${t.lossless ? ' lossless' : ''}">${t.ext ? esc(t.ext.toUpperCase()) : '—'}</span></div>
    <div class="r-src"><span class="tag">${esc(t.source)}</span></div>
    <div class="r-act">
      <button class="a-play" title="播放">${ICON_PLAY}</button>
      <button class="a-dl" title="下载">${ICON_DL}</button>
    </div>`;
  li.querySelector('.a-play').onclick = (e) => { e.stopPropagation(); play(t.token); };
  li.querySelector('.a-dl').onclick = (e) => { e.stopPropagation(); startDownload(t.token, e.currentTarget); };
  li.ondblclick = () => play(t.token);
  $('#results').appendChild(li);
}

/* ------------------------------------------------------------------ */
/* playback + Web Audio visualizer                                     */
/* ------------------------------------------------------------------ */
let audioCtx = null, analyser = null, srcNode = null, vizData = null, vizRAF = null;

function ensureAudioGraph() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audioCtx = new AC();
  srcNode = audioCtx.createMediaElementSource(audio);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.8;
  srcNode.connect(analyser);
  analyser.connect(audioCtx.destination);
  vizData = new Uint8Array(analyser.frequencyBinCount);
  drawViz();
}

function play(token) {
  const t = tracks.get(token);
  if (!t) return;
  currentToken = token;
  ensureAudioGraph();
  if (audioCtx?.state === 'suspended') audioCtx.resume();

  audio.src = t.audio_url || t.download_url;
  audio.play().catch(() => toast('无法播放该曲目'));

  $('#player').dataset.empty = 'false';
  $('#npTitle').textContent = t.song_name;
  $('#npArtist').textContent = t.singers;
  const cv = $('#npCover');
  cv.innerHTML = `<div class="np-cover-fallback">♪</div>`;
  if (t.cover_url) {
    const img = new Image();
    img.onload = () => { cv.innerHTML = ''; cv.appendChild(img); };
    img.src = t.cover_url;
  }

  document.querySelectorAll('.row.playing').forEach(r => r.classList.remove('playing'));
  const row = document.querySelector(`.row[data-token="${token}"]`);
  if (row) row.classList.add('playing');

  loadLyrics(token);
}

function step(dir, auto = false) {
  if (!currentToken) return;
  if (auto && loopMode === 'single') { audio.currentTime = 0; audio.play(); return; }
  const i = queue.indexOf(currentToken);
  let next = queue[i + dir];
  if (!next) {
    if (loopMode === 'off') {
      if (auto) { audio.pause(); audio.currentTime = 0; syncPlayIcon(false); }
      return;
    }
    next = dir > 0 ? queue[0] : queue[queue.length - 1];
  }
  if (next) play(next);
}

const LOOP_LABELS = { list: '列表循环', single: '单曲循环', off: '顺序播放' };
function applyLoopMode() {
  const btn = $('#loopBtn');
  btn.className = `t-btn loop ${loopMode}`;
  btn.title = LOOP_LABELS[loopMode];
  btn.setAttribute('aria-label', LOOP_LABELS[loopMode]);
}
applyLoopMode();
$('#loopBtn').onclick = () => {
  loopMode = LOOP_MODES[(LOOP_MODES.indexOf(loopMode) + 1) % LOOP_MODES.length];
  try { localStorage.setItem(LOOP_KEY, loopMode); } catch { /* ignore */ }
  applyLoopMode();
  toast(LOOP_LABELS[loopMode]);
};

$('#playBtn').onclick = () => {
  if (!currentToken) { if (queue.length) play(queue[0]); return; }
  if (audio.paused) { if (audioCtx?.state === 'suspended') audioCtx.resume(); audio.play(); }
  else audio.pause();
};
$('#prevBtn').onclick = () => step(-1);
$('#nextBtn').onclick = () => step(1);
audio.addEventListener('ended', () => step(1, true));
audio.addEventListener('play', () => syncPlayIcon(true));
audio.addEventListener('pause', () => syncPlayIcon(false));

function syncPlayIcon(playing) {
  $('.ic-play').style.display = playing ? 'none' : 'block';
  $('.ic-pause').style.display = playing ? 'block' : 'none';
}

/* time + seek */
audio.addEventListener('loadedmetadata', () => { $('#durTime').textContent = fmt(audio.duration); });
audio.addEventListener('timeupdate', () => {
  const d = audio.duration || 0, c = audio.currentTime || 0;
  $('#curTime').textContent = fmt(c);
  const p = d ? (c / d) * 100 : 0;
  $('#seekFill').style.width = p + '%';
  $('#seekKnob').style.left = p + '%';
  syncLyric(c);
});
function fmt(s) { if (!isFinite(s)) return '0:00'; s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

dragControl($('#seekTrack'), (ratio) => { if (audio.duration) audio.currentTime = ratio * audio.duration; });
const volFill = $('#volFill');
audio.volume = 0.75;
dragControl($('#volTrack'), (ratio) => { audio.volume = ratio; volFill.style.width = (ratio * 100) + '%'; });

function dragControl(track, onSet) {
  const handle = (e) => {
    const rect = track.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    onSet(Math.min(1, Math.max(0, x / rect.width)));
  };
  let dragging = false;
  const down = (e) => { dragging = true; handle(e); e.preventDefault(); };
  track.addEventListener('mousedown', down);
  track.addEventListener('touchstart', down, { passive: false });
  window.addEventListener('mousemove', (e) => dragging && handle(e));
  window.addEventListener('touchmove', (e) => dragging && handle(e), { passive: false });
  window.addEventListener('mouseup', () => dragging = false);
  window.addEventListener('touchend', () => dragging = false);
}

/* visualizer */
function drawViz() {
  if (vizRAF) return;
  const canvas = $('#viz'), ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width = 220 * dpr, H = canvas.height = 44 * dpr;
  const render = () => {
    vizRAF = requestAnimationFrame(render);
    ctx.clearRect(0, 0, W, H);
    const bars = 40;
    let data;
    if (analyser && !audio.paused) { analyser.getByteFrequencyData(vizData); data = vizData; }
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#FFB46B'); grad.addColorStop(1, '#FF6B9D');
    ctx.fillStyle = grad;
    const gap = 2 * dpr, bw = (W - gap * (bars - 1)) / bars;
    for (let i = 0; i < bars; i++) {
      let v;
      if (data) { v = (data[Math.floor(i * data.length / bars)] / 255); }
      else { v = 0.06 + 0.04 * Math.abs(Math.sin(Date.now() / 600 + i)); }
      const bh = Math.max(2 * dpr, v * H);
      const x = i * (bw + gap), y = (H - bh) / 2;
      const r = Math.min(bw / 2, 2 * dpr);
      roundRect(ctx, x, y, bw, bh, r); ctx.fill();
    }
  };
  render();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* lyrics (synced LRC when connected to a musicdl backend)             */
/* ------------------------------------------------------------------ */
let lyricLines = [];   // {t, text}
let lyricActive = -1;

async function loadLyrics(token) {
  lyricLines = []; lyricActive = -1;
  const scroll = $('#lyricsScroll');
  if (!isBackend()) {
    scroll.innerHTML = '<div class="empty">公开试听源不提供歌词。<br>在右上角「设置」中填入 musicdl 后端地址，即可显示同步歌词。</div>';
    return;
  }
  scroll.innerHTML = '<div class="empty">加载歌词…</div>';
  try {
    const { lyric } = await fetch(api(`/api/lyric/${token}`)).then(r => r.json());
    lyricLines = parseLRC(lyric);
    if (!lyricLines.length) { scroll.innerHTML = '<div class="empty">暂无歌词</div>'; return; }
    scroll.innerHTML = '';
    lyricLines.forEach((l, i) => {
      const d = document.createElement('div');
      d.className = 'lr'; d.dataset.i = i; d.textContent = l.text;
      d.onclick = () => { if (audio.duration) audio.currentTime = l.t; };
      scroll.appendChild(d);
    });
  } catch { scroll.innerHTML = '<div class="empty">暂无歌词</div>'; }
}
function parseLRC(text) {
  if (!text) return [];
  const out = [];
  for (const line of text.split('\n')) {
    const times = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const content = line.replace(/\[[^\]]*\]/g, '').trim();
    if (!content) continue;
    for (const m of times) {
      const t = (+m[1]) * 60 + (+m[2]) + (m[3] ? (+('0.' + m[3])) : 0);
      out.push({ t, text: content });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
function syncLyric(c) {
  if (!lyricLines.length) return;
  let idx = -1;
  for (let i = 0; i < lyricLines.length; i++) { if (lyricLines[i].t <= c + 0.2) idx = i; else break; }
  if (idx === lyricActive) return;
  lyricActive = idx;
  const scroll = $('#lyricsScroll');
  scroll.querySelectorAll('.lr.active').forEach(e => e.classList.remove('active'));
  const el = scroll.querySelector(`.lr[data-i="${idx}"]`);
  if (el) {
    el.classList.add('active');
    if ($('#lyricsPanel').classList.contains('open')) {
      const top = el.offsetTop - scroll.clientHeight / 2 + el.clientHeight / 2;
      scroll.scrollTo({ top, behavior: 'smooth' });
    }
  }
}
$('#lyricsToggle').onclick = () => {
  const p = $('#lyricsPanel');
  p.classList.toggle('open');
  $('#lyricsToggle').classList.toggle('on', p.classList.contains('open'));
  if (p.classList.contains('open')) { $('#dlDrawer').classList.remove('open'); $('#settingsDrawer').classList.remove('open'); }
};
$('#lyricsClose').onclick = () => { $('#lyricsPanel').classList.remove('open'); $('#lyricsToggle').classList.remove('on'); };

/* ------------------------------------------------------------------ */
/* downloads                                                           */
/* ------------------------------------------------------------------ */
let dlCount = 0;
const fab = document.createElement('button');
fab.className = 'dl-fab'; fab.title = '下载列表';
fab.innerHTML = `${ICON_DL}<span class="badge">0</span>`;
fab.onclick = () => { $('#dlDrawer').classList.toggle('open'); $('#lyricsPanel').classList.remove('open'); $('#settingsDrawer').classList.remove('open'); };
document.body.appendChild(fab);
$('#dlClose').onclick = () => $('#dlDrawer').classList.remove('open');

function safeName(name) {
  return (name || 'track').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 100) || 'track';
}
function mb(b) { return (b / 1048576).toFixed(1) + 'MB'; }

async function startDownload(token, btn) {
  const t = tracks.get(token);
  if (!t) return;
  if (btn) btn.classList.add('busy');
  const item = addDlItem(t);
  try {
    if (isBackend()) {
      const res = await fetch(api('/api/download'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      }).then(r => r.json());
      if (res.error) throw new Error(res.error);
      trackDownload(res.download_id, item, btn);
    } else {
      await downloadPreview(t, item, btn);
    }
  } catch (err) {
    setDlError(item, btn, err.message || '下载失败');
    toast('下载失败：' + (err.message || '请重试'));
  }
}

function addDlItem(t) {
  const list = $('#dlList');
  const empty = list.querySelector('.dl-empty'); if (empty) empty.remove();
  const li = document.createElement('li');
  li.className = 'dl-item';
  li.innerHTML = `
    <div class="dl-name">${esc(t.song_name)} · ${esc(t.singers)}</div>
    <div class="dl-bar"><i></i></div>
    <div class="dl-stat"><span class="prog">准备中…</span><span class="s"></span></div>`;
  list.prepend(li);
  dlCount++; fab.classList.add('has'); fab.querySelector('.badge').textContent = dlCount;
  return li;
}

function setDlError(item, btn, message) {
  item.classList.add('error');
  item.querySelector('.dl-bar i').style.width = '100%';
  item.querySelector('.prog').textContent = '失败';
  item.querySelector('.s').textContent = String(message).slice(0, 30);
  if (btn) btn.classList.remove('busy');
}

async function downloadPreview(t, item, btn) {
  const url = t.download_url;
  if (!url) throw new Error('没有可用的音频地址');
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const total = Number(resp.headers.get('Content-Length') || 0);
  const bar = item.querySelector('.dl-bar i');
  const prog = item.querySelector('.prog');
  const stat = item.querySelector('.s');

  let chunks = [], done = 0;
  if (resp.body && resp.body.getReader) {
    const reader = resp.body.getReader();
    while (true) {
      const { value, done: ended } = await reader.read();
      if (ended) break;
      chunks.push(value);
      done += value.length;
      bar.style.width = (total ? Math.min(100, done / total * 100) : 12) + '%';
      prog.textContent = mb(done) + (total ? ' / ' + mb(total) : '');
    }
  } else {
    const buf = await resp.arrayBuffer();
    chunks = [new Uint8Array(buf)];
    done = buf.byteLength;
  }

  const blob = new Blob(chunks, { type: 'audio/mp4' });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.className = 'dl-save';
  a.href = objectUrl;
  a.download = `${safeName(t.song_name)} - ${safeName(t.singers)}.m4a`;
  a.textContent = '↓ 保存到本地';
  item.appendChild(a);
  a.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);

  item.classList.add('done');
  bar.style.width = '100%';
  prog.textContent = mb(done);
  stat.textContent = '完成';
  if (btn) btn.classList.remove('busy');
  toast('试听下载完成：' + (t.song_name || ''));
}

function trackDownload(id, item, btn) {
  const es = new EventSource(api(`/api/download/${id}/progress`));
  es.addEventListener('progress', (ev) => {
    const d = JSON.parse(ev.data);
    const bar = item.querySelector('.dl-bar i');
    const prog = item.querySelector('.prog');
    const s = item.querySelector('.s');
    if (d.status === 'error') {
      setDlError(item, btn, d.message || '失败');
      es.close(); return;
    }
    const total = d.total || 0, done = d.downloaded || 0;
    const pct = total ? Math.min(100, done / total * 100) : 0;
    bar.style.width = (total ? pct : 8) + '%';
    prog.textContent = mb(done) + (total ? ' / ' + mb(total) : '');
    if (d.status === 'downloading' && d.speed) s.textContent = mb(d.speed) + '/s';
    if (d.status === 'done') {
      item.classList.add('done');
      bar.style.width = '100%';
      prog.textContent = mb(d.total || done);
      s.textContent = '完成';
      const a = document.createElement('a');
      a.className = 'dl-save'; a.href = api(`/api/file/${id}`); a.textContent = '↓ 保存到本地';
      a.setAttribute('download', '');
      item.appendChild(a);
      es.close(); if (btn) btn.classList.remove('busy');
      toast('下载完成：' + (d.name || ''));
    }
  });
  es.onerror = () => { es.close(); if (btn) btn.classList.remove('busy'); };
}

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */
function syncSettingsView() {
  $('#publicSettings').hidden = isBackend();
  $('#localSettings').hidden = !isBackend();
}
$('#settingsBtn').onclick = () => {
  $('#countrySelect').value = config.country;
  syncSettingsView();
  $('#settingsDrawer').classList.add('open');
  $('#settingsBtn').classList.add('on');
  $('#dlDrawer').classList.remove('open');
  $('#lyricsPanel').classList.remove('open');
};
$('#settingsClose').onclick = () => {
  $('#settingsDrawer').classList.remove('open');
  $('#settingsBtn').classList.remove('on');
};
$('#countrySelect').onchange = () => {
  config.country = $('#countrySelect').value || 'TW';
  saveConfig();
  loadSources();
};

/* ------------------------------------------------------------------ */
/* misc                                                                */
/* ------------------------------------------------------------------ */
let toastTimer = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); $('#playBtn').click(); }
  if (e.code === 'ArrowRight' && e.altKey) step(1);
  if (e.code === 'ArrowLeft' && e.altKey) step(-1);
});

drawViz();
loadSources();
