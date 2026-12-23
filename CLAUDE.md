# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Overview

This is a full-stack portfolio site with four Docker services:

- **`client/`** - Next.js 15 (React 19, Tailwind CSS v4) frontend, port 3000
- **`server/`** - Express.js API server, port 3001
- **`worker/`** - Background Node.js process: converts non-JPEG photos (RAW, HEIC, PNG, WebP, TIFF, AVIF) to JPEG and generates thumbnail/display derivatives for every photo
- **`db`** - PostgreSQL 15 (managed by Docker Compose, no local directory)

All services are orchestrated via `docker-compose.yml` in the repo root.

### How the pieces connect

1. The client fetches data from the API at `NEXT_PUBLIC_API_URL` (baked in at build time as a Next.js env var).
2. The server serves REST endpoints under `/api/*` and static uploads from `/uploads/*`.
3. The worker polls the database every `WORKER_POLL_MS` ms and runs two jobs:
   - **Conversion** — photos with `image_url IS NULL` (non-JPEG not yet converted) are converted to JPEG:
     - **RAW** — the camera's embedded full-size JPEG (`JpgFromRaw`/`PreviewImage` via `exiftool-vendored`), kept byte-for-byte with the RAW's `Orientation` tag copied onto it. When the preview is under 2048px (phone DNGs), LibRaw's `dcraw_emu` decodes the sensor data instead.
     - **HEIC/HEIF** — libheif's `heif-dec`. sharp's prebuilt libvips has no HEVC decoder, so it cannot read iPhone HEICs itself (it reports `compression: hevc` in metadata, then fails to decode). libheif applies the file's rotation while decoding, so the JPEG is written without re-rotating.
     - **PNG/WebP/TIFF/AVIF** — sharp, flattening transparency onto white.
     - A file that fails is flagged `conversion_failed` so it cannot block the queue (the query is `LIMIT`ed and oldest-first); clearing the flag re-queues it. The source is deleted after a successful conversion unless `KEEP_RAW=true`.
   - **Derivatives** — photos with `thumb_url IS NULL` get a 640px `__thumb.webp` and a 2048px `__display.webp` written next to the original (`worker/derivatives.js`). A photo that fails is flagged `derivatives_failed` so it does not stall the queue; clearing that column re-queues it.
4. The server and worker share the `server_uploads` Docker volume.
5. The database schema is created/migrated automatically by `initDb()` in `server/index.js` on startup — there is no separate migration tool.

### Admin authentication

- Login endpoint: `POST /api/admin/login` with `{ secret }` matching `ADMIN_SECRET_KEY` env var
- Returns a JWT (2h expiry) signed with `JWT_SECRET`
- Admin pages store the token in `localStorage` as `admin_jwt`
- Protected API routes use the `requireAdmin` middleware which validates the Bearer token
- Client-side admin calls go through `adminFetch()` in `client/src/app/(site)/admin/useAdminAuth.js`, which clears the token and redirects to `/hiddenlogin?expired=1` on a 401/403 rather than failing silently

