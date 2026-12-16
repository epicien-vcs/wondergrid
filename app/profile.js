// Brand profile: header, series highlights, tabbed content grid, quick-look sheet.
import { loadJson, h, svg, avatar, thumb, postCover, copy, fmtDate, plural, at } from './common.js';

const BRAND = document.querySelector('meta[name="wg-brand"]').content;
const app = document.getElementById('app');
const RATIOS = { '3:4': '3 / 4', '1:1': '1 / 1', '4:5': '4 / 5' };
const TYPE_LABEL = { carousel: 'Carousel', single: 'Single', story: 'Story', reel: 'Reel', other: 'Post' };

let m; // manifest
let mounted = false;
let dialog;
const state = { tab: 'posts', series: null, ratio: '3:4', sort: 'new', post: null };

readHash();
window.addEventListener('hashchange', () => { readHash(); render(); });

try {
  m = await loadJson(`data/${BRAND}.manifest.json`);
  document.title = `${m.brand.name} · Wondergrid`;
  render();
} catch (e) {
  app.replaceChildren(h('p', { class: 'wrap empty' }, `Could not load this brand: ${e.message}`));
}

function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  state.tab = ['posts', 'reels', 'stories', 'templates'].includes(q.get('tab')) ? q.get('tab') : 'posts';
  state.series = q.get('series');
  state.ratio = RATIOS[q.get('ratio')] ? q.get('ratio') : '3:4';
  state.sort = ['new', 'old', 'series'].includes(q.get('sort')) ? q.get('sort') : 'new';
  state.post = q.get('post');
}

function setState(patch) {
  Object.assign(state, patch);
  const q = new URLSearchParams();
  if (state.tab !== 'posts') q.set('tab', state.tab);
  if (state.series) q.set('series', state.series);
  if (state.ratio !== '3:4') q.set('ratio', state.ratio);
  if (state.sort !== 'new') q.set('sort', state.sort);
  if (state.post) q.set('post', state.post);
  const next = q.toString();
  if (next !== location.hash.slice(1)) location.hash = next; // triggers render via hashchange
  else render();
}

// ---------------------------------------------------------------------------

function render() {
  if (!m) return;
  if (!mounted) {
    app.replaceChildren(header(), h('div', { id: 'hl', class: 'wrap' }), h('div', { class: 'wrap' }, h('nav', { id: 'tabs', class: 'tabs', role: 'tablist' }), h('div', { id: 'toolbar', class: 'toolbar' }), h('div', { id: 'grid', class: 'grid' })));
    mounted = true;
  }
  renderHighlights();
  renderTabs();
  renderToolbar();
  renderGrid();
  renderSheet();
}

function header() {
  const b = m.brand, c = m.counts;
  return h('section', { class: 'wrap' },
    h('div', { class: 'profile' },
      h('span', { class: 'ring' }, avatar(b)),
      h('div', {},
        h('h1', {}, b.handle, h('a', { class: 'pill', href: at(`data/${b.id}.manifest.json`) }, 'Manifest')),
        h('ul', { class: 'stats' },
          h('li', {}, h('b', {}, c.posts), ' posts'),
          h('li', {}, h('b', {}, c.reel), ' reels'),
          h('li', {}, h('b', {}, c.with_story), ' stories'),
          h('li', {}, h('b', {}, m.series.length), ' series')),
        h('div', { class: 'name' }, b.name),
        b.bio ? h('p', { class: 'bio' }, b.bio) : null,
        h('div', { class: 'meta' }, m.updated_at ? `Last delivery ${fmtDate(m.updated_at)}` : '', m.counts.templates ? ` · ${plural(m.counts.templates, 'template')}` : ''))));
}

function renderHighlights() {
  const wrap = h('div', { class: 'highlights', role: 'group', 'aria-label': 'Series' });
  for (const s of m.series) {
    const latest = m.posts.find((p) => p.series === s.id);
    const on = state.series === s.id;
    const cover = postCover(latest);
    wrap.append(h('button', {
      class: `hl${state.series && !on ? ' dim' : ''}`, 'aria-pressed': String(on), title: `${s.label} (${s.post_count})`,
      onclick: () => setState({ series: on ? null : s.id }),
    }, h('span', { class: 'disc' }, cover), h('span', {}, s.label), h('small', {}, s.post_count)));
  }
  document.getElementById('hl').replaceChildren(wrap);
}

