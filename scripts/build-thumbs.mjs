#!/usr/bin/env node
// Pre-render thumbnails for an assembled site (run after build-manifest --site).
//
//   node scripts/build-thumbs.mjs --site _site [--cache .thumbs-cache] [--width 640] [--quality 80]
//
// Renders every page of every deck rendition and template, and every reel poster, to a JPEG
// <width> px wide in <site>/thumbs/, then writes the paths into <site>/data/<brand>.manifest.json:
//   rendition.thumbs[i], template.thumbs[i], video.poster_thumb, post.cover.thumb
// File names are a hash of the source file, the post's assets and the render settings, so a
// thumbnail is only re-rendered when something it shows changed. --cache keeps them between runs.
// Requests to the public site URL are served from the repo, so new posts render before deploy.
// A page that fails to render gets no thumbnail; the pages fall back to a live iframe.
// Needs Playwright with Chromium (CI installs it; this repo has no package.json).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const VERSION = 1; // bump to re-render everything
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url))); // real OS path, no trailing separator
const args = parseArgs(process.argv.slice(2));
if (!args.site) die('usage: node scripts/build-thumbs.mjs --site <dir> [--cache <dir>] [--width 640] [--quality 80]');
const SITE = path.resolve(ROOT, args.site);
const CACHE = path.resolve(ROOT, args.cache || '.thumbs-cache');
const WIDTH = Number(args.width) || 640;
const QUALITY = Number(args.quality) || 80;
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'wondergrid.json'), 'utf8'));

const require = createRequire(path.join(process.cwd(), 'noop.js'));
let chromium;
try { ({ chromium } = require('playwright')); } catch { die('playwright is not installed: npm install --no-save playwright && npx playwright install chromium'); }

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(path.join(SITE, 'thumbs'), { recursive: true });

const brands = JSON.parse(fs.readFileSync(path.join(SITE, 'data/brands.json'), 'utf8')).brands;
const origins = [...new Set([config.site_url, JSON.parse(fs.readFileSync(path.join(SITE, 'data/brands.json'), 'utf8')).base_url].filter(Boolean).map((u) => u.replace(/\/+$/, '')))];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: WIDTH / 1080 });
// Serve the site's own URLs from the repo (assets of unpublished posts, renamed paths).
for (const origin of origins) {
  await context.route(`${origin}/**`, (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname).slice(new URL(origin).pathname.replace(/\/+$/, '').length + 1);
    const file = path.join(ROOT, p);
    if (file.startsWith(ROOT + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    return route.fulfill({ status: 404, body: 'not in repo' });
  });
}

const used = new Set();
const stats = { rendered: 0, cached: 0, failed: 0 };
const failures = [];

for (const b of brands) {
  const mpath = path.join(SITE, b.manifest);
  const m = JSON.parse(fs.readFileSync(mpath, 'utf8'));
  for (const p of m.posts) {
    const assets = hashFiles(p.assets);
    for (const r of p.renditions) r.thumbs = await deckThumbs(r.file, r.pages.length, assets);
    for (const v of p.videos) v.poster_thumb = v.poster ? await imageThumb(v.poster) : null;
    if (p.cover) {
      p.cover.thumb = p.cover.kind === 'image'
        ? p.videos.find((v) => v.poster === p.cover.file)?.poster_thumb ?? null
        : p.renditions.find((r) => r.file === p.cover.file)?.thumbs?.[p.cover.page || 0] ?? null;
    }
  }
  for (const t of m.templates) t.thumbs = await deckThumbs(t.file, t.pages.length, hashFiles(t.assets));
  m.thumbs = { width: WIDTH, format: 'jpeg' };
  fs.writeFileSync(mpath, JSON.stringify(m, null, 2) + '\n');
}
await browser.close();

// Keep the cache to what this build uses.
let pruned = 0;
for (const f of fs.readdirSync(CACHE)) if (!used.has(f)) { fs.rmSync(path.join(CACHE, f)); pruned++; }
console.log(`thumbs: ${stats.rendered} rendered, ${stats.cached} from cache, ${stats.failed} failed, ${pruned} stale removed (${WIDTH}px, q${QUALITY})`);
for (const f of failures) console.warn(`  warn: ${f}`);

// ---------------------------------------------------------------------------

async function deckThumbs(file, count, assetsHash) {
  if (!count) return [];
  const src = fs.readFileSync(path.join(ROOT, file));
  const names = Array.from({ length: count }, (_, i) => `${hash(VERSION, WIDTH, QUALITY, src, assetsHash, i)}.jpg`);
  const missing = names.map((n, i) => (fs.existsSync(path.join(CACHE, n)) ? -1 : i)).filter((i) => i >= 0);
  stats.cached += count - missing.length;
  if (missing.length) {
    const page = await context.newPage();
    try {
      await page.goto(`file://${path.join(ROOT, file)}`, { waitUntil: 'load', timeout: 60000 });
      await settle(page);
      const sections = await page.$$('section[data-document-role="page"]');
      for (const i of missing) {
        try {
          if (!sections[i]) throw new Error('page not found');
          await sections[i].screenshot({ path: path.join(CACHE, names[i]), type: 'jpeg', quality: QUALITY, animations: 'disabled' });
          stats.rendered++;
        } catch (e) { stats.failed++; failures.push(`${file} page ${i + 1}: ${e.message.split('\n')[0]}`); names[i] = null; }
      }
    } catch (e) {
      for (const i of missing) { stats.failed++; names[i] = null; }
      failures.push(`${file}: ${e.message.split('\n')[0]}`);
    } finally { await page.close(); }
  }
  return names.map((n) => (n ? publish(n) : null));
}

async function imageThumb(file) {
  const src = fs.readFileSync(path.join(ROOT, file));
  const name = `${hash(VERSION, WIDTH, QUALITY, src)}.jpg`;
  if (fs.existsSync(path.join(CACHE, name))) { stats.cached++; return publish(name); }
  const page = await context.newPage();
  try {
    await page.setContent(`<html><body style="margin:0"><img id="i" style="display:block;width:1080px" src="data:image/png;base64,${src.toString('base64')}"></body></html>`);
    await page.waitForFunction(() => document.getElementById('i').complete);
    await page.locator('#i').screenshot({ path: path.join(CACHE, name), type: 'jpeg', quality: QUALITY });
    stats.rendered++;
    return publish(name);
  } catch (e) {
    stats.failed++; failures.push(`${file}: ${e.message.split('\n')[0]}`);
    return null;
  } finally { await page.close(); }
}

// Fonts, images and layout settled.
async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
  });
}

function publish(name) {
  used.add(name);
  const to = path.join(SITE, 'thumbs', name);
  if (!fs.existsSync(to)) fs.copyFileSync(path.join(CACHE, name), to);
  return `thumbs/${name}`;
}

function hashFiles(files = []) {
  const h = crypto.createHash('sha1');
  for (const f of [...files].sort()) { h.update(f); h.update(fs.readFileSync(path.join(ROOT, f))); }
  return h.digest('hex');
}
function hash(...parts) { const h = crypto.createHash('sha1'); for (const p of parts) h.update(Buffer.isBuffer(p) ? p : String(p)); return h.digest('hex').slice(0, 20); }
function parseArgs(argv) { const o = {}; for (let i = 0; i < argv.length; i++) o[argv[i].replace(/^--/, '')] = argv[++i]; return o; }
function die(msg) { console.error(`error: ${msg}`); process.exit(1); }
