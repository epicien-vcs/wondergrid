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

Variants: none = feed, `story`, `whatsapp`, `cover`, `end`, `reel-hook.cover`. Format (4:5, 9:16, 1:1) is read from page size, not the filename.

## Manifest

```
node scripts/build-manifest.mjs                 # writes data/
node scripts/build-manifest.mjs --site _site    # also assembles the deployable site
node scripts/build-manifest.mjs --strict        # fail on files that match no rule
```

Model: brand > series > post (`carousel` | `single` | `story` | `reel`) > rendition > page. `data/` and `_site/` are build output and are not committed.

## Deploy

`.github/workflows/pages.yml` builds the manifest on every push to `main` and deploys `_site` to GitHub Pages. Pull requests only build. Requires Settings > Pages > Source = GitHub Actions.