function tabItems() {
  const inSeries = (p) => !state.series || p.series === state.series;
  return {
    posts: m.posts.filter(inSeries),
    reels: m.posts.filter((p) => p.type === 'reel' && inSeries(p)),
    stories: m.posts.filter((p) => p.has_story && inSeries(p)),
    templates: state.series ? [] : m.templates,
  };
}

function renderTabs() {
  const items = tabItems();
  const tabs = [['posts', 'grid', 'Posts'], ['reels', 'reel', 'Reels'], ['stories', 'story', 'Stories']];
  if (m.templates.length) tabs.push(['templates', 'template', 'Templates']);
  document.getElementById('tabs').replaceChildren(...tabs.map(([id, ic, label]) =>
    h('button', { class: 'tab', role: 'tab', 'aria-selected': String(state.tab === id), onclick: () => setState({ tab: id }) },
      svg(ic), h('span', { class: 'lbl' }, label, ' ', h('em', {}, items[id].length)))));
}

function renderToolbar() {
  const tb = document.getElementById('toolbar');
  const left = state.series
    ? h('span', { class: 'filter-note' }, 'Series: ', h('b', {}, m.series.find((s) => s.id === state.series)?.label || state.series), h('button', { onclick: () => setState({ series: null }) }, 'Clear'))
    : h('span', {}, state.tab === 'posts' ? 'Newest delivery first, like a profile grid' : '');
  const seg = (key, opts) => h('span', { class: 'seg' }, ...opts.map(([v, label]) =>
    h('button', { 'aria-pressed': String(state[key] === v), onclick: () => setState({ [key]: v }) }, label)));
  const right = h('span', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
    seg('sort', [['new', 'Newest'], ['old', 'Oldest'], ['series', 'Series']]),
    state.tab === 'posts' ? seg('ratio', Object.keys(RATIOS).map((r) => [r, r])) : null);
  tb.replaceChildren(left, right);
}

function sorted(list) {
  if (state.tab === 'templates') return list;
  const l = [...list];
  if (state.sort === 'old') l.reverse();
  if (state.sort === 'series') l.sort((a, b) => a.series.localeCompare(b.series) || a.seq - b.seq);
  return l;
}

function renderGrid() {
  const grid = document.getElementById('grid');
  const list = sorted(tabItems()[state.tab]);
  grid.style.setProperty('--tile', state.tab === 'posts' ? RATIOS[state.ratio] : state.tab === 'templates' ? '4 / 5' : '9 / 16');
  if (!list.length) return grid.replaceChildren(h('p', { class: 'empty' }, 'Nothing here yet.'));
  grid.replaceChildren(...list.map((item) => state.tab === 'templates' ? templateTile(item) : postTile(item)));
}

function postTile(p) {
  let cover;
  if (state.tab === 'stories') {
    const r = p.renditions.find((x) => x.kind === 'story') || p.renditions.find((x) => x.format === '9:16');
    cover = thumb({ file: r.file, width: r.pages[0]?.width || 1080, height: r.pages[0]?.height || 1920, title: p.id });
  } else cover = postCover(p);
  const feed = p.renditions.find((r) => r.kind === 'feed');
  const badge = p.type === 'reel' ? 'reel' : p.type === 'carousel' ? 'carousel' : p.type === 'story' ? 'story' : null;
  return h('a', { class: 'tile', href: `#${hashWith({ post: p.id })}`, 'aria-label': `${p.id}, ${TYPE_LABEL[p.type]}` },
    cover,
    badge && state.tab === 'posts' ? svg(badge, 'badge') : null,
    h('span', { class: 'over' }, p.id, h('small', {}, [TYPE_LABEL[p.type], feed ? plural(feed.page_count, 'page') : null, fmtDate(p.added_at)].filter(Boolean).join(' · '))));
}

function templateTile(t) {
  const p = t.pages[0] || {};
  return h('a', { class: 'tile', href: at(t.file), target: '_blank', rel: 'noopener' },
    thumb({ file: t.file, width: p.width || 1080, height: p.height || 1350, title: t.id }),
    h('span', { class: 'over' }, t.id, h('small', {}, `Template · ${plural(t.pages.length, 'page')}`)));
}

function hashWith(patch) {
  const q = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of Object.entries(patch)) v == null ? q.delete(k) : q.set(k, v);
  return q.toString();
}

// --- Quick-look sheet ---------------------------------------------------------

