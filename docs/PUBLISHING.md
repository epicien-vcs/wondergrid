# Publishing content to Wondergrid

Instructions for whatever generates and publishes posts (person or agent). The site rebuilds from `main` on every push.

## Where files go

One folder per brand, one folder per post:

```
brands/<brand>/
  brand.json
  posts/<series>-<NNN>/            e.g. posts/see-the-world-009/
    feed.html                      main deck (carousel or single; a 9:16 feed.html is treated as a story post)
    story.html                     9:16 story version
    whatsapp.html                  1:1 chat share
    cover.html                     cover page
    end.html                       end card
    reel-cover.html                reel cover page
    reel.mp4 | reel-hook.mp4 | reel-meal.mp4   video (reel-hook: short cut, reel-meal: long cut)
    reel.poster.png | reel-hook.poster.png | reel-meal.poster.png
    assets/                        images the decks load
    post.json                      optional metadata: title, status, planned time, captions, alt text (below)
  templates/<name>/
    template.html
    assets/
```

Rules:

- `<series>` is lowercase words joined by `-`; `<NNN>` is a three-digit sequence number. The folder name is the post id.
- Only the file names above are recognised. Anything else is reported as unclassified and fails the build check.
- Each deck page is a `<section data-document-role="page">` with its pixel size in the inline style (`width:1080px;height:1350px`).
- Media inside a deck use absolute URLs into the post's own assets folder:
  `https://epicien-vcs.github.io/wondergrid/brands/<brand>/posts/<post-id>/assets/<file>`
- Canva import URL of a deck: `https://epicien-vcs.github.io/wondergrid/brands/<brand>/posts/<post-id>/<kind>.html`

## post.json

Optional, one per post folder. Every field is optional; unknown fields are warned about and ignored.

```json
{
  "title": "Capek bukan satu-satunya kata",
  "status": "review",
  "scheduled_at": "2026-12-20T09:00:00+07:00",
  "caption": "Feed caption…\n\n#lapisanwarna #palette",
  "captions": { "reel-hook": "Shorter reel caption…", "whatsapp": "Chat text…" },
  "alt": ["Alt text for page 1", "Alt text for page 2"],
  "audio": "Original audio",
  "link": "https://example.com/article",
  "notes": "For reviewers; never published"
}
```

| Field | Rule |
|---|---|
| `title` | Working title, shown instead of the post id |
| `status` | `draft`, `review`, `approved`, `scheduled` or `published` |
| `scheduled_at` | ISO 8601 with a UTC offset; shown at that offset (write it in the brand's own time zone) |
| `caption` | Default caption for every rendition |
| `captions` | Per-rendition override, keyed by file kind: `feed`, `story`, `whatsapp`, `cover`, `end`, `reel-cover`, `reel`, `reel-hook`, `reel-meal` |
| `alt` | Alt text for the feed deck, one string per page |
| `audio` | Reel audio line |
| `link` | Story link sticker (http/https) |
| `notes` | Review notes; shown in the Previewer only |

The build fails (`--strict`) on invalid JSON or invalid values (unknown status, a time without offset, a non-URL link, an unknown `captions` key). It warns on: captions over 2200 characters or 30 hashtags, an `alt` count that differs from the feed deck's pages, `status: scheduled` without `scheduled_at`, `link` on a post without a story, and `captions` for a kind the post doesn't have.

Captions edited in the Previewer stay in that browser. "Copy post.json" in the Previewer gives the file with those edits merged in, to publish back.

## How to publish

- **Videos go through Git LFS.** `.gitattributes` sends `*.mp4`, `*.mov` and `*.webm` to LFS, so the publishing machine needs `git-lfs` installed (Git for Windows includes it; elsewhere install it, then run `git lfs install` once). Check with `git lfs ls-files` after committing: every video should be listed. A video committed without LFS still works on the site, but the build warns and it stays in history at full size; fix it with `git add --renormalize . && git commit`.

- Write or replace files inside the post folders you are publishing. Republishing a post means overwriting its files.
- Do not delete or mirror over folders you did not publish in this run. (An earlier publish mirrored a partial local `reels/` folder and deleted other posts' reels.)
- Do not write a root `index.html` or any listing page; the site makes its own.
- Commit message: `publish <brand> <post-id>[, <post-id>...] <YYYY-MM-DD>`.

## Old flat layout

A publish in the old layout (`<post-id>[.<variant>].html`, `<post-id>.post.json`, `<post-id>.assets/`, `reels/...` at the repo root) still appears on the site: the build reads it, prefers it over the folder copy, and warns. Move it into place with:

```
node scripts/tidy.mjs --brand palette            # --dry-run to preview, --keep to refuse replacing changed files
```

Old flat URLs for Palette decks (e.g. `/see-the-world-009.html`) keep serving a copy of the deck (`flat_aliases_at` in `brand.json`), so import links handed out earlier still work.

## Adding a brand

Create `brands/<brand>/brand.json`:

```json
{ "id": "<brand>", "name": "Display Name", "handle": "handle", "bio": "", "avatar": null, "color": "#7E9070", "series": {} }
```

`id` must equal the folder name. `avatar` is a path inside the brand folder (e.g. `"avatar.png"`). `series` can set labels: `{ "see-the-world": { "label": "See the World" } }`.
