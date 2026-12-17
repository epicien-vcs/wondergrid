#!/usr/bin/env node
// Wondergrid manifest builder. No dependencies.
//
// Reads  wondergrid.json                 site name, public base URL
//        brands/<id>/brand.json          one folder per brand (layout: scripts/lib/layout.mjs)
// Writes data/brands.json                brand list
//        data/<id>.manifest.json         brand > series > post > rendition > page
//
// Flags  --out <dir>        output folder for data/ (default: ./data)
//        --site <dir>       also assemble a deployable site there (repo copy + data/ + app pages)
//        --base-url <url>   override wondergrid.json site_url (the Action passes the Pages URL)
//        --strict           exit 1 when any file can't be classified or any post.json is invalid

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DECK_KINDS, VIDEO_KINDS, POST_ID_RE, classifyFlat, flatName } from './lib/layout.mjs';
import { checkMeta } from './lib/meta.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url))); // real OS path, no trailing separator
const args = parseArgs(process.argv.slice(2));
const config = readJson(path.join(ROOT, 'wondergrid.json'));
const baseUrl = String(args['base-url'] || config.site_url || '').replace(/\/+$/, '');
const outDir = path.resolve(ROOT, args.out || 'data');
// Never content, when a flat legacy_dir is the repo root.
const SKIP = new Set(['.git', '.github', 'node_modules', 'data', '_site', 'scripts', 'brands', 'app', 'docs']);
const ROOT_FILES = new Set(['index.html', 'README.md', 'wondergrid.json', '.gitignore', '.gitattributes']);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

const addedAt = gitAddedDates();
const brandDirs = fs.readdirSync(path.join(ROOT, 'brands'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(ROOT, 'brands', e.name, 'brand.json')))
  .map((e) => path.join(ROOT, 'brands', e.name)).sort();
if (!brandDirs.length) fail('no brands/<id>/brand.json found');

const brands = [];
const builtManifests = new Map();
let unclassifiedTotal = 0;
let errorTotal = 0;
fs.mkdirSync(outDir, { recursive: true });

for (const dir of brandDirs) {
  const brand = readJson(path.join(dir, 'brand.json'));
  brand.id ||= path.basename(dir);
  if (brand.id !== path.basename(dir)) fail(`${rel(dir)}/brand.json: id "${brand.id}" must match its folder name`);
  const manifest = buildBrand(brand, dir);
  builtManifests.set(brand.id, { brand, manifest });
  unclassifiedTotal += manifest.unclassified.length;
  errorTotal += manifest.errors.length;
  writeJson(path.join(outDir, `${brand.id}.manifest.json`), manifest);
  brands.push({
    id: brand.id,
    name: brand.name || brand.id,
    handle: brand.handle || brand.id,
    avatar: brand.avatar ? rel(path.join(dir, brand.avatar)) : null,
    color: brand.color || null,
    manifest: `data/${brand.id}.manifest.json`,
    counts: manifest.counts,
    updated_at: manifest.updated_at,
  });
  const c = manifest.counts;
  console.log(`${brand.id}: ${c.posts} posts (${c.carousel} carousel, ${c.single} single, ${c.story} story, ${c.reel} reel), ${c.templates} templates, ${c.with_meta} with post.json, ${manifest.unclassified.length} unclassified, ${manifest.errors.length} errors`);
  for (const e of manifest.errors) console.error(`  error: ${e}`);
  for (const w of manifest.warnings) console.warn(`  warn: ${w}`);
  for (const u of manifest.unclassified) console.warn(`  unclassified: ${u}`);
}

writeJson(path.join(outDir, 'brands.json'), {
  name: config.name || 'Wondergrid',
  tagline: config.tagline || '',
  base_url: baseUrl,
  generated_at: new Date().toISOString(),
  brands,
});

if (args.site) buildSite(path.resolve(ROOT, args.site), brands);
if (args.strict && (unclassifiedTotal || errorTotal)) fail(`${unclassifiedTotal} unclassified file(s), ${errorTotal} error(s)`);