### Key API routes

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/projects` | public |
| POST | `/api/projects` | admin |
| PUT | `/api/projects/:id` | admin |
| DELETE | `/api/projects/:id` | admin |
| GET | `/api/blogs` | public |
| POST | `/api/blogs` | admin |
| PUT | `/api/blogs/:id` | admin |
| DELETE | `/api/blogs/:id` | admin |
| PUT | `/api/projects/:id/images/order` | admin (`{ images: [url, ...] }`, must be the current set; 409 if stale) |
| PUT | `/api/blogs/:id/images/order` | admin (same; does not touch the post's date) |
| GET | `/api/photos` | public |
| POST | `/api/photos` | admin |
| PUT | `/api/photos/:id` | admin (`title`, `caption`, `field_bird`: missing = unchanged, `''`/null = clear) |
| DELETE | `/api/photos/:id` | admin |
| POST | `/api/admin/login` | public (rate-limited) |
| PUT | `/api/photos/group/:groupId` | admin (updates title/caption for the whole set) |
| DELETE | `/api/photos/group/:groupId` | admin |
| GET | `/api/content` | public |
| PUT | `/api/content` | admin (partial map of known keys) |
| DELETE | `/api/content/:key` | admin (restore one key to its default) |
| GET | `/api/field-trip/prints` | public (one entry per bird with a print, in bird order) |
| GET | `/api/books` | public (Kobo export from `uploads/books/`; `Cache-Control: public, max-age=300`) |

### Database tables

- `projects` - portfolio projects, with `project_images` for multi-image support. `summary` (optional, ≤600 chars) is the recruiter blurb on `/cv`, which falls back to the description's opening sentences (`client/src/lib/summary.js`) when blank; `show_on_cv` (default true) leaves a project off `/cv`. `PUT` treats a missing `summary` key as unchanged and an empty string as "clear it". For the field-trip home page, `field_bird` (null or one of the seven bird keys, see below) is the bird that carries the project, and `highlights` (optional, ≤600 chars, newline-separated short lines; the scene shows the first 3) uses the same missing/empty semantics as `summary`. Lines are trimmed and blank ones dropped on save
- `blogs` - blog posts, with `blog_images` for multi-image support. `PUT /api/blogs/:id` stamps `date = NOW()`, so an edit moves the post to the top; the admin only sends it when the title or text changed
- Image order is `position` in `project_images`/`blog_images`; the first image is the cover and is mirrored into the parent's `image_url`
- `photos` - photo gallery; `image_url IS NULL` means conversion is pending (or failed, if `conversion_failed`); `thumb_url IS NULL` means derivatives are pending; `storage_key` is the relative path within `/uploads/`; `upload_group_id` groups photos uploaded together; `field_bird` makes the photo that bird's "print" on the field-trip home page. `GET /api/photos` also returns `photo_ids` and `field_birds` per group, aligned with `image_urls`, which the admin uses to pick a print
- Field-trip birds: the keys are `rwbl` (Red-winged Blackbird), `baea` (Bald Eagle), `hard` (Harlequin Duck), `amro` (American Robin), `nomo` (Northern Mockingbird), `sosp` (Song Sparrow), `cago` (Canada Goose), defined in `server/fieldTrip.js` (`FIELD_BIRDS`). Only `baea`, `hard`, `amro` and `nomo` can carry a project (`PROJECT_BIRDS`): the blackbird shows About, the sparrow Contact and the geese Writing, so a project on them would never appear and mirrored for the admin in `client/src/app/(site)/admin/fieldBirds.js`. Any other value is a 400. A bird carries at most one project and has at most one print: setting a bird clears it from every other project (or photo) in the same transaction, and partial unique indexes (`projects_field_bird_key`, `photos_field_bird_key`) back that up. Set them from Admin → Projects ("Field trip bird") and Admin → Photos (Edit a set, then the select under a photo)
- `site_content` - editable site copy as `key`/`value` rows. Defaults live in `CONTENT_DEFAULTS` in `server/index.js` and are mirrored in `client/src/lib/content.js` (which also defines the admin editor's field groups). Keys are seeded on startup with `ON CONFLICT DO NOTHING`, so edits are never overwritten. Only keys in `CONTENT_DEFAULTS` are accepted by the API.
- `page_views` - analytics rows behind the admin overview

## Development Commands

### Running locally (Docker)

```bash
# Copy and configure env vars first
cp .env.example .env  # or create .env manually (see README)

# The two volumes are declared external (they predate compose's labels on
# rk-minipc), so a fresh machine creates them once:
docker volume create portfolio-site_postgres_data
docker volume create portfolio-site_server_uploads

# Build and start all services (--pull picks up base-image fixes)
docker compose build --pull && docker compose up -d

# View logs
docker-compose logs -f server
docker-compose logs -f client
docker-compose logs -f photo-worker

