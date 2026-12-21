#!/usr/bin/env bash
# Publish Roger's recently finished Kobo books to the field-trip library on
# rogerkutyna.com. Run it after each Kobo sync (it is the step that follows
# one), or by hand.
#
#   scripts/publish-books.sh            # publish
#   scripts/publish-books.sh --dry-run  # resolve covers and show the plan; touch nothing on the box
#
# 1. Reads the export's books.json (~/kobo-reading/export/books.json). The
#    export's own covers/ are NOT used.
# 2. Fetches each book's cover from Open Library, politely: one request at a
#    time, a generic User-Agent, and a local cache (~/.cache/portfolio-books)
#    so later syncs do not refetch. By ISBN first
#    (covers.openlibrary.org/b/isbn/<isbn>-L.jpg?default=false); otherwise a
#    title/author search whose first result with a cover and a matching title
#    wins. No match means no cover. Each cover is credited to its Open Library
#    page in covers.json. Covers are losslessly re-encoded with jpegtran
#    -optimize when it is installed (identical pixels, ~4% fewer bytes).
# 3. Copies books.json, covers.json and covers/<id>.jpg into books/ in the API
#    server's uploads volume over SSH (as rkadmin, like publish-resume.sh; the
#    containers are read-only but the volume is not). Everything lands in a
#    hidden staging directory first, then is renamed into place: covers, then
#    covers.json, then books.json, so a half-copied books.json is never served.
#    Covers no longer in the export are removed last.
# 4. Flushes the site's page cache from inside the client container, using the
#    REVALIDATE_SECRET already in its environment (never printed), and checks
#    that the API serves the new export.
#
# Environment overrides (defaults are production):
#   BOOKS_EXPORT_DIR   ~/kobo-reading/export
#   BOOKS_SYNC_HOST    rkadmin@rk-minipc
#   SERVER_CONTAINER   portfolio-api-server
#   CLIENT_CONTAINER   portfolio-web-client
#   BOOKS_COVER_CACHE  ~/.cache/portfolio-books
set -euo pipefail

EXPORT_DIR="${BOOKS_EXPORT_DIR:-$HOME/kobo-reading/export}"
HOST="${BOOKS_SYNC_HOST:-rkadmin@rk-minipc}"
SERVER_CONTAINER="${SERVER_CONTAINER:-portfolio-api-server}"
CLIENT_CONTAINER="${CLIENT_CONTAINER:-portfolio-web-client}"
CACHE_DIR="${BOOKS_COVER_CACHE:-$HOME/.cache/portfolio-books}"
REMOTE_DIR="/app/uploads/books"
MAX_JSON_BYTES=$((1024 * 1024))

fail() { echo "publish-books: $*" >&2; exit 1; }
say() { echo "publish-books: $*"; }

DRY_RUN=0
case "${1:-}" in
  "") ;;
  --dry-run|-n) DRY_RUN=1 ;;
  -h|--help) sed -n '2,34p' "$0"; exit 0 ;;
  *) fail "unknown argument: $1 (try --dry-run)" ;;
esac

