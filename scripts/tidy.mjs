#!/usr/bin/env node
// Move flat generator output into a brand's folder layout (see scripts/lib/layout.mjs).
//
//   node scripts/tidy.mjs --brand palette              move files from the brand's legacy_dir
//   node scripts/tidy.mjs --brand palette --from out   move files from another folder
//   add --dry-run to print the plan only
//   add --keep to report changed files as conflicts instead of replacing
//
// Uses `git mv` for tracked files so history follows. Rewrites media URLs inside moved decks
// (<site_url>/<id>.assets/... -> <site_url>/brands/<brand>/posts/<id>/assets/...).
// A flat file is the generator's newest publish, so by default it replaces a different file
// already in the folder layout (the old one stays in git history). Identical files are just dropped.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { classifyFlat, folderPath, flatAssetsDir } from './lib/layout.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url))); // real OS path, no trailing separator
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith('--') ? [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? true : all[i + 1]] : null).filter(Boolean));
const dry = !!args['dry-run'];
const keep = !!args.keep;
if (!args.brand || args.brand === true) die('usage: node scripts/tidy.mjs --brand <id> [--from <dir>] [--dry-run] [--keep]');

const brandDir = path.join(ROOT, 'brands', args.brand);
const brand = JSON.parse(read(path.join(brandDir, 'brand.json')));
const from = path.resolve(ROOT, args.from || brand.legacy_dir || die(`brands/${args.brand}/brand.json has no legacy_dir; pass --from`));
const site = JSON.parse(read(path.join(ROOT, 'wondergrid.json'))).site_url.replace(/\/+$/, '');
const brandUrl = `${site}/${path.relative(ROOT, brandDir).split(path.sep).join('/')}`;
const isRoot = from === ROOT;
const SKIP = new Set(['.git', '.github', 'node_modules', 'data', '_site', 'scripts', 'brands', 'app', 'docs', 'index.html', 'README.md', 'wondergrid.json']);
const tracked = new Set(git(['ls-files']).split('\n'));
const relRoot = (p) => path.relative(ROOT, p).split(path.sep).join('/');

// 1. Plan
const plan = [];   // { src, dest, c }
const skipped = [];
for (const name of fs.readdirSync(from).sort()) {
  if (name.startsWith('.') || (isRoot && SKIP.has(name))) continue;
  const src = path.join(from, name);
  const isDir = fs.statSync(src).isDirectory();
  const c = classifyFlat(name, { isDir });
  if (!c) { skipped.push(`${relRoot(src)} (not a generator file name)`); continue; }
  if (c.type === 'reels') {
    for (const r of fs.readdirSync(src).sort()) {
      const rc = classifyFlat(r, { inReels: true });
      if (!rc) { skipped.push(`${relRoot(path.join(src, r))} (not a reel file name)`); continue; }
      plan.push({ src: path.join(src, r), dest: path.join(brandDir, folderPath(rc, r)), c: rc });
    }
    continue;
  }
  plan.push({ src, dest: path.join(brandDir, folderPath(c, name)), c });
}

// 2. Move
const conflicts = [];
const moved = [];
const replaced = [];
for (const { src, dest, c } of plan) {
  if (fs.existsSync(dest)) {
    if (same(src, dest)) { log('drop duplicate', src, dest); if (!dry) remove(src); continue; }
    if (fs.statSync(src).isDirectory()) { mergeDir(src, dest); continue; }
    if (!replace(src, dest)) continue;
    moved.push({ dest, c });
    continue;
  }
  log('move', src, dest);
  if (!dry) { fs.mkdirSync(path.dirname(dest), { recursive: true }); move(src, dest); }
  moved.push({ dest, c });
}
if (!dry && isRoot && fs.existsSync(path.join(from, 'reels')) && !fs.readdirSync(path.join(from, 'reels')).length) fs.rmdirSync(path.join(from, 'reels'));

// 3. Rewrite media URLs in every deck now in the folder layout (also fixes decks moved earlier).
let rewrites = 0;
for (const file of walk(path.join(brandDir, 'posts')).concat(walk(path.join(brandDir, 'templates'))).filter((f) => f.endsWith('.html'))) {
  const html = read(file);
  const owner = relRoot(file).split('/').slice(2, 4); // ['posts', '<id>'] or ['templates', '<name>']
  const c = owner[0] === 'templates' ? { type: 'template', template: owner[1] } : { type: 'deck', postId: owner[1] };
  const oldDir = flatAssetsDir(c);
  const newDir = `${brandUrl}/${owner.join('/')}/assets`;
  // Any origin or path prefix ending in /<old>.assets/ (covers the pre-rename palette-handoffs URLs too).
  const re = new RegExp(`https?://[^"'()\\s]*?/${escapeRe(oldDir)}/`, 'g');
  const next = html.replace(re, `${newDir}/`);
  const n = (html.match(re) || []).length;
  if (n) { rewrites += n; log(`rewrite ${n} URL(s) in`, file); if (!dry) fs.writeFileSync(file, next); }
}

// 4. Report
console.log(`\n${dry ? 'Plan' : 'Done'}: ${moved.length} moved (${replaced.length} replacing an older copy), ${rewrites} URL(s) rewritten, ${conflicts.length} conflict(s), ${skipped.length} left in place.`);
for (const s of skipped) console.log(`  left: ${s}`);
for (const s of conflicts) console.log(`  conflict: ${s}`);
if (conflicts.length) process.exit(1);

// ---------------------------------------------------------------------------

function mergeDir(src, dest) {
  for (const f of walk(src)) {
    const to = path.join(dest, path.relative(src, f));
    if (fs.existsSync(to)) {
      if (same(f, to)) { if (!dry) remove(f); continue; }
      replace(f, to);
      continue;
    }
    log('move', f, to);
    if (!dry) { fs.mkdirSync(path.dirname(to), { recursive: true }); move(f, to); }
  }
  if (!dry) pruneEmpty(src);
}
function replace(src, dest) {
  if (keep) { conflicts.push(`${relRoot(src)} -> ${relRoot(dest)} (destination differs)`); return false; }
  log('replace', src, dest);
  replaced.push(dest);
  if (!dry) { remove(dest); move(src, dest); }
  return true;
}
function move(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (isTracked(src)) git(['mv', '-k', relRoot(src), relRoot(dest)]);
  if (fs.existsSync(src)) fs.renameSync(src, dest); // untracked, or git mv -k declined
}
function remove(p) { if (isTracked(p)) git(['rm', '-r', '-q', relRoot(p)]); fs.rmSync(p, { recursive: true, force: true }); }
function isTracked(p) { const r = relRoot(p); return tracked.has(r) || [...tracked].some((t) => t.startsWith(r + '/')); }
function same(a, b) {
  const sa = fs.statSync(a), sb = fs.statSync(b);
  if (sa.isDirectory() || sb.isDirectory()) return false;
  return sa.size === sb.size && fs.readFileSync(a).equals(fs.readFileSync(b));
}
function pruneEmpty(d) { for (const e of fs.readdirSync(d)) { const p = path.join(d, e); if (fs.statSync(p).isDirectory()) pruneEmpty(p); } if (!fs.readdirSync(d).length) fs.rmdirSync(d); }
function walk(d) { return fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : []; }
function log(what, a, b) { console.log(`${dry ? '[dry] ' : ''}${what} ${relRoot(a)}${b ? ` -> ${relRoot(b)}` : ''}`); }
function git(a) { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }); }
function read(p) { return fs.readFileSync(p, 'utf8'); }
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function die(msg) { console.error(`error: ${msg}`); process.exit(1); }
