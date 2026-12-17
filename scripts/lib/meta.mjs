// post.json: optional per-post metadata written by the generator. Format: docs/PUBLISHING.md.
//
// {
//   "title": "Short working title",
//   "status": "draft" | "review" | "approved" | "scheduled" | "published",
//   "scheduled_at": "2026-12-20T09:00:00+07:00",     ISO 8601 with a UTC offset
//   "caption": "Feed caption…",
//   "captions": { "reel": "…", "story": "…" },        per-rendition override (rendition or video kind)
//   "alt": ["Page 1 alt text", "…"],                  one per feed page
//   "audio": "Original audio",                       reel audio line
//   "link": "https://…",                              story link sticker
//   "notes": "For reviewers; never published"
// }

import { DECK_KINDS, VIDEO_KINDS } from './layout.mjs';

export const STATUSES = ['draft', 'review', 'approved', 'scheduled', 'published'];
export const CAPTION_MAX = 2200;
export const HASHTAG_MAX = 30;
const KEYS = ['title', 'status', 'scheduled_at', 'caption', 'captions', 'alt', 'audio', 'link', 'notes'];
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Returns { meta, errors, warnings }. `meta` keeps only valid fields.
export function checkMeta(raw, { feedPages = 0, kinds = [] } = {}) {
  const errors = [], warnings = [], meta = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { meta: null, errors: ['must be a JSON object'], warnings };
  const str = (k) => {
    if (raw[k] == null) return;
    if (typeof raw[k] !== 'string') return errors.push(`${k} must be a string`);
    if (raw[k].trim()) meta[k] = raw[k];
  };

  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) warnings.push(`unknown field "${k}"`);
  str('title'); str('audio'); str('notes'); str('caption');

  if (raw.status != null) {
    if (STATUSES.includes(raw.status)) meta.status = raw.status;
    else errors.push(`status must be one of ${STATUSES.join(', ')}`);
  }
  if (raw.scheduled_at != null) {
    if (typeof raw.scheduled_at === 'string' && ISO_RE.test(raw.scheduled_at) && !Number.isNaN(Date.parse(raw.scheduled_at))) meta.scheduled_at = raw.scheduled_at;
    else errors.push('scheduled_at must be ISO 8601 with a UTC offset, e.g. 2026-12-20T09:00:00+07:00');
  }
  if (meta.status === 'scheduled' && !meta.scheduled_at) warnings.push('status is "scheduled" but scheduled_at is missing');
  if (raw.link != null) {
    if (typeof raw.link === 'string' && /^https?:\/\/\S+$/.test(raw.link)) meta.link = raw.link;
    else errors.push('link must be an http(s) URL');
  }
  if (raw.captions != null) {
    if (typeof raw.captions !== 'object' || Array.isArray(raw.captions)) errors.push('captions must be an object of { kind: caption }');
    else {
      meta.captions = {};
      for (const [k, v] of Object.entries(raw.captions)) {
        if (![...DECK_KINDS, ...VIDEO_KINDS].includes(k)) { errors.push(`captions.${k}: not a rendition kind`); continue; }
        if (typeof v !== 'string') { errors.push(`captions.${k} must be a string`); continue; }
        if (!kinds.includes(k)) warnings.push(`captions.${k}: this post has no "${k}" file`);
        meta.captions[k] = v;
      }
      if (!Object.keys(meta.captions).length) delete meta.captions;
    }
  }
  if (raw.alt != null) {
    if (!Array.isArray(raw.alt) || raw.alt.some((a) => typeof a !== 'string')) errors.push('alt must be an array of strings');
    else {
      meta.alt = raw.alt;
      if (feedPages && raw.alt.length !== feedPages) warnings.push(`alt has ${raw.alt.length} entries; the feed deck has ${feedPages} pages`);
    }
  }
  for (const [k, text] of [['caption', meta.caption], ...Object.entries(meta.captions || {}).map(([k, v]) => [`captions.${k}`, v])]) {
    if (!text) continue;
    if (text.length > CAPTION_MAX) warnings.push(`${k} is ${text.length} characters (limit ${CAPTION_MAX})`);
    const tags = (text.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    if (tags > HASHTAG_MAX) warnings.push(`${k} has ${tags} hashtags (limit ${HASHTAG_MAX})`);
  }
  if (meta.link && !kinds.includes('story')) warnings.push('link is for the story sticker; this post has no story file');
  const ordered = Object.fromEntries(KEYS.filter((k) => k in meta).map((k) => [k, meta[k]]));
  return { meta: Object.keys(ordered).length ? ordered : null, errors, warnings };
}
