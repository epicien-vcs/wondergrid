# Wondergrid

Static previewer for generated social content (carousels, stories, reels) before it is imported into Canva. Multi-brand.

## Layout

| Path | Role |
|---|---|
| `wondergrid.json` | Site name, tagline, public base URL (used for Canva import URLs) |
| `brands/<id>/brand.json` | Brand: name, handle, bio, avatar, colour, series labels, `legacy_dir`, `flat_aliases_at` |
| `brands/<id>/posts/<series>-<NNN>/` | One post: `feed.html`, `story.html`, `whatsapp.html`, `cover.html`, `end.html`, `reel-cover.html`, `reel.mp4` / `reel-hook.mp4` / `reel-meal.mp4` + `.poster.png`, `assets/`, optional `post.json` |
| `brands/<id>/templates/<name>/` | `template.html` + `assets/`; not shown as posts |
| `scripts/lib/layout.mjs` | The file-naming rules (folder and old flat layout) |
| `scripts/lib/meta.mjs` | `post.json` checks (format in `docs/PUBLISHING.md`) |
| `scripts/build-manifest.mjs` | Builds `data/brands.json` and `data/<id>.manifest.json`, and the site |
| `scripts/tidy.mjs` | Moves old flat generator output into the folder layout |
| `scripts/build-thumbs.mjs` | Renders page thumbnails into the assembled site (needs Playwright) |
| `app/` | Site pages: `home.html` (brand list, becomes `/index.html`), `profile.html` (each `/<brand>/`), `preview.html` (each `/<brand>/p/`), shared JS/CSS |
| `docs/PUBLISHING.md` | Where and how the generator must write files |

Each deck page is a `<section data-document-role="page">`. Format (4:5, 9:16, 1:1) is read from page size, not the file name.

## Manifest

```
node scripts/build-manifest.mjs                 # writes data/
node scripts/build-manifest.mjs --site _site    # also assembles the deployable site
node scripts/build-manifest.mjs --strict        # fail on files that match no rule
node scripts/tidy.mjs --brand palette            # move flat files into brands/palette/ (--dry-run, --keep)
node scripts/build-thumbs.mjs --site _site       # pre-render thumbnails into _site/thumbs (after --site)
```

## Thumbnails

`build-thumbs.mjs` renders every page of every deck and template, and every reel poster, to a 640 px wide JPEG in `_site/thumbs/`, and adds the paths to `_site/data/<brand>.manifest.json` (`rendition.thumbs[i]`, `template.thumbs[i]`, `video.poster_thumb`, `post.cover.thumb`). They are build output, not committed.

- File names hash the deck, the post's assets and the render settings, so only changed pages re-render. `--cache <dir>` (CI: `.thumbs-cache`, kept with `actions/cache`) holds them between builds; unused ones are pruned.
- Requests to the site's own URL are answered from the repo, so a new post's images render before it is deployed.
- The grid, brand cards, Previewer page strip and page sheet use thumbnails; the phone view keeps the live deck. Without thumbnails (a local build that skipped this step, or a page that failed to render) everything falls back to live iframes.
- Options: `--width` (default 640), `--quality` (default 80). Bump `VERSION` in the script to re-render everything.

Model: brand > series > post (`carousel` | `single` | `story` | `reel`) > rendition > page. `data/` and `_site/` are build output and are not committed.

## Pages

- `/` lists brands from `data/brands.json`.
- `/<brand>/` is the profile: header and counts, series as highlights (click to filter), tabs for Posts / Reels / Stories / Templates, sort (newest, oldest, series) and grid tile ratio (3:4, 1:1, 4:5).
- Tiles show the pre-rendered thumbnail of page 1 (reels: the poster), or the live deck if there is none.
- With `post.json` files: status and planned-time pills on tiles, a status filter, a "Planned" sort, and status counts in the header.
- Clicking a tile opens the Previewer.
- `/<brand>/p/#id=<post>` is the Previewer. Each rendition shows in the surface it is made for, inside a phone frame:

  | Rendition | Surface |
  |---|---|
  | feed (4:5, 1:1) | Feed post: header, swipeable carousel with counter and dots, actions, caption from `post.json`, folded at 125 characters |
  | story, or a 9:16 feed file | Story: progress bars, tap zones, 5 s auto-advance, reply bar |
  | reel video | Reel: muted autoplay (tap to unmute), action column, caption and audio line |
  | cover, end, reel-cover | The page alone, with the 3:4 profile-grid crop as its guide |
  | whatsapp | Image message in a chat |

  Also: an "All pages" sheet, safe-zone guides (story and reel UI overlap, grid crop), dark app chrome, a page strip, per-rendition Canva import URL copy, newer/older post navigation, and a caption editor with character, hashtag and fold counts. The caption starts from `post.json`; edits stay in the browser (localStorage), can be reset, and "Copy post.json" exports them. The panel also shows title, status, planned time, notes, story link and per-page alt text.

  Hash parameters: `id`, `s` (rendition kind), `page` (1-based), `view=pages`, `safe=1`, `dark=1`. Keys: arrows page, J/K older/newer post, S safe zones, V view, D dark, Space pause story, Esc back to the grid.

  Safe-zone sizes are working guides (story top 14% / bottom 20%; reel top 14% / bottom 35% / right action column), not platform-guaranteed values.

Profile state lives in the URL hash, e.g. `/palette/#tab=reels&series=see-the-world`.

Local preview:

```
node scripts/build-manifest.mjs --site _site && node scripts/build-thumbs.mjs --site _site && python3 -m http.server -d _site 8000
```

Open http://localhost:8000/. Opening the files directly from disk does not work (the pages fetch JSON and read the deck iframes).

## Videos

`*.mp4`, `*.mov` and `*.webm` are stored with Git LFS (`.gitattributes`). Clone with `git-lfs` installed, or run `git lfs pull`; without it the build reports each video as an LFS pointer. Videos committed before the switch stay in history as plain blobs (about 24 MB); history was not rewritten.

## Deploy

`.github/workflows/pages.yml` builds the manifest on every push to `main` and deploys `_site` to GitHub Pages. Pull requests only build. Requires Settings > Pages > Source = GitHub Actions. The workflow caches LFS objects between runs (LFS bandwidth is metered) and warns about videos committed without LFS.