# Container names and the host go into a remote shell command line.
for name in "$SERVER_CONTAINER" "$CLIENT_CONTAINER"; do
  [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || fail "bad container name: $name"
done
[[ "$HOST" =~ ^[A-Za-z0-9_.@-]+$ ]] || fail "bad host: $HOST"

BOOKS_JSON="$EXPORT_DIR/books.json"
[ -f "$BOOKS_JSON" ] || fail "no export at $BOOKS_JSON"
size=$(wc -c < "$BOOKS_JSON" | tr -d ' ')
[ "$size" -le "$MAX_JSON_BYTES" ] || fail "books.json is $size bytes; the limit is $MAX_JSON_BYTES"
command -v python3 >/dev/null || fail "python3 is required"

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/publish-books.XXXXXX")
if [ "$DRY_RUN" = 1 ]; then
  trap 'say "dry run: staged files kept in $STAGE (delete when done)"' EXIT
else
  trap 'rm -rf "$STAGE"' EXIT
fi
mkdir -p "$STAGE/covers" "$CACHE_DIR"

# --- 1 + 2: validate the export and build covers/, covers.json, covers.list ---
python3 -I - "$BOOKS_JSON" "$STAGE" "$CACHE_DIR" <<'PY'
import hashlib, json, os, re, shutil, subprocess, sys, time, unicodedata
import urllib.error, urllib.parse, urllib.request

books_path, stage, cache = sys.argv[1:4]
UA = "portfolio-books-sync/1.0"
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
KEY_RE = re.compile(r"^/(works|books)/OL[0-9]+[WM]$")
MISS_TTL = 30 * 86400          # retry "no cover" answers after 30 days
MAX_COVER = 5 * 1024 * 1024
last_request = [0.0]

def log(msg):
    print(f"publish-books: {msg}", flush=True)

try:
    with open(books_path, encoding="utf-8") as f:
        doc = json.load(f)
except (OSError, ValueError) as e:
    sys.exit(f"publish-books: books.json is not valid JSON: {e}")
if not isinstance(doc, dict) or not isinstance(doc.get("books"), list):
    sys.exit("publish-books: books.json has no books list")
shutil.copyfile(books_path, os.path.join(stage, "books.json"))

def get(url, accept_404=True):
    """Sequential, rate-limited GET. Returns bytes, or None on 404."""
    wait = 1.0 - (time.time() - last_request[0])
    if wait > 0:
        time.sleep(wait)
    last_request[0] = time.time()
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read(MAX_COVER + 1)
    except urllib.error.HTTPError as e:
        if e.code == 404 and accept_404:
            return None
        raise

def is_jpeg(data):
    return data is not None and 1000 < len(data) <= MAX_COVER and data[:3] == b"\xff\xd8\xff"

def fresh_miss(path):
    return os.path.exists(path) and time.time() - os.path.getmtime(path) < MISS_TTL

def mark_miss(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write("")

def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)

def cover_by_isbn(isbn):
    jpg = os.path.join(cache, "isbn", f"{isbn}.jpg")
    miss = os.path.join(cache, "isbn", f"{isbn}.miss")
    if os.path.exists(jpg):
        return jpg, "isbn (cached)"
    if fresh_miss(miss):
        return None, "isbn: no cover (cached)"
    data = get(f"https://covers.openlibrary.org/b/isbn/{isbn}-L.jpg?default=false")
    if not is_jpeg(data):
        mark_miss(miss)
        return None, "isbn: no cover"
    save(jpg, data)
    return jpg, "isbn (fetched)"

def norm(title):
    t = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\(.*?\)|\[.*?\]", " ", t.split(":")[0])
    t = re.sub(r"[^a-z0-9]+", " ", t).strip()
    return re.sub(r"^(the|a|an) ", "", t)

STOP = {"the", "a", "an", "and", "of", "or", "in", "on", "to", "for"}

def plausible(want, got):
    """Same title, one a prefix of the other (a subtitle or series tag), or the
    same words in another order ("End of the World and Hard-Boiled Wonderland")."""
    a, b = norm(want), norm(got)
    if not a or not b:
        return False
    if a == b:
        return True
    short, long_ = sorted((a, b), key=len)
    if len(short) >= 4 and long_.startswith(short + " "):
        return True
    wa, wb = set(a.split()) - STOP, set(b.split()) - STOP
    return len(wa) >= 2 and len(wa & wb) / len(wa | wb) >= 0.8

def cover_by_search(title, author):
    key = hashlib.sha1(f"{title}\n{author}".encode()).hexdigest()[:20]
    hit_path = os.path.join(cache, "search", f"{key}.json")
    miss = os.path.join(cache, "search", f"{key}.miss")
    hit = None
    if os.path.exists(hit_path):
        with open(hit_path) as f:
            hit = json.load(f)
        how = "search (cached)"
    elif fresh_miss(miss):
        return None, None, "search: no match (cached)"
    else:
        q = {"title": title, "fields": "key,title,cover_i", "limit": "5"}
        if author:
            q["author"] = author
        data = get("https://openlibrary.org/search.json?" + urllib.parse.urlencode(q), accept_404=False)
        for d in json.loads(data).get("docs", []):
            if (isinstance(d.get("cover_i"), int) and d["cover_i"] > 0
                    and isinstance(d.get("key"), str) and KEY_RE.match(d["key"])
                    and isinstance(d.get("title"), str) and plausible(title, d["title"])):
                hit = {"cover_i": d["cover_i"], "key": d["key"], "title": d["title"]}
                break
        if not hit:
            mark_miss(miss)
            return None, None, "search: no match"
        save(hit_path, json.dumps(hit).encode())
        how = "search (fetched)"
    jpg = os.path.join(cache, "id", f"{hit['cover_i']}.jpg")
    if not os.path.exists(jpg):
        data = get(f"https://covers.openlibrary.org/b/id/{hit['cover_i']}-L.jpg?default=false")
        if not is_jpeg(data):
            return None, None, f"search: cover {hit['cover_i']} unavailable"
        save(jpg, data)
    return jpg, f"https://openlibrary.org{hit['key']}", f"{how}, cover_i {hit['cover_i']}"

def optimized(src):
    """Open Library's JPEGs carry unoptimised Huffman tables. jpegtran -optimize
    rewrites only those (lossless: the decoded pixels are identical), which
    makes the covers ~4% smaller. The result is cached by the source's hash,
    so its mtime (the URL's ?v=) changes once, when a cover is first
    optimised, and then stays put. Without jpegtran the original is used."""
    jt = shutil.which("jpegtran")
    if not jt:
        return src
    with open(src, "rb") as f:
        data = f.read()
    dest = os.path.join(cache, "opt", hashlib.sha1(data).hexdigest() + ".jpg")
    if os.path.exists(dest):
        return dest
    try:
        out = subprocess.run([jt, "-optimize", "-copy", "all", src], capture_output=True, timeout=60, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return src
    if not is_jpeg(out) or len(out) >= len(data):
        return src
    save(dest, out)
    return dest

credits, names, seen = {}, [], set()
for book in doc["books"]:
    if not isinstance(book, dict):
        continue
    bid, title = book.get("id"), book.get("title")
    if not isinstance(bid, str) or not ID_RE.match(bid) or bid in seen:
        log(f"  skipping a book with a bad or repeated id: {bid!r}")
        continue
    seen.add(bid)
    if not isinstance(title, str) or not title.strip():
        log(f"  {bid}: no title, no cover")
        continue
    author = book.get("author") if isinstance(book.get("author"), str) else ""
    isbn = re.sub(r"[^0-9Xx]", "", book.get("isbn") or "") if isinstance(book.get("isbn"), str) else ""
    src = credit = None
    notes = []
    try:
        if len(isbn) in (10, 13):
            src, note = cover_by_isbn(isbn.upper())
            notes.append(note)
            if src:
                credit = f"https://openlibrary.org/isbn/{isbn.upper()}"
        if not src:
            src, credit, note = cover_by_search(title.strip(), author.strip())
            notes.append(note)
    except (urllib.error.URLError, OSError, ValueError) as e:
        notes.append(f"error: {e}")
        src = credit = None
    if src:
        dest = os.path.join(stage, "covers", f"{bid}.jpg")
        shutil.copy2(optimized(src), dest)  # keep the cache file's mtime: it versions the URL
        credits[bid] = {"source": "Open Library", "url": credit}
        names.append(f"{bid}.jpg")
    log(f"  {bid}: {title.strip()[:50]} -> {'; '.join(notes)}{'' if src else ' -> no cover'}")

with open(os.path.join(stage, "covers.json"), "w") as f:
    json.dump(credits, f, indent=1, sort_keys=True)
with open(os.path.join(stage, "covers.list"), "w") as f:
    f.write("".join(n + "\n" for n in names))
log(f"{len(seen)} books, {len(names)} covers from Open Library, updated {doc.get('updated')!r}")
PY

ncovers=$(wc -l < "$STAGE/covers.list" | tr -d ' ')

# Runs inside the server container (busybox sh) once the staging directory is
# filled. BOOKS_DIR is only for testing this script outside the container.
read -r -d '' INSTALL <<'SH' || true
set -eu
B="${BOOKS_DIR:-/app/uploads/books}"
S="$B/.incoming"
[ -f "$S/books.json" ] && [ -f "$S/covers.json" ] && [ -f "$S/covers.list" ] || { echo "staging is incomplete" >&2; exit 1; }
mkdir -p "$B/covers"
# Covers first, so the new books.json never names one that is not there yet.
for f in "$S"/covers/*.jpg; do
  [ -e "$f" ] || continue
  mv -f "$f" "$B/covers/"
done
# Renames within one filesystem are atomic: readers see the old file or the new one.
mv -f "$S/covers.json" "$B/covers.json"
mv -f "$S/books.json" "$B/books.json"
# Then drop covers the export no longer has.
removed=0
for f in "$B"/covers/*.jpg; do
  [ -e "$f" ] || continue
  if ! grep -qxF "${f##*/}" "$S/covers.list"; then
    rm -f "$f"
    removed=$((removed + 1))
  fi
done
rm -rf "$S"
echo "installed books.json, covers.json and $(ls "$B/covers" | wc -l | tr -d ' ') covers; removed $removed stale"
SH

# Flush the client's page cache. Runs inside the client container; the secret
# comes from that container's environment and is never printed.
read -r -d '' FLUSH <<'JS' || true
const secret = process.env.REVALIDATE_SECRET;
if (!secret) { console.error('REVALIDATE_SECRET is not set in the client container'); process.exit(2); }
fetch('http://localhost:3000/api/revalidate', { method: 'POST', headers: { 'x-revalidate-secret': secret } })
  .then((r) => { console.log(`page cache flush: HTTP ${r.status}`); process.exit(r.ok ? 0 : 1); })
  .catch((e) => { console.error(`page cache flush failed: ${e.message}`); process.exit(1); });
JS

# Ask the API (from inside its own container) what it now serves.
read -r -d '' CHECK <<'JS' || true
fetch('http://localhost:3001/api/books')
  .then((r) => r.json())
  .then((d) => {
    const covers = d.books.filter((b) => b.cover_url).length;
    console.log(JSON.stringify({ updated: d.updated, books: d.books.length, covers }));
  })
  .catch((e) => { console.error(`check failed: ${e.message}`); process.exit(1); });
JS

expected_updated=$(python3 -I -c 'import json,sys; u=json.load(open(sys.argv[1])).get("updated"); print(u if isinstance(u, str) else "")' "$BOOKS_JSON")

if [ "$DRY_RUN" = 1 ]; then
  say "dry run: nothing was sent to $HOST. Would:"
  say "  1. stream books.json, covers.json, covers.list and $ncovers covers to $HOST,"
  say "     into $SERVER_CONTAINER:$REMOTE_DIR/.incoming (docker exec -i ... tar -x)"
  say "  2. rename them into $REMOTE_DIR: covers/*.jpg, covers.json, then books.json;"
  say "     remove any covers/*.jpg not in: $(tr '\n' ' ' < "$STAGE/covers.list")"
  say "  3. flush the page cache from $CLIENT_CONTAINER (POST http://localhost:3000/api/revalidate)"
  say "  4. check $SERVER_CONTAINER's GET /api/books reports updated=$expected_updated"
  exit 0
fi

ssh_run() { ssh -o ConnectTimeout=20 "$HOST" "$@"; }

say "uploading to $HOST ($SERVER_CONTAINER:$REMOTE_DIR)"
# No Apple metadata (._ files, xattrs) and plain ustar, which busybox tar reads.
COPYFILE_DISABLE=1 tar --format ustar --no-xattrs --no-mac-metadata \
    -c -f - -C "$STAGE" books.json covers.json covers.list covers \
  | ssh_run "docker exec -i $SERVER_CONTAINER sh -c 'mkdir -p $REMOTE_DIR && rm -rf $REMOTE_DIR/.incoming && mkdir $REMOTE_DIR/.incoming && tar -x -f - -C $REMOTE_DIR/.incoming'"
printf '%s\n' "$INSTALL" | ssh_run "docker exec -i $SERVER_CONTAINER sh -s"

printf '%s\n' "$FLUSH" | ssh_run "docker exec -i $CLIENT_CONTAINER node -" \
  || fail "files are installed but the page cache flush failed; pages refresh within the hour"

served=$(printf '%s\n' "$CHECK" | ssh_run "docker exec -i $SERVER_CONTAINER node -") \
  || fail "files are installed but GET /api/books could not be checked"
say "API now serves $served"
if [ -n "$expected_updated" ]; then
  printf '%s' "$served" | grep -qF "\"updated\":\"$expected_updated\"" \
    || fail "GET /api/books does not report updated=$expected_updated"
fi
say "live"
