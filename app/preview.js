// Previewer: one post, every rendition, inside a phone frame or as a page sheet.
// State lives in the hash: #id=<post>&s=<surface>&page=<n>&view=phone|pages&safe=1&dark=1
import { loadJson, h, avatar, thumb, copy, fmtDate, fmtPlanned, plural, at } from './common.js';

const BRAND = document.querySelector('meta[name="wg-brand"]').content;
const app = document.getElementById('app');
const STORY_MS = 5000;
const CAPTION_MAX = 2200, HASHTAG_MAX = 30, CAPTION_FOLD = 125;

const I = {
  heart: 'M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z',
  comment: 'M20.5 11.6a8.4 8.4 0 0 1-12.4 7.4L3.5 20.5l1.5-4.4a8.4 8.4 0 1 1 15.5-4.5Z',
  send: 'M21.5 2.5 10.6 13.4M21.5 2.5l-6.8 19-4.1-8.1-8.1-4.1 19-6.8Z',
  save: 'M6 3.5h12v17l-6-4.2-6 4.2v-17Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  music: 'M9 18V5.5l10-2V16M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm10-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  sound: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  muted: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM16.5 9.5l5 5M21.5 9.5l-5 5',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
};
const ico = (name, label) => h('span', { class: 'ico', 'aria-hidden': label ? null : 'true', title: label || null,
  html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 3.2 : 1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${I[name]}"/></svg>` });

const LABEL = { feed: 'Feed', story: 'Story', whatsapp: 'Chat share', cover: 'Cover', end: 'End card', 'reel-cover': 'Reel cover', reel: 'Reel', 'reel-hook': 'Reel hook', 'reel-meal': 'Reel (long cut)' };
const SURFACE = { feed: 'feed', story: 'story', whatsapp: 'chat', cover: 'full', end: 'full', 'reel-cover': 'full' };

let m, post, surfaces, cur;
const st = { id: null, s: null, page: 0, view: 'phone', safe: false, dark: false };
let story = null; // { raf, start, elapsed, paused }
let live = {};    // handles into the current render: setPage hooks, strip, counters
let liveAlt = null; // side panel alt-text updater (survives stage re-renders)


// --- State ---------------------------------------------------------------------

function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  st.id = q.get('id') || m.posts[0]?.id;
  st.s = q.get('s');
  st.page = Math.max(0, (parseInt(q.get('page'), 10) || 1) - 1);
  st.view = q.get('view') === 'pages' ? 'pages' : 'phone';
  st.safe = q.get('safe') === '1';
  st.dark = q.get('dark') === '1';
}

function hashFor(patch = {}) {
  const s = { ...st, ...patch };
  const q = new URLSearchParams({ id: s.id });
  if (s.s) q.set('s', s.s);
  if (s.page) q.set('page', s.page + 1);
  if (s.view !== 'phone') q.set('view', s.view);
  if (s.safe) q.set('safe', '1');
  if (s.dark) q.set('dark', '1');
  return `#${q}`;
}

// Page, view and toggles update in place (replaceState); a new post or surface re-renders (hashchange).
function set(patch) {
  const rerender = ('id' in patch && patch.id !== st.id) || ('s' in patch && patch.s !== st.s);
  if (rerender) { location.hash = hashFor({ page: 0, ...patch }); return; }
  Object.assign(st, patch);
  history.replaceState(null, '', hashFor());
  applyState();
}

function applyState() {
  const wantView = st.view;
  if (live.view !== wantView || live.dark !== st.dark) return renderStage();
  document.querySelector('.stage')?.classList.toggle('show-safe', st.safe);
  for (const b of document.querySelectorAll('[data-toggle]')) b.setAttribute('aria-pressed', String(!!st[b.dataset.toggle]));
  live.setPage?.(st.page);
}

// --- Model -----------------------------------------------------------------------

function surfacesOf(p) {
  const out = p.renditions.map((r) => {
    const tall = r.kind === 'feed' && r.format === '9:16';
    return {
      key: r.kind, kind: 'deck', r, file: r.file, url: r.url, pages: r.pages, format: r.format,
      surface: tall ? 'story' : SURFACE[r.kind] || 'full',
      label: tall ? 'Story' : r.kind === 'feed' ? (r.page_count > 1 ? 'Carousel' : 'Feed post') : LABEL[r.kind] || r.kind,
      sub: `${plural(r.page_count, 'page')} · ${r.format || '?'}`,
    };
  });
  for (const v of p.videos) {
    out.push({ key: v.kind, kind: 'video', v, file: v.file, url: v.url, pages: [], format: '9:16', surface: 'reel',
      label: LABEL[v.kind] || v.kind, sub: `Video · ${(v.bytes / 1048576).toFixed(1)} MB` });
  }
  return out;
}

const dims = (s, i = 0) => ({ w: s.pages[i]?.width || 1080, h: s.pages[i]?.height || (s.kind === 'video' ? 1920 : 1350) });
const pageCount = (s) => (s.kind === 'video' ? 1 : Math.max(1, s.pages.length));
const seriesLabel = (id) => m.series.find((x) => x.id === id)?.label || id;

// Captions: post.json (generator) is the source; an edit made here is kept in localStorage per field
// and wins until reset. A rendition uses captions[<kind>] when post.json has one, else caption.
const STATUS_LABEL = { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', published: 'Published' };
const captionField = (kind = cur.key) => (post.meta?.captions?.[kind] != null ? `captions.${kind}` : 'caption');
const editKey = (field) => `wg:caption:${BRAND}:${post.id}:${field}`;
function generatorCaption(field = captionField()) {
  return field === 'caption' ? post.meta?.caption ?? '' : post.meta?.captions?.[field.slice('captions.'.length)] ?? '';
}
function localCaption(field = captionField()) {
  const v = localStorage.getItem(editKey(field));
  if (v != null) return v;
  return field === 'caption' ? localStorage.getItem(`wg:caption:${BRAND}:${post.id}`) : null; // before post.json existed
}
function caption(field = captionField()) { return localCaption(field) ?? generatorCaption(field); }
function setLocalCaption(field, v) {
  localStorage.removeItem(`wg:caption:${BRAND}:${post.id}`);
  v === generatorCaption(field) ? localStorage.removeItem(editKey(field)) : localStorage.setItem(editKey(field), v);
}
// post.json with every caption edited here merged in, for handing back to the generator.
function exportMeta() {
  const out = structuredClone(post.meta || {});
  const fields = ['caption', ...surfaces.map((x) => `captions.${x.key}`)];
  for (const f of fields) {
    const v = localCaption(f);
    if (v == null) continue;
    if (f === 'caption') out.caption = v;
    else (out.captions ||= {})[f.slice(9)] = v;
  }
  return JSON.stringify(out, null, 2) + '\n';
}

// --- Safe-zone guides (fractions of the page box) ----------------------------------
// Story/reel values follow common platform guidance for UI overlap; grid crop is the 3:4 profile tile.

function gridCrop(w, hgt) {
  const a = w / hgt, tile = 3 / 4;
  if (Math.abs(a - tile) < 0.01) return [];
  if (a > tile) { const x = (1 - tile / a) / 2; return [{ l: 0, t: 0, w: x, h: 1, label: 'Grid crop' }, { r: 0, t: 0, w: x, h: 1 }]; }
  const y = (1 - a / tile) / 2; return [{ l: 0, t: 0, w: 1, h: y, label: 'Grid crop 3:4' }, { l: 0, b: 0, w: 1, h: y }];
}
function zones(s) {
  const { w, h: hh } = dims(s);
  if (s.surface === 'story') return [{ l: 0, t: 0, w: 1, h: 0.14, label: 'Top UI · 14%' }, { l: 0, b: 0, w: 1, h: 0.2, label: 'Reply bar · 20%' }];
  if (s.surface === 'reel') return [{ l: 0, t: 0, w: 1, h: 0.14, label: 'Top UI · 14%' }, { l: 0, b: 0, w: 1, h: 0.35, label: 'Caption & audio · 35%' }, { r: 0, t: 0.4, w: 0.14, h: 0.45, label: 'Actions' }];
  if (s.surface === 'feed' || s.surface === 'full') return gridCrop(w, hh);
  return [];
}
function safeLayer(s) {
  const pct = (v) => `${(v * 100).toFixed(3)}%`;
  return h('div', { class: 'safe', 'aria-hidden': 'true' }, ...zones(s).map((z) => h('div', {
    style: { left: z.l != null ? pct(z.l) : null, right: z.r != null ? pct(z.r) : null, top: z.t != null ? pct(z.t) : null, bottom: z.b != null ? pct(z.b) : null, width: pct(z.w), height: pct(z.h) },
  }, z.label ? h('span', {}, z.label) : null)));
}

// A deck page, scaled to its box, with the safe-zone layer on top. `still` uses the pre-rendered
// thumbnail when there is one (strip, page sheet); the phone keeps the live deck.
function pageBox(s, i, { eager = true, fit = 'cover', safe = true, still = false } = {}) {
  const { w, h: hh } = dims(s, i);
  const image = still ? s.r?.thumbs?.[i] : null;
  const box = thumb({ file: s.file, page: i, width: w, height: hh, fit, eager, image, title: `${s.file} page ${i + 1}` });
  box.style.aspectRatio = `${w} / ${hh}`;
  if (safe) box.append(safeLayer(s));
  return box;
}

// --- Render --------------------------------------------------------------------------

function render() {
  post = m.posts.find((p) => p.id === st.id);
  stopStory();
  if (!post) {
    app.replaceChildren(h('div', { class: 'wrap empty' }, `No post "${st.id}" in ${m.brand.name}. `, h('a', { href: '../', style: { color: 'var(--accent)' } }, 'Back to the grid')));
    return;
  }
  surfaces = surfacesOf(post);
  cur = surfaces.find((s) => s.key === st.s) || surfaces.find((s) => post.type === 'reel' && s.kind === 'video') || surfaces[0];
  st.s = cur.key;
  if (cur.kind === 'video') st.view = 'phone';
  st.page = Math.min(st.page, pageCount(cur) - 1);
  history.replaceState(null, '', hashFor());
  document.title = `${post.id} · ${m.brand.name} · Wondergrid`;
  document.querySelector('.crumb').href = `../${sessionStorage.getItem(`wg:profile:${BRAND}`) || ''}`;

  app.replaceChildren(h('div', { class: 'pv' }, h('section', { class: 'stage' }), h('aside', { class: 'side' })));
  renderSide();
  renderStage();
}

function renderStage() {
  stopStory();
  live = { view: st.view, dark: st.dark };
  const stage = document.querySelector('.stage');
  stage.classList.toggle('show-safe', st.safe);
  const tg = (key, label, title) => h('button', { class: 'toggle', 'data-toggle': key, 'aria-pressed': String(!!st[key]), title, onclick: () => set({ [key]: !st[key] }) }, label);
  const bar = h('div', { class: 'stage-bar' },
    h('span', { class: 'seg' },
      h('button', { 'aria-pressed': String(st.view === 'phone'), onclick: () => set({ view: 'phone' }) }, 'Phone'),
      h('button', { 'aria-pressed': String(st.view === 'pages'), onclick: () => set({ view: 'pages' }), disabled: cur.kind === 'video' }, 'All pages')),
    h('span', { class: 'sep' }),
    tg('safe', 'Safe zones', 'Show UI overlap and grid-crop guides (S)'),
    st.view === 'phone' ? tg('dark', 'Dark UI', 'Dark app chrome (D)') : null,
    cur.surface === 'story' && st.view === 'phone' ? h('button', { class: 'toggle', id: 'playbtn', onclick: toggleStory }, 'Pause') : null);
  const body = st.view === 'pages' && cur.kind === 'deck' ? pagesView() : phone();
  const hint = h('p', { class: 'hint', html: '<kbd>←</kbd> <kbd>→</kbd> page · <kbd>J</kbd> <kbd>K</kbd> older / newer post · <kbd>S</kbd> safe zones · <kbd>V</kbd> view · <kbd>D</kbd> dark · <kbd>Space</kbd> pause story' });
  stage.replaceChildren(bar, body, hint);
  if (cur.surface === 'story' && st.view === 'phone') startStory();
}

function phone() {
  const screen = h('div', { class: `screen${st.dark || ['story', 'reel', 'full'].includes(cur.surface) ? ' dark' : ''}` },
    h('div', { class: 'statusbar' }, h('span', {}, '9:41'), h('span', { class: 'notch' }), h('span', { class: 'sig' }, h('i'))));
  const build = { feed: feedScreen, story: storyScreen, reel: reelScreen, full: fullScreen, chat: chatScreen }[cur.surface] || fullScreen;
  build(screen);
  return h('div', { class: 'phone', role: 'img', 'aria-label': `${cur.label} preview of ${post.id}` }, screen);
}

// Feed: post header, swipeable carousel, actions, caption.
function feedScreen(screen) {
  const n = pageCount(cur);
  const track = h('div', { class: 'track' }, ...cur.pages.map((_, i) => h('div', { class: 'slide' }, pageBox(cur, i, { eager: i < 3 || Math.abs(i - st.page) < 2 }))));
  const counter = h('span', { class: 'counter' });
  const prev = h('button', { class: 'arrow prev', 'aria-label': 'Previous page', onclick: () => set({ page: st.page - 1 }) }, '‹');
  const next = h('button', { class: 'arrow next', 'aria-label': 'Next page', onclick: () => set({ page: st.page + 1 }) }, '›');
  const dots = h('span', { class: 'dots' });
  let syncing = false, t;
  track.addEventListener('scroll', () => {
    if (syncing) return;
    clearTimeout(t);
    t = setTimeout(() => { const i = Math.round(track.scrollLeft / track.clientWidth); if (i !== st.page) set({ page: i }); }, 90);
  });
  live.setPage = (i) => {
    i = clamp(i, n);
    if (i !== st.page) { st.page = i; history.replaceState(null, '', hashFor()); }
    counter.textContent = `${i + 1}/${n}`; counter.hidden = n < 2;
    prev.hidden = i === 0; next.hidden = i >= n - 1;
    // At most 5 dots, sliding with the current page; edge dots shrink when more pages follow.
    if (n > 1) {
      const shown = Math.min(5, n), start = Math.max(0, Math.min(n - shown, i - 2));
      dots.replaceChildren(...Array.from({ length: shown }, (_, k) => {
        const idx = start + k, edge = (k === 0 && start > 0) || (k === shown - 1 && start + shown < n);
        return h('i', { class: idx === i ? 'on' : '', style: edge ? { transform: 'scale(.65)' } : null });
      }));
    }
    const left = i * track.clientWidth;
    if (Math.abs(track.scrollLeft - left) > 2) { syncing = true; track.scrollTo({ left, behavior: 'smooth' }); setTimeout(() => (syncing = false), 450); }
    syncStrip(i);
  };
  screen.append(
    h('div', { class: 'appbar' }, h('span', {}, m.brand.handle), h('span', { style: { display: 'flex', gap: '14px' } }, ico('plus'), ico('heart'))),
    h('div', { class: 'scroll' },
      h('div', { class: 'post-head' }, avatar(m.brand, 30), h('span', {}, h('b', {}, m.brand.handle), h('small', {}, seriesLabel(post.series))), ico('more')),
      h('div', { class: 'media' }, track, counter, prev, next),
      h('div', { class: 'actions' }, ico('heart', 'Like'), ico('comment', 'Comment'), ico('send', 'Share'), dots, ico('save', 'Save')),
      captionBlock(true),
      h('div', { class: 'when' }, post.added_at ? `Delivered ${fmtDate(post.added_at)}` : 'Not yet delivered'),
      h('div', { class: 'ghost' })),
    h('div', { class: 'bottom-nav' }, h('i', { class: 'on' }), h('i'), h('i'), h('i'), h('i')));
  requestAnimationFrame(() => { track.scrollLeft = st.page * track.clientWidth; live.setPage(st.page); });
}

function captionBlock(fold) {
  const text = caption();
  const el = h('div', { class: 'caption' });
  const fill = (open) => {
    el.replaceChildren(h('b', {}, m.brand.handle), ' ');
    if (!text) { el.append(h('span', { style: { opacity: 0.45 } }, 'No caption yet. Write one in the panel.')); return; }
    const cut = fold && !open && (text.length > CAPTION_FOLD || text.split('\n').length > 2);
    const shown = cut ? text.slice(0, CAPTION_FOLD).split('\n').slice(0, 2).join('\n').trimEnd() : text;
    el.append(...richText(shown));
    if (cut) el.append(h('span', { class: 'more', onclick: () => fill(true) }, '… more'));
  };
  fill(false);
  return el;
}

function richText(text) {
  return text.split(/([#@][\p{L}\p{N}_.]+)/u).map((part, i) => (i % 2 ? h('span', { class: 'tag' }, part) : part));
}

// Story: 9:16 page with progress bars, tap zones and auto-advance.
function storyScreen(screen) {
  const n = pageCount(cur);
  const { w, h: hh } = dims(cur);
  const box = pageBox(cur, st.page, { fit: 'cover' });
  const bars = h('div', { class: 'bars' }, ...Array.from({ length: n }, () => h('i', {}, h('b'))));
  const full = h('div', { class: 'full' }, box,
    h('div', { class: 'top' }, bars, h('div', { class: 'who' }, avatar(m.brand, 26), h('span', {}, m.brand.handle, ' ', h('small', {}, 'Preview')), ico('more'), ico('close'))),
    h('button', { class: 'tapzone l', 'aria-label': 'Previous page', onclick: () => set({ page: st.page - 1 }) }),
    h('button', { class: 'tapzone r', 'aria-label': 'Next page', onclick: () => (st.page >= n - 1 ? restartStory() : set({ page: st.page + 1 })) }),
    post.meta?.link ? h('a', { class: 'sticker', href: post.meta.link, target: '_blank', rel: 'noopener', title: post.meta.link }, '↗ ', new URL(post.meta.link).hostname.replace(/^www\./, '')) : null);
  full.style.aspectRatio = `${w} / ${hh}`;
  live.bars = bars;
  live.setPage = (i) => {
    i = clamp(i, n);
    if (i !== st.page) { st.page = i; history.replaceState(null, '', hashFor()); }
    box.go(i);
    [...bars.children].forEach((b, k) => { b.classList.toggle('done', k < i); b.firstChild.style.width = k < i ? '100%' : '0'; });
    if (story) { story.elapsed = 0; story.start = performance.now(); }
    syncStrip(i);
  };
  screen.append(full, h('div', { class: 'below' }, h('span', { class: 'reply' }, 'Send message'), ico('heart'), ico('send')));
  live.setPage(st.page);
}

function startStory() {
  story = { start: performance.now(), elapsed: 0, paused: false };
  const tick = (now) => {
    if (!story) return;
    if (!story.paused) {
      const p = Math.min(1, (story.elapsed + now - story.start) / STORY_MS);
      const bar = live.bars?.children[st.page]?.firstChild;
      if (bar) bar.style.width = `${p * 100}%`;
      if (p >= 1) {
        if (st.page < pageCount(cur) - 1) set({ page: st.page + 1 });
        else { story.paused = true; story.elapsed = STORY_MS; updatePlay(); }
      }
    }
    story.raf = requestAnimationFrame(tick);
  };
  story.raf = requestAnimationFrame(tick);
  updatePlay();
}
function stopStory() { if (story) cancelAnimationFrame(story.raf); story = null; }
function toggleStory() {
  if (!story) return;
  if (story.paused && story.elapsed >= STORY_MS && st.page >= pageCount(cur) - 1) return restartStory();
  if (story.paused) { story.paused = false; story.start = performance.now(); }
  else { story.paused = true; story.elapsed += performance.now() - story.start; }
  updatePlay();
}
function restartStory() { if (story) { story.paused = false; } set({ page: 0 }); if (story) { story.elapsed = 0; story.start = performance.now(); } updatePlay(); }
function updatePlay() { const b = document.getElementById('playbtn'); if (b) b.textContent = !story?.paused ? 'Pause' : story.elapsed >= STORY_MS ? 'Replay' : 'Play'; }

// Reel: video with action column, caption and audio line.
function reelScreen(screen) {
  const v = cur.v;
  const video = h('video', { src: at(v.file), poster: v.poster ? at(v.poster) : null, autoplay: true, muted: true, loop: true, playsinline: true, preload: 'metadata' });
  video.muted = true;
  const badge = h('span', { class: 'mute', html: ico('muted').innerHTML });
  video.addEventListener('click', () => {
    video.muted = !video.muted;
    badge.innerHTML = ico(video.muted ? 'muted' : 'sound').innerHTML;
    badge.classList.add('show'); setTimeout(() => badge.classList.remove('show'), 700);
  });
  const text = caption();
  const full = h('div', { class: 'full reel' }, video, badge,
    h('div', { class: 'reel-side' }, ico('heart'), ico('comment'), ico('send'), ico('more')),
    h('div', { class: 'reel-meta' },
      h('div', { class: 'who' }, avatar(m.brand, 26), h('span', {}, m.brand.handle)),
      h('div', { class: 'cap' }, ...(text ? richText(text) : [h('span', { style: { opacity: 0.6 } }, 'No caption yet')])),
      h('div', { class: 'audio' }, ico('music'), ` ${m.brand.handle} · ${post.meta?.audio || 'Original audio'}`)),
    safeLayer(cur));
  live.setPage = () => {};
  screen.append(full, h('div', { class: 'bottom-nav' }, h('i'), h('i'), h('i', { class: 'on' }), h('i'), h('i')));
}

// Cover, end card, reel cover: the page alone, with the grid crop as its guide.
function fullScreen(screen) {
  const n = pageCount(cur);
  const { w, h: hh } = dims(cur);
  const box = pageBox(cur, st.page, { fit: 'cover' });
  const full = h('div', { class: 'full' }, box,
    n > 1 ? h('button', { class: 'tapzone l', 'aria-label': 'Previous page', onclick: () => set({ page: st.page - 1 }) }) : null,
    n > 1 ? h('button', { class: 'tapzone r', 'aria-label': 'Next page', onclick: () => set({ page: st.page + 1 }) }) : null);
  full.style.aspectRatio = `${w} / ${hh}`;
  live.setPage = (i) => { i = clamp(i, n); if (i !== st.page) { st.page = i; history.replaceState(null, '', hashFor()); } box.go(i); syncStrip(i); };
  screen.append(full, h('div', { class: 'below', style: { fontSize: '12px', opacity: 0.8 } },
    `${cur.label} · ${cur.format}${n > 1 ? ` · page ${st.page + 1}/${n}` : ''}. Safe zones show the 3:4 profile-grid crop.`));
  live.setPage(st.page);
}

// Chat share: the page as an image message.
function chatScreen(screen) {
  const n = pageCount(cur);
  const box = pageBox(cur, st.page, { fit: 'cover' });
  const text = caption();
  live.setPage = (i) => { i = clamp(i, n); if (i !== st.page) { st.page = i; history.replaceState(null, '', hashFor()); } box.go(i); syncStrip(i); };
  screen.append(
    h('div', { class: 'chat-head' }, avatar(m.brand, 30), h('span', {}, h('b', {}, m.brand.name), h('small', {}, 'shared in a chat'))),
    h('div', { class: 'chat' },
      h('div', { class: 'bubble in' }, 'Lihat ini'),
      h('div', { class: 'bubble' }, box, text ? h('p', {}, ...richText(text.slice(0, 280))) : null, h('time', {}, '9:41 ✓✓'))),
    h('div', { class: 'composer' }, h('span', {}, 'Message')));
  live.setPage(st.page);
}

// All pages of the current rendition at once.
function pagesView() {
  const figs = cur.pages.map((p, i) => h('figure', { onclick: () => set({ view: 'phone', page: i }) },
    h('div', { class: 'pg' }, pageBox(cur, i, { eager: false, still: true })),
    h('figcaption', {}, h('span', {}, `Page ${i + 1}`), h('span', {}, p.label ? `label ${p.label}` : ''))));
  live.setPage = (i) => { figs.forEach((f, k) => f.classList.toggle('on', k === i)); syncStrip(i); };
  live.setPage(st.page);
  return h('div', { class: 'sheetview' }, ...figs);
}

// --- Side panel --------------------------------------------------------------------

function renderSide() {
  const side = document.querySelector('.side');
  const idx = m.posts.indexOf(post);
  const newer = m.posts[idx - 1], older = m.posts[idx + 1];
  const nav = (p, label) => (p ? h('a', { href: hashFor({ id: p.id, s: null, page: 0 }), title: p.id }, label) : h('span', {}, label));

  const surfaceRows = surfaces.map((s) => h('div', { class: 'surf', role: 'button', tabindex: '0', 'aria-current': String(s === cur),
    onclick: (e) => { if (!e.target.closest('.acts')) set({ s: s.key }); },
    onkeydown: (e) => { if (e.key === 'Enter') set({ s: s.key }); } },
    h('span', {}, h('span', { class: 'k' }, s.label), h('small', {}, s.sub)),
    h('span', { class: 'acts' },
      h('button', { class: 'btn', title: s.kind === 'deck' ? 'Copy the Canva import URL' : 'Copy the file URL', onclick: () => copy(s.url, s.kind === 'deck' ? 'Canva import URL copied' : 'URL copied') }, 'Copy URL'),
      h('a', { class: 'btn', href: at(s.file), target: '_blank', rel: 'noopener' }, 'Open'))));

  const strip = cur.kind === 'deck' && cur.pages.length > 1
    ? h('div', { class: 'strip' }, ...cur.pages.map((_, i) => h('button', { 'aria-label': `Page ${i + 1}`, onclick: () => set({ page: i }) }, pageBox(cur, i, { eager: false, safe: false, still: true }), h('em', {}, i + 1))))
    : null;
  live.strip = strip;

  const field = captionField();
  const ta = h('textarea', { placeholder: 'Write the caption to see how it reads in the feed, reel and chat…', spellcheck: 'true' });
  ta.value = caption(field);
  const source = h('div', { class: 'cap-source' });
  const reset = h('button', { class: 'btn', onclick: () => { setLocalCaption(field, generatorCaption(field)); ta.value = generatorCaption(field); updateCounts(); updateSource(); refreshPhone(); } }, 'Reset to post.json');
  const updateSource = () => {
    const gen = generatorCaption(field), edited = localCaption(field) != null && localCaption(field) !== gen;
    source.textContent = !post.meta_file ? 'No post.json for this post. Edits stay in this browser.'
      : edited ? `Edited here; differs from post.json (${field}). Edits stay in this browser.`
        : gen ? `From post.json (${field}).` : `post.json has no ${field}.`;
    reset.hidden = !(edited && post.meta_file);
  };
  const refreshPhone = () => { if (st.view === 'phone' && cur.surface !== 'story' && cur.surface !== 'full') renderStage(); };
  const counts = h('div', { class: 'counts' });
  const updateCounts = () => {
    const v = ta.value, tags = (v.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    counts.replaceChildren(
      h('span', { class: v.length > CAPTION_MAX ? 'over' : '' }, `${v.length} / ${CAPTION_MAX}`),
      h('span', { class: tags > HASHTAG_MAX ? 'over' : '' }, `${tags} / ${HASHTAG_MAX} hashtags`),
      h('span', {}, v.length > CAPTION_FOLD ? `folds at ${CAPTION_FOLD}` : 'no fold'));
  };
  let t;
  ta.addEventListener('input', () => {
    updateCounts();
    clearTimeout(t);
    t = setTimeout(() => {
      setLocalCaption(field, ta.value);
      updateSource();
      refreshPhone();
    }, 350);
  });
  updateCounts();
  updateSource();

  const meta = post.meta || {};
  const alt = h('div', { class: 'alt' });
  liveAlt = (i) => {
    const text = cur.key === 'feed' ? meta.alt?.[i] : null;
    alt.replaceChildren(...(meta.alt ? [h('h3', {}, `Alt text · page ${i + 1}`), h('p', {}, text || (cur.key === 'feed' ? 'None for this page.' : 'Alt text in post.json is for the feed deck.'))] : []));
  };
  liveAlt(st.page);

  const deckUrls = post.canva_import_urls;
  side.replaceChildren(...[
    h('div', {},
      h('h2', {}, meta.title || post.id),
      h('div', { class: 'meta' }, [meta.title ? post.id : null, post.type[0].toUpperCase() + post.type.slice(1), seriesLabel(post.series), post.added_at ? `delivered ${fmtDate(post.added_at)}` : null].filter(Boolean).join(' · ')),
      meta.status || meta.scheduled_at ? h('div', { class: 'status-row' },
        meta.status ? h('span', { class: `status s-${meta.status}` }, STATUS_LABEL[meta.status]) : null,
        meta.scheduled_at ? h('span', { class: 'planned', title: meta.scheduled_at }, `Planned ${fmtPlanned(meta.scheduled_at, true)}`) : null) : null,
      meta.notes ? h('p', { class: 'notes' }, meta.notes) : null,
      meta.link ? h('p', { class: 'meta' }, 'Story link: ', h('a', { href: meta.link, target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, meta.link)) : null),
    h('div', { class: 'postnav' }, nav(newer, '← Newer'), h('a', { href: `../${sessionStorage.getItem(`wg:profile:${BRAND}`) || ''}` }, 'Grid'), nav(older, 'Older →')),
    h('div', {}, h('h3', {}, 'Renditions'), h('div', { class: 'surfaces' }, ...surfaceRows)),
    deckUrls.length > 1 ? h('button', { class: 'btn primary', onclick: () => copy(deckUrls.join('\n'), `${deckUrls.length} Canva import URLs copied`) }, `Copy all ${deckUrls.length} Canva import URLs`) : null,
    strip ? h('div', {}, h('h3', {}, `Pages · ${cur.label}`), strip) : null,
    h('div', { class: 'cap-edit' }, h('h3', {}, 'Caption'), ta, counts, source,
      h('div', { class: 'cap-acts' }, reset,
        h('button', { class: 'btn', onclick: () => copy(ta.value, 'Caption copied') }, 'Copy caption'),
        h('button', { class: 'btn', title: 'post.json with the captions edited here, to give back to the generator', onclick: () => copy(exportMeta(), 'post.json copied') }, 'Copy post.json'))),
    alt,
    h('div', {}, h('h3', {}, 'Details'), h('dl', { class: 'kv' },
      h('dt', {}, 'File'), h('dd', {}, cur.file),
      post.meta_file ? [h('dt', {}, 'Metadata'), h('dd', {}, h('a', { href: at(post.meta_file), target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, post.meta_file))] : null,
      cur.kind === 'deck' ? [h('dt', {}, 'Page size'), h('dd', {}, `${dims(cur).w} × ${dims(cur).h}`)] : null,
      cur.v?.poster ? [h('dt', {}, 'Poster'), h('dd', {}, h('a', { href: at(cur.v.poster), target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, cur.v.poster))] : null,
      h('dt', {}, 'Assets'), h('dd', {}, post.assets.length ? plural(post.assets.length, 'file') : 'none'),
      cur.r?.external_media_refs ? [h('dt', {}, 'Warning'), h('dd', {}, `Loads ${plural(cur.r.external_media_refs, 'media file')} from absolute URLs`)] : null)),
  ].filter(Boolean));
}

function syncStrip(i) {
  if (!live.strip && document.querySelector('.strip')) live.strip = document.querySelector('.strip');
  live.strip?.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
  liveAlt?.(i);
}

// --- Keys ----------------------------------------------------------------------------

function onKey(e) {
  if (!post || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('textarea, input')) return;
  const idx = m.posts.indexOf(post);
  const k = e.key.toLowerCase();
  if (k === 'arrowright') set({ page: clamp(st.page + 1, pageCount(cur)) });
  else if (k === 'arrowleft') set({ page: clamp(st.page - 1, pageCount(cur)) });
  else if (k === 'j' && m.posts[idx + 1]) set({ id: m.posts[idx + 1].id, s: null });
  else if (k === 'k' && m.posts[idx - 1]) set({ id: m.posts[idx - 1].id, s: null });
  else if (k === 's') set({ safe: !st.safe });
  else if (k === 'd') set({ dark: !st.dark });
  else if (k === 'v' && cur.kind === 'deck') set({ view: st.view === 'phone' ? 'pages' : 'phone' });
  else if (k === ' ' && story) toggleStory();
  else if (k === 'escape') location.href = document.querySelector('.crumb').href;
  else return;
  e.preventDefault();
}

function clamp(i, n) { return Math.max(0, Math.min(n - 1, i)); }

// --- Boot (last, so every const above is initialised) ---------------------------------

try {
  m = await loadJson(`data/${BRAND}.manifest.json`);
  readHash();
  render();
} catch (e) {
  app.replaceChildren(h('p', { class: 'wrap empty' }, `Could not load this brand: ${e.message}`));
}
window.addEventListener('hashchange', () => { const before = st.id + st.s; readHash(); before === st.id + st.s ? applyState() : render(); });
document.addEventListener('keydown', onKey);
