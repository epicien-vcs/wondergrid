#!/usr/bin/env node
// Wondergrid manifest builder. No dependencies.
//
// Reads  wondergrid.json            site name, public base URL
//        brands/<id>.json           one file per brand; "dir" = where its content lives
// Writes data/brands.json           brand list
//        data/<id>.manifest.json    brand > series > post > rendition > page
//
// Flags  --out <dir>        output folder for data/ (default: ./data)
//        --site <dir>       also assemble a deployable site there (repo copy + data/ + index.html)
//        --base-url <url>   override wondergrid.json site_url (the Action passes the Pages URL)
//        --strict           exit 1 when any file can't be classified

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = parseArgs(process.argv.slice(2));
const config = readJson(path.join(ROOT, 'wondergrid.json'));
const baseUrl = String(args['base-url'] || config.site_url || '').replace(/\/+$/, '');
const outDir = path.resolve(ROOT, args.out || 'data');
const SKIP = new Set(['.git', '.github', 'node_modules', 'data', '_site', 'scripts', 'brands', 'app']);
const ROOT_FILES = new Set(['index.html', 'README.md', 'wondergrid.json', '.gitignore', '.gitattributes']);

// <series>-<NNN>[.<variant>].html
const DECK_RE = /^(?<series>[a-z0-9]+(?:-[a-z0-9]+)*?)-(?<seq>\d{3})(?:\.(?<variant>[a-z0-9.-]+))?\.html$/;
// reels/<series>-<NNN>[.<variant>].mp4  and its poster  ...[.<variant>].cover.png
const REEL_RE = /^(?<series>[a-z0-9]+(?:-[a-z0-9]+)*?)-(?<seq>\d{3})(?:\.(?<variant>[a-z0-9-]+))?\.mp4$/;
const VARIANT_KIND = {
  '': 'feed',
  story: 'story',
  whatsapp: 'whatsapp',
  cover: 'cover',
  end: 'end',
  'reel-hook.cover': 'reel-cover',
};

const addedAt = gitAddedDates();
const brandFiles = fs.readdirSync(path.join(ROOT, 'brands')).filter((f) => f.endsWith('.json')).sort();
if (!brandFiles.length) fail('no brands/*.json found');

const brands = [];
let unclassifiedTotal = 0;
fs.mkdirSync(outDir, { recursive: true });