function renderSheet() {
  const p = state.post && m.posts.find((x) => x.id === state.post);
  if (!p) { if (dialog?.open) dialog.close(); return; }
  if (dialog?.dataset.post === p.id && dialog.open) return;
  dialog?.remove();
  dialog = h('dialog', { class: 'sheet', 'data-post': p.id, 'aria-label': p.id });
  dialog.addEventListener('close', () => { if (state.post) setState({ post: null }); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  const media = h('div', { class: 'media' });
  const side = h('div', { class: 'side' });
  let current = p.renditions.find((r) => r.kind === 'feed') || p.renditions[0];

  const show = (what) => {
    current = what;
    media.replaceChildren();
    if (what.video) {
      media.append(h('video', { src: at(what.file), poster: what.poster ? at(what.poster) : null, controls: true, playsinline: true, loop: true, autoplay: true, muted: true }));
      return;
    }
    const pg = what.pages[0] || { width: 1080, height: 1350 };
    let i = 0;
    const box = thumb({ file: what.file, width: pg.width || 1080, height: pg.height || 1350, fit: 'contain', eager: true, title: what.file });
    box.style.aspectRatio = `${pg.width || 1080} / ${pg.height || 1350}`;
    box.style.maxHeight = 'calc(100vh - 48px)';
    const dots = h('div', { class: 'pager' }, ...what.pages.map((_, k) => h('i', { class: k ? '' : 'on' })));
    const prev = h('button', { class: 'navbtn prev', 'aria-label': 'Previous page', hidden: true, onclick: () => go(i - 1) }, '‹');
    const next = h('button', { class: 'navbtn next', 'aria-label': 'Next page', hidden: what.pages.length < 2, onclick: () => go(i + 1) }, '›');
    const go = (k) => {
      i = Math.max(0, Math.min(what.pages.length - 1, k));
      box.go(i);
      prev.hidden = i === 0; next.hidden = i === what.pages.length - 1;
      [...dots.children].forEach((d, n) => d.classList.toggle('on', n === i));
    };
    dialog.onkeydown = (e) => { if (e.key === 'ArrowLeft') go(i - 1); if (e.key === 'ArrowRight') go(i + 1); };
    media.append(box, what.pages.length > 1 ? dots : null, prev, next);
  };

  const row = (label, sub, target, url) => h('div', { class: 'rend' },
    h('span', {}, h('span', { class: 'k' }, label), ' ', h('small', {}, sub)),
    h('span', { class: 'acts' },
      h('button', { class: 'btn', onclick: () => show(target) }, 'View'),
      url ? h('button', { class: 'btn', onclick: () => copy(url, 'Canva import URL copied') }, 'Copy URL') : null,
      h('a', { class: 'btn', href: at(target.file), target: '_blank', rel: 'noopener' }, 'Open')));

  const seriesLabel = m.series.find((s) => s.id === p.series)?.label || p.series;
  side.append(...[
    h('header', {}, avatar(m.brand, 32), h('span', {}, h('b', {}, m.brand.handle), h('small', {}, `${seriesLabel} · #${String(p.seq).padStart(3, '0')}`)),
      h('button', { class: 'close', 'aria-label': 'Close', onclick: () => dialog.close() }, '×')),
    h('div', {}, h('b', {}, p.id), h('div', { style: { color: 'var(--muted)', fontSize: '13px' } },
      [TYPE_LABEL[p.type], p.added_at ? `delivered ${fmtDate(p.added_at)}` : null, p.assets.length ? plural(p.assets.length, 'asset') : null].filter(Boolean).join(' · '))),
    h('h3', {}, 'Renditions'),
    ...p.renditions.map((r) => row(r.kind.replace('-', ' '), `${plural(r.page_count, 'page')} · ${r.format || '?'}`, r, r.url)),
    ...(p.videos.length ? [h('h3', {}, 'Video'), ...p.videos.map((v) => row(v.kind.replace('-', ' '), `${(v.bytes / 1048576).toFixed(1)} MB`, { ...v, video: true }, v.url))] : []),
    p.canva_import_urls.length > 1 ? h('button', { class: 'btn primary', onclick: () => copy(p.canva_import_urls.join('\n'), 'All Canva import URLs copied') }, `Copy all ${p.canva_import_urls.length} Canva import URLs`) : null,
  ].filter(Boolean));

  dialog.append(h('div', { class: 'inner' }, media, side));
  document.body.append(dialog);
  dialog.showModal();
  show(p.type === 'reel' && p.videos[0] ? { ...p.videos[0], video: true } : current);
}
