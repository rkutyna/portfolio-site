// Validation for the "field trip" home page: the bird a project or photo is
// attached to, project highlights, and the Kobo books export. Kept apart from
// index.js so it can be tested without a database.

// The seven species on the field trip, in the order the scene lists them.
// Each bird carries at most one project and has at most one print (photo).
const FIELD_BIRDS = Object.freeze(['rwbl', 'baea', 'hard', 'amro', 'nomo', 'sosp', 'cago']);
// Only these four carry projects; the blackbird (About), sparrow (Contact) and
// geese (Writing) have fixed content, so a project on them would never show.
const PROJECT_BIRDS = Object.freeze(['baea', 'hard', 'amro', 'nomo']);

const HIGHLIGHTS_MAX_LEN = 600;

// Parse a `field_bird` value from a request body.
//   undefined      -> { ok: true, provided: false }             (leave unchanged)
//   null or ''     -> { ok: true, provided: true, value: null } (clear it)
//   a known key    -> { ok: true, provided: true, value: key }
//   anything else  -> { ok: false, error }
function parseFieldBird(value, allowed = FIELD_BIRDS) {
  if (value === undefined) return { ok: true, provided: false, value: undefined };
  if (value === null || value === '') return { ok: true, provided: true, value: null };
  if (typeof value === 'string' && allowed.includes(value)) {
    return { ok: true, provided: true, value };
  }
  return { ok: false, error: `field_bird must be one of ${allowed.join(', ')}, or empty to clear` };
}

// Normalise project highlights: one short line each, newline-separated. Lines
// are trimmed and blank ones dropped, so "" (or only whitespace) clears them.
// Mirrors `summary`: a non-string (including a missing key) means "unchanged".
//   -> { ok: true, provided: false }                   (unchanged)
//   -> { ok: true, provided: true, value: '' | text }  ('' means clear)
//   -> { ok: false, error }                            (too long)
function parseHighlights(value) {
  if (typeof value !== 'string') return { ok: true, provided: false, value: undefined };
  const text = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  if (text.length > HIGHLIGHTS_MAX_LEN) {
    return { ok: false, error: `Highlights must be ${HIGHLIGHTS_MAX_LEN} characters or fewer` };
  }
  return { ok: true, provided: true, value: text };
}

// --- Kobo books export ---

const BOOK_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const HEX_COLOUR_RE = /^#[0-9a-fA-F]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISBN_RE = /^[0-9Xx-]{10,17}$/;
const FONT_RE = /^[A-Za-z0-9 _-]{1,40}$/;
const MAX_BOOKS = 500;
const MAX_GENRES = 12;

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// A trimmed, non-empty string no longer than `max`, else null.
const str = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= max ? t : null;
};
const num = (v, min, max) => (isFiniteNumber(v) && v >= min && v <= max ? v : null);
const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const matching = (v, re, max) => {
  const s = str(v, max);
  return s && re.test(s) ? s : null;
};

// The spine is what the library draws, so a book without a valid one is
// dropped. `font` and `art` are optional styling and fall back to null.
function sanitizeSpine(spine) {
  if (!isPlainObject(spine)) return null;
  const { bg, ink, accent } = spine;
  if (![bg, ink, accent].every((c) => typeof c === 'string' && HEX_COLOUR_RE.test(c))) return null;
  const art =
    Array.isArray(spine.art) && spine.art.length === 3 && spine.art.every((n) => num(n, 0, 1) !== null)
      ? spine.art.slice()
      : null;
  return {
    bg: bg.toLowerCase(),
    ink: ink.toLowerCase(),
    accent: accent.toLowerCase(),
    font: matching(spine.font, FONT_RE, 40),
    art,
  };
}

// Returns the public shape of one book (without cover_url/cover_credit), or
// null when it is malformed: an invalid id, no title, or no valid spine.
// Optional fields of the wrong type become null rather than dropping the book.
function sanitizeBook(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !BOOK_ID_RE.test(raw.id)) return null;
  const title = str(raw.title, 300);
  if (!title) return null;
  const spine = sanitizeSpine(raw.spine);
  if (!spine) return null;

  const genres = Array.isArray(raw.genres)
    ? raw.genres.map((g) => str(g, 60)).filter(Boolean).slice(0, MAX_GENRES)
    : [];

  return {
    id: raw.id,
    title,
    author: str(raw.author, 200),
    series: str(raw.series, 200),
    series_index: num(raw.series_index, 0, 10000),
    genres,
    finished: matching(raw.finished, DATE_RE, 10),
    finished_window: str(raw.finished_window, 64),
    format: str(raw.format, 32),
    pages: int(raw.pages, 1, 100000),
    measured: typeof raw.measured === 'boolean' ? raw.measured : null,
    height_in: num(raw.height_in, 0.1, 30),
    width_in: num(raw.width_in, 0.1, 30),
    thickness_in: num(raw.thickness_in, 0.01, 12),
    publisher: str(raw.publisher, 200),
    year: int(raw.year, 0, 3000),
    isbn: matching(raw.isbn, ISBN_RE, 17),
    spine,
  };
}

// Sanitise a parsed books.json. Malformed books are dropped (as are repeats of
// an id already seen); a malformed document yields no books at all.
function sanitizeBooksExport(doc) {
  if (!isPlainObject(doc) || !Array.isArray(doc.books)) return { updated: null, books: [] };
  const seen = new Set();
  const books = [];
  for (const raw of doc.books) {
    if (books.length >= MAX_BOOKS) break;
    const book = sanitizeBook(raw);
    if (!book || seen.has(book.id)) continue;
    seen.add(book.id);
    books.push(book);
  }
  return { updated: str(doc.updated, 64), books };
}

// Covers come from Open Library and are credited to it. covers.json maps a
// book id to { source, url }; only an https://openlibrary.org/ page is
// accepted as the credit link, so the file cannot point visitors elsewhere.
const CREDIT_PREFIX = 'https://openlibrary.org/';
const CREDIT_URL_RE = /^https:\/\/openlibrary\.org\/[A-Za-z0-9/_.\-]{1,200}$/;

function sanitizeCoverCredit(entry) {
  if (!isPlainObject(entry) || typeof entry.url !== 'string') return null;
  const url = entry.url;
  if (!url.startsWith(CREDIT_PREFIX) || !CREDIT_URL_RE.test(url) || url.includes('..')) return null;
  return { label: 'Open Library', url };
}

// Parsed covers.json -> Map(id -> credit). Anything malformed is skipped.
function sanitizeCoverCredits(doc) {
  const credits = new Map();
  if (!isPlainObject(doc)) return credits;
  for (const [id, entry] of Object.entries(doc)) {
    if (!BOOK_ID_RE.test(id)) continue;
    const credit = sanitizeCoverCredit(entry);
    if (credit) credits.set(id, credit);
  }
  return credits;
}

// Public cover URL for a book, versioned by the file's mtime because /uploads
// is served immutable for a year. null when there is no cover file.
function coverUrl(baseUrl, id, mtimeMs) {
  if (typeof id !== 'string' || !BOOK_ID_RE.test(id) || !isFiniteNumber(mtimeMs)) return null;
  return `${baseUrl}/uploads/books/covers/${id}.jpg?v=${Math.floor(mtimeMs)}`;
}

module.exports = {
  FIELD_BIRDS,
  PROJECT_BIRDS,
  HIGHLIGHTS_MAX_LEN,
  BOOK_ID_RE,
  parseFieldBird,
  parseHighlights,
  sanitizeBook,
  sanitizeBooksExport,
  sanitizeCoverCredit,
  sanitizeCoverCredits,
  coverUrl,
};