// ---------------------------------------------------------------------------

function buildBrand(brand, dir) {
  const posts = new Map();
  const templates = [];
  const unclassified = [];
  const warnings = [];
  const errors = [];

  const post = (id) => {
    if (!posts.has(id)) {
      const m = POST_ID_RE.exec(id);
      posts.set(id, { id, series: m.groups.series, seq: Number(m.groups.seq), renditions: [], videos: [], assets: [], meta: null, metaFile: null });
    }
    return posts.get(id);
  };
  // A flat file is a publish newer than the folder copy, so it replaces it (until tidy moves it in).
  const put = (list, item, p) => {
    const i = list.findIndex((x) => x.kind === item.kind);
    if (i < 0) return list.push(item);
    warnings.push(`${p.id}: "${item.kind}" exists twice; showing ${item.file}, not ${list[i].file}`);
    item.added_at = list[i].added_at || item.added_at;
    list[i] = item;
  };
  const addDeck = (p, kind, full) => put(p.renditions, deck(kind, full, warnings), p);
  const addVideo = (p, kind, full, poster) => {
    const file = rel(full);
    if (isLfsPointer(full)) { errors.push(`${file}: is a Git LFS pointer, not the video; run git lfs pull`); return; }
    put(p.videos, { kind, file, url: url(file), poster: poster && fs.existsSync(poster) ? rel(poster) : null, bytes: fs.statSync(full).size, added_at: addedAt.get(file) || null }, p);
  };

  // Folder layout: posts/<id>/...
  const postsDir = path.join(dir, 'posts');
  for (const id of ls(postsDir)) {
    const pdir = path.join(postsDir, id);
    if (!fs.statSync(pdir).isDirectory() || !POST_ID_RE.test(id)) { unclassified.push(rel(pdir)); continue; }
    const p = post(id);
    for (const name of ls(pdir)) {
      const full = path.join(pdir, name);
      const base = name.replace(/\.[^.]+$/, '');
      if (name === 'assets' && fs.statSync(full).isDirectory()) p.assets.push(...listFiles(full).map(rel));
      else if (name === 'post.json') p.metaFile = full;
      else if (name.endsWith('.html') && DECK_KINDS.includes(base)) addDeck(p, base, full);
      else if (name.endsWith('.mp4') && VIDEO_KINDS.includes(base)) addVideo(p, base, full, path.join(pdir, `${base}.poster.png`));
      else if (name.endsWith('.poster.png') && VIDEO_KINDS.includes(name.slice(0, -'.poster.png'.length))) continue; // read with its video
      else unclassified.push(rel(full));
    }
  }

  // Folder layout: templates/<name>/template.html
  const tplDir = path.join(dir, 'templates');
  for (const name of ls(tplDir)) {
    const tdir = path.join(tplDir, name);
    const file = path.join(tdir, 'template.html');
    if (!fs.existsSync(file)) { unclassified.push(rel(tdir)); continue; }
    for (const f of ls(tdir)) if (f !== 'template.html' && f !== 'assets') unclassified.push(rel(path.join(tdir, f)));
    templates.push(template(name, file, path.join(tdir, 'assets')));
  }

  for (const name of ls(dir)) {
    if (!['brand.json', 'posts', 'templates'].includes(name) && name !== brand.avatar) unclassified.push(rel(path.join(dir, name)));
  }

  // Flat layout, still read so an old-style publish shows up (run scripts/tidy.mjs to move it).
  if (brand.legacy_dir) {
    const flat = path.resolve(ROOT, brand.legacy_dir);
    const isRoot = flat === ROOT;
    let found = 0;
    for (const name of ls(flat)) {
      if (name.startsWith('.') || (isRoot && (SKIP.has(name) || ROOT_FILES.has(name)))) continue;
      const full = path.join(flat, name);
      const c = classifyFlat(name, { isDir: fs.statSync(full).isDirectory() });
      if (!c) { unclassified.push(rel(full)); continue; }
      found++;
      if (c.type === 'deck') addDeck(post(c.postId), c.kind, full);
      else if (c.type === 'assets') post(c.postId).assets.push(...listFiles(full).map(rel));
      else if (c.type === 'meta') post(c.postId).metaFile = full; // flat copy is newer
      else if (c.type === 'template') templates.push(template(c.template, full, path.join(flat, `tpl-${c.template}.assets`)));
      else if (c.type === 'reels') {
        for (const r of ls(full)) {
          const rc = classifyFlat(r, { inReels: true });
          if (!rc) { unclassified.push(rel(path.join(full, r))); continue; }
          if (rc.type === 'video') addVideo(post(rc.postId), rc.kind, path.join(full, r), path.join(full, r.replace(/\.mp4$/, '.cover.png')));
        }
      }
    }
    if (found) warnings.push(`${found} file(s) in the old flat layout under ${rel(flat) || '.'}; run: node scripts/tidy.mjs --brand ${brand.id}`);
  }

  // Derive post type, cover and dates; drop nothing silently.
  const order = { feed: 0, story: 1, whatsapp: 2, cover: 3, 'reel-cover': 4, end: 5 };
  const list = [...posts.values()].map((p) => {
    p.renditions.sort((a, b) => order[a.kind] - order[b.kind]);
    const feed = p.renditions.find((r) => r.kind === 'feed');
    if (!feed && !p.videos.length) warnings.push(`${p.id}: has no main deck and no video`);
    p.type = p.videos.length
      ? 'reel'
      : !feed
        ? 'other'
        : feed.format === '9:16'
          ? 'story'
          : feed.page_count > 1
            ? 'carousel'
            : 'single';
    const video = p.videos[0];
    p.cover = video?.poster
      ? { kind: 'image', file: video.poster }
      : feed
        ? { kind: 'page', file: feed.file, page: 0 }
        : p.renditions[0]
          ? { kind: 'page', file: p.renditions[0].file, page: 0 }
          : null;
    p.has_story = p.renditions.some((r) => r.kind === 'story') || p.type === 'story';
    const dates = [...p.renditions, ...p.videos].map((r) => r.added_at).filter(Boolean).sort();
    p.added_at = dates[0] || null;
    p.updated_at = dates.at(-1) || null;
    p.canva_import_urls = p.renditions.map((r) => r.url);
    if (p.metaFile) {
      const file = rel(p.metaFile);
      let raw;
      try { raw = JSON.parse(fs.readFileSync(p.metaFile, 'utf8')); } catch (e) { errors.push(`${file}: not valid JSON (${e.message})`); }
      if (raw !== undefined) {
        const r = checkMeta(raw, { feedPages: feed?.page_count || 0, kinds: [...p.renditions.map((x) => x.kind), ...p.videos.map((x) => x.kind)] });
        for (const e of r.errors) errors.push(`${file}: ${e}`);
        for (const w of r.warnings) warnings.push(`${file}: ${w}`);
        p.meta = r.meta;
      }
      p.meta_file = file;
    }
    delete p.metaFile;
    return p;
  });
  list.sort((a, b) => (b.added_at || '').localeCompare(a.added_at || '') || a.series.localeCompare(b.series) || b.seq - a.seq);

  const seriesIds = [...new Set(list.map((p) => p.series))].sort();
  const series = seriesIds.map((id) => ({
    id,
    label: brand.series?.[id]?.label || titleCase(id),
    post_count: list.filter((p) => p.series === id).length,
  }));

  const counts = { posts: list.length, templates: templates.length };
  for (const t of ['carousel', 'single', 'story', 'reel', 'other']) counts[t] = list.filter((p) => p.type === t).length;
  counts.with_story = list.filter((p) => p.has_story).length;
  counts.with_meta = list.filter((p) => p.meta).length;
  counts.status = Object.fromEntries(Object.entries(Object.groupBy(list, (p) => p.meta?.status || 'none')).map(([k, v]) => [k, v.length]));

  const stale = list.flatMap((p) => p.renditions.filter((r) => r.stale_media_refs).map((r) => r.file));
  if (stale.length) warnings.push(`media URLs that point at no file in this repo: ${stale.join(', ')}`);

  return {
    schema: 1,
    brand: { id: brand.id, name: brand.name || brand.id, handle: brand.handle || brand.id, bio: brand.bio || '', avatar: brand.avatar ? rel(path.join(dir, brand.avatar)) : null, color: brand.color || null, dir: rel(dir) },
    base_url: baseUrl,
    generated_at: new Date().toISOString(),
    updated_at: list.map((p) => p.updated_at).filter(Boolean).sort().at(-1) || null,
    counts,
    series,
    posts: list,
    templates,
    unclassified,
    warnings,
    errors,
  };
}