# Stop everything
docker-compose down
```

### Client (Next.js) — without Docker

```bash
cd client
npm install
npm run dev      # dev server with Turbopack on port 3000
npm run build    # production build
npm run lint     # ESLint
```

The Docker build runs `client/scripts/build.sh` instead of `npm run build`:
the same `next build`, retried up to four times when (and only when) next/font
failed to download a Google font. Google now and then answers a variable font
(Jost and Nunito Sans have been seen) with a `fonts.gstatic.com/l/font?kit=...`
URL that has no file extension, and Next 15's loader throws "Cannot read
properties of null (reading '1')" on it; asking again gets the normal file.
Next 16 handles those URLs, so the retry can go with that upgrade. Self-hosting
the same faces from `@fontsource` packages was tried and rejected: those files
carry TrueType hinting that Google strips (so they are larger, and render
differently where hinting is applied, e.g. Windows), and fontsource's static
instances of the variable spine fonts do not match the variable fonts'
outlines.

### Server (Express) — without Docker

```bash
cd server
npm ci
npm test         # node:test, no database needed (server/test/)
node index.js    # starts on port 3001; requires DB env vars
```

### Images

All three Dockerfiles install with `npm ci` (so the image matches the
lockfile, which therefore must stay in sync with `package.json`), run
`apk upgrade`, and then delete npm, npx, corepack and yarn from the runtime
image: nothing runs them there, and npm's bundled dependencies are what image
scanners flag. The client starts with `node node_modules/next/dist/bin/next
start` for the same reason. Do not add a runtime `npm` call. The worker's
Dockerfile refuses LibRaw below 0.22.2 and perl below 5.42.3, the first
releases without known code-execution bugs on crafted files.

## Dependency updates

`server/package.json` pins `qs` to `^6.16.0` through an `overrides` block.
Express 4 pulls `qs` transitively via `body-parser` and declares `~6.15.1`,
which leaves it on a version carrying two moderate advisories. `npm audit fix`
offers only Express 5 for this — a breaking framework upgrade out of proportion
to a transitive patch — so the override exists to stay on Express 4. Do not run
`npm audit fix --force` here without deciding to take the Express 5 migration on
purpose, and keep the override when bumping Express within 4.x.

The server sets `trust proxy` to the hop count `1` (Cloudflare's tunnel is the
one proxy in front of it), so `req.ip` is the address Cloudflare appended to
`X-Forwarded-For`. Keep it a hop count: a subnet string, especially one written
in IPv4-mapped IPv6 form, is the configuration behind GHSA-jqcg-44mw-7w3h and
would let any client choose its own `req.ip`, defeating the rate limits.

The worker calls `sharp.block()` on the SVG loader (`worker/derivatives.js`).
sharp chooses a decoder from file contents rather than the extension, so
without it an SVG renamed `.png` would reach librsvg. Nothing on the site needs
SVG decoding; leave the block in place.

## Environment Variables

A `.env` file in the repo root is required for Docker Compose. Minimum required:

```env
NEXT_PUBLIC_API_URL=http://localhost:3001/api
NEXT_PUBLIC_APP_URL=http://localhost:3000
API_SERVER_URL=http://localhost:3001
ADMIN_SECRET_KEY=<your-secret>
JWT_SECRET=<your-jwt-secret>
REVALIDATE_SECRET=<openssl rand -hex 32>
PORTFOLIO_DB_USER=myuser
PORTFOLIO_DB_PASSWORD=<openssl rand -hex 32>
PORTFOLIO_DB_NAME=portfolio_db
```

`PORTFOLIO_DB_PASSWORD` has no default: compose refuses to start without it.
Postgres reads `POSTGRES_PASSWORD` only when it initialises an empty data
volume, so on an existing database the value in `.env` must match the role's
real password; changing `.env` alone breaks the server and worker.

### Rotating the database password

On rk-minipc, from the deploy directory (`~/github/portfolio-site`), as rkadmin
(no sudo; the account is in the docker group):

```bash
cd ~/github/portfolio-site
NEWPW=$(openssl rand -hex 32)      # hex: nothing to quote or escape
# 1. Change the role's password. psql connects over the container's local
#    socket (trusted), and the heredoc keeps the value off the process list.
docker exec -i portfolio-postgres-db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<SQL
ALTER ROLE CURRENT_USER PASSWORD '$NEWPW';
SQL
# 2. Store it in .env (replace the line, or add it if missing)
if grep -q '^PORTFOLIO_DB_PASSWORD=' .env; then
  sed -i "s|^PORTFOLIO_DB_PASSWORD=.*|PORTFOLIO_DB_PASSWORD=$NEWPW|" .env
else
  printf 'PORTFOLIO_DB_PASSWORD=%s\n' "$NEWPW" >> .env