for (const bf of brandFiles) {
  const brand = readJson(path.join(ROOT, 'brands', bf));
  brand.id ||= path.basename(bf, '.json');
  const manifest = buildBrand(brand);
  unclassifiedTotal += manifest.unclassified.length;
  writeJson(path.join(outDir, `${brand.id}.manifest.json`), manifest);
  brands.push({
    id: brand.id,
    name: brand.name || brand.id,
    handle: brand.handle || brand.id,
    avatar: brand.avatar || null,
    manifest: `data/${brand.id}.manifest.json`,
    counts: manifest.counts,
    updated_at: manifest.updated_at,
  });
  const c = manifest.counts;
  console.log(`${brand.id}: ${c.posts} posts (${c.carousel} carousel, ${c.single} single, ${c.story} story, ${c.reel} reel), ${c.templates} templates, ${manifest.unclassified.length} unclassified`);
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
if (args.strict && unclassifiedTotal) fail(`${unclassifiedTotal} unclassified file(s)`);

// ---------------------------------------------------------------------------

function buildBrand(brand) {
  const dir = path.resolve(ROOT, brand.dir || brand.id);
  const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
  const posts = new Map();
  const templates = [];
  const unclassified = [];
  const warnings = [];
  const isRootBrand = path.resolve(dir) === ROOT;

  const post = (series, seq) => {
    const id = `${series}-${seq}`;
    if (!posts.has(id)) posts.set(id, { id, series, seq: Number(seq), renditions: [], videos: [], assets: [] });
    return posts.get(id);
  };

  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (name.startsWith('.') || SKIP.has(name)) continue;
    if (isRootBrand && ROOT_FILES.has(name)) continue;

    if (stat.isDirectory()) {
      if (name === 'reels') {
        for (const r of fs.readdirSync(full).sort()) {
          if (r.endsWith('.png')) continue; // posters, picked up next to their video
          const m = REEL_RE.exec(r);
          if (!m) { unclassified.push(rel(path.join(full, r))); continue; }
          const stem = r.slice(0, -4);
          const poster = path.join(full, `${stem}.cover.png`);
          const file = rel(path.join(full, r));
          post(m.groups.series, m.groups.seq).videos.push({
            kind: m.groups.variant || 'reel',
            file,
            url: url(file),
            poster: fs.existsSync(poster) ? rel(poster) : null,
            bytes: fs.statSync(path.join(full, r)).size,
            added_at: addedAt.get(file) || null,
          });
        }
        continue;
      }
      if (name.endsWith('.assets')) {
        const owner = name.slice(0, -'.assets'.length);
        const files = listFiles(full).map(rel);
        if (owner.startsWith('tpl-')) continue; // attached to the template below
        const m = /^(.+)-(\d{3})$/.exec(owner);
        if (!m) { unclassified.push(rel(full) + '/'); continue; }
        post(m[1], m[2]).assets.push(...files);
        continue;
      }
      unclassified.push(rel(full) + '/');
      continue;
    }

    if (!name.endsWith('.html')) { unclassified.push(rel(full)); continue; }
    const file = rel(full);
    const html = fs.readFileSync(full, 'utf8');

    if (name.startsWith('tpl-')) {
      const assetsDir = path.join(dir, `${name.slice(0, -5)}.assets`);
      templates.push({
        id: name.slice(0, -5),
        file,
        url: url(file),
        pages: readPages(html),
        assets: fs.existsSync(assetsDir) ? listFiles(assetsDir).map(rel) : [],
      });
      continue;
    }

    const m = DECK_RE.exec(name);
    const kind = m && VARIANT_KIND[m.groups.variant || ''];
    if (!kind) { unclassified.push(file); continue; }
    const pages = readPages(html);
    if (!pages.length) warnings.push(`${file}: no <section data-document-role="page"> found`);
    const external = (html.match(/https?:\/\/[^"')\s]+\.(?:png|jpe?g|webp|gif|mp4|svg)/gi) || []).length;
    post(m.groups.series, m.groups.seq).renditions.push({
      kind,
      file,
      url: url(file),
      format: formatOf(pages),
      page_count: pages.length,
      pages,
      external_media_refs: external,
      added_at: addedAt.get(file) || null,
    });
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
    p.has_story = p.renditions.some((r) => r.format === '9:16');
    const dates = [...p.renditions, ...p.videos].map((r) => r.added_at).filter(Boolean).sort();
    p.added_at = dates[0] || null;
    p.updated_at = dates.at(-1) || null;
    p.canva_import_urls = p.renditions.map((r) => r.url);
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

  const hosted = list.reduce((n, p) => n + p.renditions.filter((r) => r.external_media_refs).length, 0);
  if (hosted) warnings.push(`${hosted} rendition(s) load media from absolute URLs; moving or renaming the Pages site breaks them`);

  return {
    schema: 1,
    brand: { id: brand.id, name: brand.name || brand.id, handle: brand.handle || brand.id, bio: brand.bio || '', avatar: brand.avatar || null, dir: rel(dir) || '.' },
    base_url: baseUrl,
    generated_at: new Date().toISOString(),
    updated_at: list.map((p) => p.updated_at).filter(Boolean).sort().at(-1) || null,
    counts,
    series,
    posts: list,
    templates,
    unclassified,
    warnings,
  };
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

// First commit that added each file. Needs full history (fetch-depth: 0 in CI).
function gitAddedDates() {
  const map = new Map();
  try {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--name-only', '--format=@%cI', '--reverse', '--no-renames'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
    let date = null;
    for (const line of out.split('\n')) {
      if (line.startsWith('@')) date = line.slice(1);
      else if (line && date && !map.has(line)) map.set(line, date);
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
    if (['.git', 'node_modules', '_site', path.basename(siteDir)].includes(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(siteDir, name), { recursive: true });
  }
  fs.cpSync(outDir, path.join(siteDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(siteDir, 'index.html'), renderIndex(brandList));
  fs.writeFileSync(path.join(siteDir, '.nojekyll'), '');
  console.log(`site assembled in ${path.relative(ROOT, siteDir) || '.'}`);
}

// Interim landing page: brand list with each brand's posts. Replaced by the profile grid later.
function renderIndex(brandList) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const name = esc(config.name || 'Wondergrid');
  const sections = brandList.map((b) => {
    const m = readJson(path.join(outDir, `${b.id}.manifest.json`));
    const rows = m.posts.map((p) => {
      const links = [
        ...p.renditions.map((r) => `<a href="./${esc(r.file)}">${esc(r.kind)}</a> <small>${r.page_count}p ${esc(r.format || '')}</small>`),
        ...p.videos.map((v) => `<a href="./${esc(v.file)}">${esc(v.kind)}</a>`),
      ].join(' &middot; ');
      return `<li><span><b>${esc(p.id)}</b> <small>${esc(p.type)}</small></span><span>${links}</span></li>`;
    }).join('');
    const c = b.counts;
    return `<section><h2>${esc(b.name)} <small>@${esc(b.handle)} &middot; ${c.posts} posts &middot; ${c.reel} reels &middot; ${c.with_story} with story</small></h2><ul>${rows}</ul></section>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title><style>:root{color-scheme:light}body{margin:0 auto;max-width:880px;background:#F7F4EE;color:#1C1B19;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;padding:48px 20px}h1{font-family:Georgia,serif;font-weight:900;letter-spacing:-.02em;margin:0}h2{font-family:Georgia,serif;margin-top:2em}a{color:#7E9070;text-decoration:none;font-weight:600}ul{padding:0}li{list-style:none;display:flex;justify-content:space-between;gap:1em;flex-wrap:wrap;border-bottom:1px solid rgba(28,27,25,.12);padding:.6em 0}small{color:#57534C;font-weight:400;font-variant-numeric:tabular-nums}</style></head><body><h1>${name}</h1><p><small>${esc(config.tagline || '')}</small></p>${sections}</body></html>\n`;
}

// ---------------------------------------------------------------------------

function url(file) { return baseUrl ? `${baseUrl}/${file.split('/').map(encodeURIComponent).join('/')}` : file; }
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
