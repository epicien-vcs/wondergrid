# Wondergrid

Static previewer for generated social content (carousels, stories, reels) before it is imported into Canva. Multi-brand.

## Layout

| Path | Role |
|---|---|
| `wondergrid.json` | Site name, tagline, public base URL (used for Canva import URLs) |
| `brands/<id>.json` | One per brand: name, handle, bio, avatar, `dir` (where its content lives), series labels |
| `<dir>/<series>-<NNN>[.<variant>].html` | Deck files; each `<section data-document-role="page">` is one page |
| `<dir>/<series>-<NNN>.assets/` | Images a post uses |
| `<dir>/reels/<series>-<NNN>[.reel-hook].mp4` (+ `.cover.png`) | Reel video and poster |
| `<dir>/tpl-*.html` | Templates; not shown as posts |
| `scripts/build-manifest.mjs` | Builds `data/brands.json` and `data/<id>.manifest.json` |
| `app/` | Site pages: `home.html` (brand list, becomes `/index.html`), `profile.html` (template for each `/<brand>/`), shared JS/CSS |

Variants: none = feed, `story`, `whatsapp`, `cover`, `end`, `reel-hook.cover`. Format (4:5, 9:16, 1:1) is read from page size, not the filename.

## Manifest

```
node scripts/build-manifest.mjs                 # writes data/
node scripts/build-manifest.mjs --site _site    # also assembles the deployable site
node scripts/build-manifest.mjs --strict        # fail on files that match no rule
```

Model: brand > series > post (`carousel` | `single` | `story` | `reel`) > rendition > page. `data/` and `_site/` are build output and are not committed.

## Pages

- `/` lists brands from `data/brands.json`.
- `/<brand>/` is the profile: header and counts, series as highlights (click to filter), tabs for Posts / Reels / Stories / Templates, sort (newest, oldest, series) and grid tile ratio (3:4, 1:1, 4:5).
- Tiles render page 1 of the deck live in a scaled iframe; reels use their poster PNG.
- Clicking a tile opens a quick look (`#post=<id>`, shareable): page-by-page view of each rendition, the video, and Canva import URLs to copy.

Brand page state lives in the URL hash, e.g. `/palette/#tab=reels&series=see-the-world`.

Local preview:

```
node scripts/build-manifest.mjs --site _site && python3 -m http.server -d _site 8000
```

Open http://localhost:8000/. Opening the files directly from disk does not work (the pages fetch JSON and read the deck iframes).

## Deploy

`.github/workflows/pages.yml` builds the manifest on every push to `main` and deploys `_site` to GitHub Pages. Pull requests only build. Requires Settings > Pages > Source = GitHub Actions.
