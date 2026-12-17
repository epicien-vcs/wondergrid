// Wondergrid content layout: the one place that knows file names.
//
// Folder layout (canonical):
//   brands/<brand>/brand.json
//   brands/<brand>/posts/<series>-<NNN>/<kind>.html          kind: feed | story | whatsapp | cover | end | reel-cover
//   brands/<brand>/posts/<series>-<NNN>/<video>.mp4          video: reel | reel-hook | reel-meal
//   brands/<brand>/posts/<series>-<NNN>/<video>.poster.png
//   brands/<brand>/posts/<series>-<NNN>/assets/...
//   brands/<brand>/posts/<series>-<NNN>/post.json            optional metadata
//   brands/<brand>/templates/<name>/template.html (+ assets/)
//
// Flat layout (what the generator publishes today, read for compatibility):
//   <series>-<NNN>[.<variant>].html, <series>-<NNN>.post.json, <series>-<NNN>.assets/, reels/<series>-<NNN>[.<video>].mp4 (+ .cover.png),
//   tpl-<name>.html (+ tpl-<name>.assets/)

export const DECK_KINDS = ['feed', 'story', 'whatsapp', 'cover', 'end', 'reel-cover'];
export const VIDEO_KINDS = ['reel', 'reel-hook', 'reel-meal'];
export const POST_ID_RE = /^(?<series>[a-z0-9]+(?:-[a-z0-9]+)*?)-(?<seq>\d{3})$/;

// Flat names -----------------------------------------------------------------------

const FLAT_DECK_RE = /^(?<id>[a-z0-9]+(?:-[a-z0-9]+)*?-\d{3})(?:\.(?<variant>[a-z0-9.-]+))?\.html$/;
const FLAT_REEL_RE = /^(?<id>[a-z0-9]+(?:-[a-z0-9]+)*?-\d{3})(?:\.(?<variant>[a-z0-9-]+))?(?<poster>\.cover\.png|\.mp4)$/;
const FLAT_VARIANT = { '': 'feed', story: 'story', whatsapp: 'whatsapp', cover: 'cover', end: 'end', 'reel-hook.cover': 'reel-cover' };
const FLAT_VIDEO = { '': 'reel', 'reel-hook': 'reel-hook', 'reel-meal': 'reel-meal' };

// Classify one entry of a flat directory. `inReels` is true for entries of its reels/ folder.
export function classifyFlat(name, { isDir = false, inReels = false } = {}) {
  if (inReels) {
    const m = FLAT_REEL_RE.exec(name);
    const kind = m && FLAT_VIDEO[m.groups.variant || ''];
    if (!kind) return null;
    return { type: m.groups.poster === '.mp4' ? 'video' : 'poster', postId: m.groups.id, kind };
  }
  if (isDir) {
    if (name === 'reels') return { type: 'reels' };
    const m = /^(?<owner>.+)\.assets$/.exec(name);
    if (!m) return null;
    if (m.groups.owner.startsWith('tpl-')) return { type: 'template-assets', template: m.groups.owner.slice(4) };
    return POST_ID_RE.test(m.groups.owner) ? { type: 'assets', postId: m.groups.owner } : null;
  }
  const pm = /^(?<id>.+)\.post\.json$/.exec(name);
  if (pm && POST_ID_RE.test(pm.groups.id)) return { type: 'meta', postId: pm.groups.id };
  if (/^tpl-.+\.html$/.test(name)) return { type: 'template', template: name.slice(4, -5) };
  const m = FLAT_DECK_RE.exec(name);
  const kind = m && FLAT_VARIANT[m.groups.variant || ''];
  return kind ? { type: 'deck', postId: m.groups.id, kind } : null;
}

// Where a classified flat entry belongs in the folder layout (relative to the brand folder).
export function folderPath(c, name) {
  switch (c.type) {
    case 'deck': return `posts/${c.postId}/${c.kind}.html`;
    case 'video': return `posts/${c.postId}/${c.kind}.mp4`;
    case 'poster': return `posts/${c.postId}/${c.kind}.poster.png`;
    case 'assets': return `posts/${c.postId}/assets`;
    case 'meta': return `posts/${c.postId}/post.json`;
    case 'template': return `templates/${c.template}/template.html`;
    case 'template-assets': return `templates/${c.template}/assets`;
    default: throw new Error(`no folder path for ${name}`);
  }
}

// The old flat name for a folder-layout file (used for URL aliases on the site).
export function flatName(postId, kind, type = 'deck') {
  if (type === 'video') return `reels/${postId}${kind === 'reel' ? '' : `.${kind}`}.mp4`;
  const variant = Object.entries(FLAT_VARIANT).find(([, k]) => k === kind)?.[0];
  return `${postId}${variant ? `.${variant}` : ''}.html`;
}

// Old asset folder name for a post or template (for rewriting absolute URLs in decks).
export const flatAssetsDir = (c) => (c.type === 'template' || c.type === 'template-assets' ? `tpl-${c.template}.assets` : `${c.postId}.assets`);