fi
chmod 600 .env; unset NEWPW
# 3. Recreate everything that reads it (db only gets the new env; its data and
#    password are already updated). New DB connections fail between 1 and 3.
docker compose up -d --no-build db server photo-worker
# 4. Check
docker compose ps
docker logs --since 2m portfolio-api-server 2>&1 | grep -i 'password authentication' || echo 'no auth errors'
docker logs --since 2m portfolio-photo-worker 2>&1 | grep -i 'password authentication' || echo 'no auth errors'
curl -s -o /dev/null -w '%{http_code}\n' https://api.rogerkutyna.com/api/projects   # 200
```

To roll back, repeat with the old value. Backups taken with `docker exec ...
pg_dump` use the local socket and are unaffected.

`NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` are baked into the client Docker image as build args — changing them requires a full image rebuild (`docker-compose up --build`).

## Images

Photos are served in three sizes and the client picks deliberately:

| Size | File | Used by |
|------|------|---------|
| ~640px WebP | `<name>__thumb.webp` | gallery cards, carousel thumbnail strip |
| ~2048px WebP | `<name>__display.webp` | the large carousel image |
| original JPEG | `<name>.jpg` | the explicit "Download full resolution" link only |

`GET /api/photos` returns `thumb_urls`, `display_urls`, `image_urls` and `image_bytes` per group, each falling back to the original when a derivative is not ready. Helpers live in `client/src/lib/photos.js`. `/uploads/*` is served `immutable, max-age=1y` because upload filenames are unique per upload (`resume.pdf` and `books/*.json` are the exceptions and get a 5-minute TTL; book covers are rewritten in place but their URLs carry `?v=<mtime>`).

Originals average ~10 MB; thumbnails average ~29 KB. Rendering originals directly is what made the gallery unusable — do not point a grid or thumbnail strip at `image_urls`.

## Client Page Structure

Pages live in three places under `client/src/app/`:

- `(home)/` — the home page `/`, the "field trip": a first-person 3D salt marsh (three.js, installed from npm) where visitors photograph birds to read about Roger's work, with a 3D notice board of projects and posts and a little free library of recently read Kobo books. `FieldTrip.js` server-renders all the readable markup (intro, board sheet with notes and books, text version), so crawlers, link previews and visitors without WebGL get the content; `engine/main.js` starts after hydration, builds the scene and drives that markup directly (React never re-renders it), and `engine/library.js` builds the book box. `SiteMenu.js` is the menu bar along the top (links to the other public pages, plus Sound and Text version); it stays usable over the intro. `/motorcycles/` in it, and in the classic header, is a separate site: its own container on rk-minipc, routed by a path rule in the Cloudflare tunnel, so link to it with a plain `<a>` (next/link would 404) and expect a 404 locally. The engine imports three.js only through `engine/three.js`, which re-exports the classes it uses so the bundle tree-shakes (523 KB instead of 689 KB raw); a new `THREE.X` must be added there or it is undefined at runtime. The engine renders adaptively: a frame-time governor steps the resolution (then MSAA) down only on machines that cannot hold ~40 fps, canvases larger than 4K render at ~1.5x, and rendering pauses while the text version, board sheet or journal covers the scene or the tab is hidden. Data is shaped on the server in `client/src/lib/fieldtrip.js`. `fieldtrip.css` scopes every rule under `.ft`; fonts come from `(home)/fonts.js`, including stand-ins for the book-spine fonts. Only the faces the first screen uses are preloaded: Newsreader's italic (Latin names on bird cards) is a separate, non-preloaded call of the same family, which `FieldTrip.js` fetches once the page has loaded, and the spine fonts load when the library draws. `(home)/layout.js` preconnects to the API origin (covers, page-view log) when it differs from the site's. `window.ft` is a debug hook, enabled only on localhost or with `?ftdebug`. The design history and QA tooling are outside the repo (`~/Documents/GitHub/minipc/prototypes/`)
- `(site)/` — a route group (no URL segment) holding every classic page. Its `layout.js` adds the header, footer and dark theme. Imports that leave the group use the `@/` alias (`@/lib/...`, `@/app/components/...`).
- `cv/` — the recruiter page, with its own `layout.js` (Newsreader / IBM Plex fonts, light palette with a dark variant) and no header. The root `layout.js` is bare (html, body, logger) so each area brings its own look; `not-found.js` and `error.js` render under the root alone.

Routes:

- `/cv` — recruiter page: name, role, `cv_summary`, links (email, résumé, GitHub, LinkedIn when set), projects with `show_on_cv` and their summaries, blog list, About, Contact. Plain server-rendered text, printable
- `/` — the field trip (see above)
- `/classic` — the original single-page home: Hero, About, Projects, Blogs, Contact, latest-photos teaser (server-rendered). The header's About/Projects/Blogs/Contact links, and the field trip menu's Projects/Posts/Contact, point at its anchors
- `/projects/[id]` — individual project detail
- `/blogs/[id]` — individual blog post (renders Markdown via `react-markdown` + `remark-gfm`)
- `/photos` — photo gallery grid
- `/photos/[id]` — photo detail with group navigation
- `/resume` — resume page
- `/privacy` — Life Organizer privacy policy. Google's OAuth consent screen for Roger's Life Organizer app links to this exact URL, so keep the path, keep it public, and keep it tracking-free (`LoggerInit` skips it). The wording describes what that app does; change it only alongside the app
- `/hiddenlogin` — admin login (obscured URL)
- `/admin` — overview: content counts, page-view analytics
- `/admin/content` — edit every piece of site copy
- `/admin/projects` — manage projects
- `/admin/blog` — manage blog posts (Markdown, with live preview)
- `/admin/photos` — manage photo gallery
- `/admin/resume` — replace the resume PDF

All admin pages share `AdminShell` (`client/src/app/(site)/admin/AdminShell.js`) for navigation, the JWT session countdown, and logout.

## Image Upload Details

- Project/blog images: JPEG only, max 10MB per file, up to 10 files; stored directly in `/uploads/`
- Photo gallery uploads: JPEG, PNG, WebP, TIFF, AVIF, HEIC/HEIF, or RAW (`.nef`, `.dng`, `.cr2`, `.cr3`, `.arw`, `.rw2`, `.orf`, `.raf`, `.srw`); max 95MB per file, up to 25 files per request. The extension lists live in `server/index.js` (`PHOTO_EXTS`), `worker/worker.js` and the admin photos page's `ACCEPT`; keep all three in step
- Cloudflare rejects request bodies over 100MB. The admin photos page splits a selection into ~80MB requests sharing one `upload_group_id` (a larger file goes alone), which is why the per-file cap is 95MB rather than higher; going past it would need chunked upload like the video path. Photo uploads have their own rate limit (300 requests / 15 min) because a RAW shoot is many requests
- A batch's rows are inserted in one transaction; on failure the files multer wrote are removed
- JPEG photos go directly to `/uploads/`; everything else goes to `/uploads/raw/` and is queued for conversion by the worker, which also uses `/uploads/raw/.convert-*` as scratch space
- `/uploads/raw/` is blocked from public HTTP access by the server

## Publishing the resume

The resume is one file, `uploads/resume.pdf` in the `server_uploads` volume.
`GET /api/resume` serves it, and the worker rasterises it into
`uploads/resume-pages/` (re-rendering whenever its SHA-256 changes) for the
`/resume` page to display.

Publishing is **manual by design**. Roger's canonical PDF is
`~/Documents/Job_Search/resume/Roger_Kutyna_Resume.pdf`, re-rendered often, and a
re-render must not go live by itself. Publish only when Roger asks, either
through Admin → Resume or from the Mac with:

```bash
scripts/publish-resume.sh            # the canonical PDF
scripts/publish-resume.sh other.pdf  # or a specific file
```

The script needs only SSH to `rkadmin@rk-minipc`, no admin secret. It writes the
PDF into the API container atomically, waits for the worker to render it, and
exits 0 once `rogerkutyna.com/resume` references the new file's hash (usually
about 5 seconds). Re-running with an unchanged PDF is a no-op.

Two things keep a new resume from showing stale:

- `/api/resume/pages` versions each page-image URL with `?v=<sourceHash>`. The
  images keep the same filenames but are served immutable for a year and
  cached by Cloudflare, so an unversioned URL would keep showing the old page.
- The worker flushes the page cache (`REVALIDATE_URL`) after rendering. The
  flush an admin upload triggers runs before the render finishes, so on its own
  it would cache `/resume` with the old images for an hour.

## Kobo books

The field-trip home page's little free library shows Roger's recently
finished books. They live in `uploads/books/` in the `server_uploads` volume:

- `books.json` — the Kobo export (`~/kobo-reading/export/books.json`), copied as is
- `covers/<id>.jpg` — covers fetched from **Open Library**, never the export's own `covers/`
- `covers.json` — `{ "<id>": { "source": "Open Library", "url": "<credit page>" } }`

`GET /api/books` returns `{ updated, books: [...] }`. Each book keeps only
`id, title, author, series, series_index, genres, finished, finished_window,
format, pages, measured, height_in, width_in, thickness_in, publisher, year,
isbn, spine` (`spine`: `bg, ink, accent` as `#rrggbb`, `font`, `art` = three
numbers in [0,1]), plus `cover_url` (absolute,
`/uploads/books/covers/<id>.jpg?v=<mtime ms>`, or null when the file is
missing) and `cover_credit` (`{ label: "Open Library", url }` when there is a
cover and `covers.json` has an `https://openlibrary.org/` link for it, else
null). A book with a bad id (`/^[A-Za-z0-9_-]{1,32}$/`), no title or an invalid
spine is dropped; optional fields of the wrong type become null. A missing
file gives `{ updated: null, books: [] }`. Both JSON files are re-read only
when their mtime or size changes. The sanitiser is `server/fieldTrip.js`, tested
in `server/test/fieldTrip.test.js`.

Publish from the Mac after each Kobo sync (it is the step that follows one):

```bash
scripts/publish-books.sh            # fetch covers, upload, flush the page cache
scripts/publish-books.sh --dry-run  # resolve covers and print the plan; nothing is sent to the box
```

Like `publish-resume.sh` it needs only SSH to `rkadmin@rk-minipc`. Covers are
looked up by ISBN (`covers.openlibrary.org/b/isbn/<isbn>-L.jpg?default=false`,
credited to `openlibrary.org/isbn/<isbn>`), then by a title/author search whose
first result with a cover and a matching title wins (credited to its
`/works/...` page); no match means no cover. Requests are sequential, at most
one a second, with the User-Agent `portfolio-books-sync/1.0`, and answers are
cached in `~/.cache/portfolio-books/` (covers by ISBN or `cover_i`; "no cover"
answers are retried after 30 days), so a sync normally makes no requests.
When `jpegtran` is installed (Homebrew `jpeg-turbo`), each cover is rewritten
with `jpegtran -optimize -copy all`, which only re-encodes the Huffman tables:
the decoded pixels are identical and the files ~4% smaller. The optimised
copies are cached under `opt/` by the source's SHA-1, so a cover's mtime (its
URL's `?v=`) changes once, when it is first optimised, and then stays stable.
Covers stay JPEG at Open Library's size (≤500 px tall), which is already below
what the 3D library (512 px cap) and the book card (128 CSS px wide, 256-384
device px) can use, so they are not resized. The
files are streamed as a tar into `books/.incoming/` through `docker exec -i` on
the API container (its root is read-only; the volume is not), then renamed into
place: covers, then `covers.json`, then `books.json`, so a half-copied export
is never served. Covers no longer in the export are removed last. Finally it
POSTs to `http://localhost:3000/api/revalidate` from inside the client
container with that container's `REVALIDATE_SECRET` (never printed) and checks
`GET /api/books` from inside the API container. `SERVER_CONTAINER`,
`CLIENT_CONTAINER`, `BOOKS_SYNC_HOST`, `BOOKS_EXPORT_DIR` and
`BOOKS_COVER_CACHE` point it elsewhere, e.g. at a staging stack.

`/uploads` is served with `dotfiles: 'ignore'`, which keeps `books/.incoming/`
private while it is being filled, and `books/*.json` get a 5-minute TTL instead
of the immutable year.

## Rendering author-written Markdown

Project descriptions, blog posts and the About/Contact copy are written with a
leading tab on each paragraph. CommonMark reads a leading tab (or four spaces)
as an indented code block, so that copy renders as monospace text in a `<pre>`
that will not wrap unless it is normalized first.

Pass every piece of author-written copy through `normalizeMarkdown()`
(`client/src/lib/markdown.js`) before handing it to `react-markdown`. It strips
the indent that triggers a code block while preserving the indentation Markdown
genuinely needs: fenced blocks stay verbatim, sibling bullets stay flat, and
nested items and list continuations keep their indent. It also normalizes CRLF,
which the editor posts.

Any new Markdown surface needs two things, or it will not match the rest of the
site:

1. `normalizeMarkdown()` around the content, the admin live preview included, so
   the editor shows what will publish.
2. The `markdown-body` class on the container — it supplies the heading, list,
   link, blockquote and inline-code styling. A surface without it renders `###`
   headings at body size, because Tailwind's preflight resets them.

The current render sites are the project and blog detail pages, `About`,
`Contact`, and `MarkdownPreview` (`client/src/app/(site)/admin/MarkdownPreview.js`),
which the project and blog editors show beside the textarea at all times so a
pasted URL visibly becomes a link before publishing.

## Resource limits and capacity

`docker-compose.yml` caps each service (`mem_limit`, `cpus`, `pids_limit`;
compose applies them without swarm) so the site cannot starve the other
services on rk-minipc: client 1 GB / 2 CPUs, server 512 MB / 1.5 CPUs, worker
2 GB / 2 CPUs at half CPU weight, db 512 MB / 1 CPU. The sizing and the
measurements behind it are in the comment at the top of the file. Two things
to keep in mind when changing them: the client's cache tmpfs mounts (up to 320
MB) count against the client's memory limit, and the worker's peak is a full
decode of the largest photo it converts (~500 MB for 48 MP), so do not cap it
near that. Node sizes its heap to half its container's limit on its own.
Changing a limit needs only `docker compose up -d <service>` (no rebuild).

Measured on the box against the staging stack (2026-12-20): a cached `/` costs
the client ~4 ms of CPU (~200 req/s on one connection, ~670 req/s at 50, p95
108 ms); an uncached render 40-90 ms; `/api/books` ~0.8 ms and a cover ~1.3 ms
of API CPU. Next gzips `/_next/static` files on every request it serves (the
three.js chunk costs ~27 ms of CPU each), but Cloudflare caches them, so the
origin pays that only on an edge miss (after a deploy, or a visitor at a cold
Cloudflare location). The API allows CORS preflights to be cached for 10
minutes (`maxAge` in `server/index.js`), so the per-visit page-view log is one
request after the first.

## Server-side rendering

The home page, layout and resume page are React Server Components and fetch from
the API on the server. Inside Docker they use
`INTERNAL_API_URL` (`http://server:3001/api`) so SSR does not leave the host and
come back through Cloudflare. `getContent()` never throws — on any failure it
returns `CONTENT_DEFAULTS`, so a page always renders.

### Page cache and on-demand revalidation

Server-rendered pages are cached by Next.js for an hour (`revalidate: 3600` on
the page and on every server-side fetch — a route revalidates as often as its
most frequent fetch, so one short value anywhere shortens the whole page).
Cloudflare does not cache the HTML (`cf-cache-status: DYNAMIC`); this is
Next.js's own cache inside the client container.

The hour is only a backstop. Freshness comes from three hooks:

1. **Admin writes.** Middleware in `server/index.js` watches every non-GET
   request; when one passes `requireAdmin` and succeeds, the API POSTs to
   `REVALIDATE_URL` (`http://client:3000/api/revalidate`, over the Docker
   network), debounced by 300ms. That route
   (`client/src/app/api/revalidate/route.js`) checks `REVALIDATE_SECRET` and
   calls `revalidatePath("/", "layout")`, so the next visit renders fresh. New
   admin routes get this for free as long as they use `requireAdmin`.
2. **Boot.** `client/src/instrumentation.js` flushes the cache once the server
   is listening. `next build` prerenders the home page with whatever the API
   returned at build time — empty lists when the builder cannot reach it — and
   without the flush that snapshot would be served for an hour after a deploy.
3. **Failed fetches throw.** `getList()` in `client/src/lib/api.js` throws at runtime
   instead of returning `[]`, so a regeneration during an API outage keeps the
   last good page rather than caching an empty one. (At build time it returns
   `[]` so the build never fails.) With nothing cached and the API down, the
   home page errors until the API is back.

`REVALIDATE_SECRET` must be set in `.env` for both hooks 1 and 2; without it,
pages only refresh on the hourly backstop.

The client container's root filesystem is read-only, so the cache lives in two
tmpfs mounts declared in `docker-compose.yml`: `/app/.next/cache` (fetch cache
and optimized images, 256 MB) and `/app/.next/server/route-cache` (rendered
pages, 64 MB). Both start empty on every restart. Without them every cache
write fails with `EROFS`/`ENOENT` in the logs and pages and images are
re-rendered on each request. A Next upgrade that writes somewhere new under
`.next` needs another mount, so after upgrading check the client logs for
"Failed to update prerender cache".

Dates are formatted through `client/src/lib/dates.js`, which pins the time zone.
Formatting with the host's zone made the server (UTC) and the browser disagree
and produced hydration mismatches.