function deck(kind, full, warnings) {
  const file = rel(full);
  const html = fs.readFileSync(full, 'utf8');
  const pages = readPages(html);
  if (!pages.length) warnings.push(`${file}: no <section data-document-role="page"> found`);
  const refs = mediaRefs(html);
  return {
    kind, file, url: url(file), format: formatOf(pages), page_count: pages.length, pages,
    external_media_refs: refs.length,
    stale_media_refs: refs.filter((u) => !resolvesHere(u)).length,
    added_at: addedAt.get(file) || null,
  };
}

function template(id, full, assetsDir) {
  const file = rel(full);
  return { id, file, url: url(file), pages: readPages(fs.readFileSync(full, 'utf8')), assets: fs.existsSync(assetsDir) ? listFiles(assetsDir).map(rel) : [] };
}

// Absolute media URLs in a deck, and whether they point into this repo's published site.
function mediaRefs(html) { return html.match(/https?:\/\/[^"')\s]+\.(?:png|jpe?g|webp|gif|mp4|svg)/gi) || []; }
function resolvesHere(u) {
  if (!config.site_url || !u.startsWith(config.site_url.replace(/\/+$/, '') + '/')) return true; // not ours to check
  const p = decodeURIComponent(u.slice(config.site_url.replace(/\/+$/, '').length + 1));
  return fs.existsSync(path.join(ROOT, p));
}

// Page sections: <section ... data-document-role="page" ... style="...width:Wpx;height:Hpx">
function readPages(html) {
  const pages = [];
  const re = /<section\b[^>]*\bdata-document-role="page"[^>]*>/g;
  for (const tag of html.match(re) || []) {
    const label = /\bdata-label="([^"]*)"/.exec(tag)?.[1] ?? null;
    const style = /\bstyle="([^"]*)"/.exec(tag)?.[1] || '';
    const w = Number(/(?:^|;)\s*width:\s*([\d.]+)px/.exec(style)?.[1]) || null;
    const h = Number(/(?:^|;)\s*height:\s*([\d.]+)px/.exec(style)?.[1]) || null;
    pages.push({ index: pages.length, label, width: w, height: h });
  }
  return pages;
}

