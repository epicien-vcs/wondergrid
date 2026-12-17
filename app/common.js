// Shared helpers for Wondergrid pages. Plain ES module, no build step.

export const ROOT = (document.querySelector('meta[name="wg-root"]')?.content || '.').replace(/\/+$/, '');
export const at = (p) => `${ROOT}/${p}`;

export async function loadJson(p) {
  const res = await fetch(at(p), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
  return res.json();
}

export function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'html') node.innerHTML = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid.nodeType ? kid : String(kid));
  return node;
}

export const icon = {
  carousel: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 3h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M4 7v12a2 2 0 0 0 2 2h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  reel: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/></svg>',
  story: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>',
  template: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
};
export const svg = (name, cls) => h('span', { class: cls, html: icon[name], 'aria-hidden': 'true' });

export function avatar(brand, size) {
  const a = h('span', { class: 'avatar', style: { ...(size ? { '--size': `${size}px` } : {}), ...(brand.color ? { background: brand.color } : {}) } });
  if (brand.avatar) a.append(h('img', { src: at(brand.avatar), alt: '' }));
  else a.textContent = (brand.name || brand.id || '?').trim()[0].toUpperCase();
  return a;
}

// --- Live page thumbnails ---------------------------------------------------
// Renders one page of a deck file. With `image` (a pre-rendered thumbnail or poster) it is a plain
// <img>; otherwise it loads the deck file in an iframe at its native
// size, scrolling to the page's <section>, and scaling it to cover (or contain) the box.

const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { lazy.unobserve(e.target); e.target._mount?.(); }
}, { rootMargin: '600px 0px' });

const sizer = new ResizeObserver((entries) => { for (const e of entries) e.target._fit?.(); });

export function thumb({ file, page = 0, width = 1080, height = 1350, image = null, fit = 'cover', eager = false, title = '' }) {
  const box = h('div', { class: 'thumb' });
  if (image) {
    box.append(h('img', { src: at(image), alt: title, loading: eager ? 'eager' : 'lazy', style: { objectFit: fit } }));
    return box;
  }
  let frame;
  const scroll = () => {
    try {
      const win = frame.contentWindow;
      const sec = frame.contentDocument.querySelectorAll('section[data-document-role="page"]')[page];
      if (sec) { const r = sec.getBoundingClientRect(); win.scrollTo(r.left + win.scrollX, r.top + win.scrollY); }
    } catch { /* cross-origin: show from top */ }
  };
  box.go = (i) => { page = i; if (frame) scroll(); };
  box._fit = () => {
    if (!frame) return;
    const cw = box.clientWidth, ch = box.clientHeight || cw * (height / width);
    const s = fit === 'contain' ? Math.min(cw / width, ch / height) : Math.max(cw / width, ch / height);
    frame.style.transform = `translate(-50%, -50%) scale(${s})`;
  };
  box._mount = () => {
    frame = h('iframe', {
      src: at(file), title: title || file, tabindex: '-1', scrolling: 'no', 'aria-hidden': 'true',
      style: { width: `${width}px`, height: `${height}px` },
    });
    frame.addEventListener('load', () => {
      try { frame.contentDocument.documentElement.style.overflow = 'hidden'; } catch { /* cross-origin */ }
      scroll();
      frame.classList.add('ready');
    });
    box.append(frame);
    box._fit();
    sizer.observe(box);
  };
  eager ? queueMicrotask(box._mount) : lazy.observe(box);
  return box;
}

// Thumbnail for a post's cover as described in the manifest.
export function postCover(post, opts = {}) {
  const c = post.cover;
  if (!c) return h('div', { class: 'thumb' });
  if (c.thumb) return thumb({ image: c.thumb, title: post.id, ...opts }); // pre-rendered (scripts/build-thumbs.mjs)
  if (c.kind === 'image') return thumb({ image: c.file, title: post.id, ...opts });
  const r = post.renditions.find((x) => x.file === c.file) || post.renditions[0];
  const p = r.pages[c.page || 0] || {};
  return thumb({ file: r.file, page: c.page || 0, width: p.width || 1080, height: p.height || 1350, title: post.id, ...opts });
}

export function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}

export async function copy(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch { prompt('Copy this URL', text); }
}

// A post.json time shown at the wall-clock time and UTC offset it was written with (the brand's
// planning zone), not converted to the viewer's zone. long: weekday, year and the offset.
export function fmtPlanned(iso, long = false) {
  const m = /(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  const off = !m || m[1] === 'Z' ? 0 : (m[1][0] === '-' ? -1 : 1) * (Number(m[1].slice(1, 3)) * 60 + Number(m[1].slice(4)));
  const wall = new Date(Date.parse(iso) + off * 60000);
  const text = wall.toLocaleString(undefined, { timeZone: 'UTC', ...(long ? { weekday: 'short', year: 'numeric' } : {}), day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return long ? `${text} (UTC${!m || m[1] === 'Z' ? '' : m[1]})` : text;
}

export const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
