// Brand profile: header, series highlights, tabbed content grid. Tiles open the Previewer (p/).
import { loadJson, h, svg, avatar, thumb, postCover, fmtDate, fmtPlanned, plural, at } from './common.js';

const BRAND = document.querySelector('meta[name="wg-brand"]').content;
const app = document.getElementById('app');
const RATIOS = { '3:4': '3 / 4', '1:1': '1 / 1', '4:5': '4 / 5' };
const TYPE_LABEL = { carousel: 'Carousel', single: 'Single', story: 'Story', reel: 'Reel', other: 'Post' };
// post.json status (scripts/lib/meta.mjs); "none" = no post.json or no status.
const STATUSES = ['draft', 'review', 'approved', 'scheduled', 'published', 'none'];
const STATUS_LABEL = { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', published: 'Published', none: 'No status' };
const statusOf = (p) => p.meta?.status || 'none';

let m; // manifest
let mounted = false;
const state = { tab: 'posts', series: null, status: null, ratio: '3:4', sort: 'new' };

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
  state.sort = ['new', 'old', 'series', 'planned'].includes(q.get('sort')) ? q.get('sort') : 'new';
  state.status = STATUSES.includes(q.get('status')) ? q.get('status') : null;
  // Old quick-look links (#post=<id>) now open the Previewer.
  if (q.get('post')) location.replace(`p/#id=${encodeURIComponent(q.get('post'))}`);
}

function setState(patch) {
  Object.assign(state, patch);
  const q = new URLSearchParams();
  if (state.tab !== 'posts') q.set('tab', state.tab);
  if (state.series) q.set('series', state.series);
  if (state.status) q.set('status', state.status);
  if (state.ratio !== '3:4') q.set('ratio', state.ratio);
  if (state.sort !== 'new') q.set('sort', state.sort);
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
  sessionStorage.setItem(`wg:profile:${BRAND}`, location.hash);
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
        h('div', { class: 'meta' }, m.updated_at ? `Last delivery ${fmtDate(m.updated_at)}` : '', m.counts.templates ? ` · ${plural(m.counts.templates, 'template')}` : ''),
        statusSummary())));
}

function statusSummary() {
  const c = m.counts.status || {};
  const parts = STATUSES.filter((st) => st !== 'none' && c[st]).map((st) => h('span', { class: `status s-${st}` }, `${c[st]} ${STATUS_LABEL[st].toLowerCase()}`));
  return parts.length ? h('div', { class: 'status-row' }, ...parts) : null;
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
  const inSeries = (p) => (!state.series || p.series === state.series) && (!state.status || statusOf(p) === state.status);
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
  const SORT_NOTE = { new: 'Newest delivery first, like a profile grid', old: 'Oldest delivery first', series: 'By series and number', planned: 'By planned date, latest first; unscheduled posts last' };
  const left = state.series
    ? h('span', { class: 'filter-note' }, 'Series: ', h('b', {}, m.series.find((s) => s.id === state.series)?.label || state.series), h('button', { onclick: () => setState({ series: null }) }, 'Clear'))
    : h('span', {}, state.tab === 'templates' ? '' : SORT_NOTE[state.sort]);
  const seg = (key, opts) => h('span', { class: 'seg' }, ...opts.map(([v, label]) =>
    h('button', { 'aria-pressed': String(state[key] === v), onclick: () => setState({ [key]: v }) }, label)));
  const right = h('span', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
    m.counts.with_meta ? statusSelect() : null,
    seg('sort', [['new', 'Newest'], ['old', 'Oldest'], ['series', 'Series'], ...(m.posts.some((p) => p.meta?.scheduled_at) ? [['planned', 'Planned']] : [])]),
    state.tab === 'posts' ? seg('ratio', Object.keys(RATIOS).map((r) => [r, r])) : null);
  tb.replaceChildren(left, right);
}

function statusSelect() {
  const c = m.counts.status || {};
  const sel = h('select', { class: 'select', 'aria-label': 'Filter by status', onchange: (e) => setState({ status: e.target.value || null }) },
    h('option', { value: '' }, 'All statuses'),
    ...STATUSES.filter((st) => c[st]).map((st) => h('option', { value: st, selected: state.status === st }, `${STATUS_LABEL[st]} (${c[st]})`)));
  return sel;
}

function sorted(list) {
  if (state.tab === 'templates') return list;
  const l = [...list];
  if (state.sort === 'old') l.reverse();
  if (state.sort === 'series') l.sort((a, b) => a.series.localeCompare(b.series) || a.seq - b.seq);
  if (state.sort === 'planned') l.sort((a, b) => (b.meta?.scheduled_at ? Date.parse(b.meta.scheduled_at) : -Infinity) - (a.meta?.scheduled_at ? Date.parse(a.meta.scheduled_at) : -Infinity));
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
    cover = thumb({ file: r.file, image: r.thumbs?.[0], width: r.pages[0]?.width || 1080, height: r.pages[0]?.height || 1920, title: p.id });
  } else cover = postCover(p);
  const feed = p.renditions.find((r) => r.kind === 'feed');
  const badge = p.type === 'reel' ? 'reel' : p.type === 'carousel' ? 'carousel' : p.type === 'story' ? 'story' : null;
  const st = statusOf(p), when = p.meta?.scheduled_at;
  return h('a', { class: 'tile', href: `p/#${previewHash(p)}`, 'aria-label': `${p.meta?.title || p.id}, ${TYPE_LABEL[p.type]}${st !== 'none' ? `, ${STATUS_LABEL[st]}` : ''}` },
    cover,
    badge && state.tab === 'posts' ? svg(badge, 'badge') : null,
    st !== 'none' || when ? h('span', { class: 'tile-meta' },
      st !== 'none' ? h('span', { class: `status s-${st}` }, STATUS_LABEL[st]) : null,
      when ? h('span', { class: 'when-pill' }, fmtPlanned(when)) : null) : null,
    h('span', { class: 'over' }, p.meta?.title || p.id, h('small', {}, [p.meta?.title ? p.id : null, TYPE_LABEL[p.type], feed ? plural(feed.page_count, 'page') : null, `delivered ${fmtDate(p.added_at)}`].filter(Boolean).join(' · '))));
}

function templateTile(t) {
  const p = t.pages[0] || {};
  return h('a', { class: 'tile', href: at(t.file), target: '_blank', rel: 'noopener' },
    thumb({ file: t.file, image: t.thumbs?.[0], width: p.width || 1080, height: p.height || 1350, title: t.id }),
    h('span', { class: 'over' }, t.id, h('small', {}, `Template · ${plural(t.pages.length, 'page')}`)));
}

// Open the Previewer on the surface matching the tab the tile was clicked in.
function previewHash(p) {
  const q = new URLSearchParams({ id: p.id });
  if (state.tab === 'stories') q.set('s', p.renditions.find((r) => r.kind === 'story') ? 'story' : 'feed');
  if (state.tab === 'reels' && p.videos[0]) q.set('s', p.videos[0].kind);
  return q.toString();
}