function formatOf(pages) {
  const p = pages[0];
  if (!p?.width || !p?.height) return null;
  const r = p.height / p.width;
  if (Math.abs(r - 1) < 0.02) return '1:1';
  if (Math.abs(r - 1.25) < 0.02) return '4:5';
  if (Math.abs(r - 16 / 9) < 0.02) return '9:16';
  if (Math.abs(r - 0.5625) < 0.02) return '16:9';
  return `${p.width}x${p.height}`;
}

// When each current file first appeared, following renames (so moving files keeps their dates).
// Needs full history (fetch-depth: 0 in CI).
function gitAddedDates() {
  const map = new Map();
  try {
    const out = execFileSync('git', ['log', '--reverse', '--first-parent', '--name-status', '-M', '--format=@%cI'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
    let date = null;
    for (const line of out.split('\n')) {
      if (line.startsWith('@')) { date = line.slice(1); continue; }
      const [status, a, b] = line.split('\t');
      if (!status || !date) continue;
      if (status === 'A' && !map.has(a)) map.set(a, date);
      else if (status.startsWith('R')) { map.set(b, map.get(a) || date); map.delete(a); }
      else if (status === 'D') map.delete(a);
    }
  } catch {
    console.warn('warn: git history unavailable; added_at left empty');
  }
  return map;
}

function buildSite(siteDir, brandList) {
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(siteDir, { recursive: true });
  for (const name of fs.readdirSync(ROOT)) {
    if (name.startsWith('.') || ['node_modules', '_site', path.basename(siteDir)].includes(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(siteDir, name), { recursive: true });
  }
  fs.cpSync(outDir, path.join(siteDir, 'data'), { recursive: true });
  // The generator's own index.html is replaced by the Wondergrid brand list.
  fs.copyFileSync(path.join(ROOT, 'app/home.html'), path.join(siteDir, 'index.html'));
  // Per brand: /<brand>/ (profile grid) and /<brand>/p/ (Previewer).
  const pages = [
    { template: 'app/profile.html', at: '', root: '..' },
    { template: 'app/preview.html', at: 'p', root: '../..' },
  ].map((p) => ({ ...p, html: fs.readFileSync(path.join(ROOT, p.template), 'utf8') }));
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  for (const b of brandList) {
    for (const p of pages) {
      const dir = path.join(siteDir, b.id, p.at);
      const target = path.join(dir, 'index.html');
      const shown = path.relative(siteDir, target);
      if (fs.existsSync(target)) fail(`${shown} already exists in the content; ${p.template} needs that path`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(target, p.html
        .replaceAll('{{ROOT}}', p.root)
        .replaceAll('{{BRAND}}', esc(b.id))
        .replaceAll('{{BRAND_NAME}}', esc(b.name))
        .replaceAll('{{BRAND_COLOR}}', /^#[0-9a-f]{3,8}$/i.test(b.color || '') ? b.color : '#7e9070'));
    }
  }
  // Old flat URLs keep serving a copy of the deck, so links handed out before the tidy-up still import.
  for (const { brand, manifest } of builtManifests.values()) {
    if (brand.flat_aliases_at == null) continue;
    const at = path.join(siteDir, brand.flat_aliases_at);
    let n = 0;
    const alias = (file, name) => {
      const target = path.join(at, name);
      if (fs.existsSync(target)) return;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), target);
      n++;
    };
    for (const p of manifest.posts) for (const r of p.renditions) if (r.file.startsWith('brands/')) alias(r.file, flatName(p.id, r.kind));
    for (const t of manifest.templates) if (t.file.startsWith('brands/')) alias(t.file, `tpl-${t.id}.html`);
    if (n) console.log(`${brand.id}: ${n} old flat URL(s) aliased under /${brand.flat_aliases_at.replace(/^\.\/?/, '')}`);
  }
  fs.writeFileSync(path.join(siteDir, '.nojekyll'), '');
  console.log(`site assembled in ${path.relative(ROOT, siteDir) || '.'}`);
}

// ---------------------------------------------------------------------------

function url(file) { return baseUrl ? `${baseUrl}/${file.split('/').map(encodeURIComponent).join('/')}` : file; }
function isLfsPointer(file) {
  if (fs.statSync(file).size > 1024) return false;
  return fs.readFileSync(file, 'utf8').startsWith('version https://git-lfs.github.com/spec/');
}
function ls(d) { return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => !n.startsWith('.')).sort() : []; }
function listFiles(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? listFiles(path.join(d, e.name)) : [path.join(d, e.name)]).sort(); }
function titleCase(id) { return id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '); }
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { fail(`cannot read ${path.relative(ROOT, p)}: ${e.message}`); } }
function writeJson(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); }
function fail(msg) { console.error(`error: ${msg}`); process.exit(1); }
function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (k === 'strict') o.strict = true;
    else o[k] = argv[++i];
  }
  return o;
}
