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
    reel.mp4 | reel-hook.mp4       video
    reel.poster.png | reel-hook.poster.png
    assets/                        images the decks load
    post.json                      optional metadata (reserved: caption, scheduled_at, status)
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

## How to publish

- Write or replace files inside the post folders you are publishing. Republishing a post means overwriting its files.
- Do not delete or mirror over folders you did not publish in this run. (An earlier publish mirrored a partial local `reels/` folder and deleted other posts' reels.)
- Do not write a root `index.html` or any listing page; the site makes its own.
- Commit message: `publish <brand> <post-id>[, <post-id>...] <YYYY-MM-DD>`.

## Old flat layout

A publish in the old layout (`<post-id>[.<variant>].html`, `<post-id>.assets/`, `reels/...` at the repo root) still appears on the site: the build reads it, prefers it over the folder copy, and warns. Move it into place with:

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
