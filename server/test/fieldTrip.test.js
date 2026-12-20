const test = require('node:test');
const assert = require('node:assert');
const {
  FIELD_BIRDS,
  parseFieldBird,
  parseHighlights,
  sanitizeBook,
  sanitizeBooksExport,
  sanitizeCoverCredit,
  sanitizeCoverCredits,
  coverUrl,
} = require('../fieldTrip');

test('FIELD_BIRDS is exactly the seven keys', () => {
  assert.deepStrictEqual([...FIELD_BIRDS], ['rwbl', 'baea', 'hard', 'amro', 'nomo', 'sosp', 'cago']);
});

test('parseFieldBird: missing leaves unchanged, empty clears, keys set', () => {
  assert.deepStrictEqual(parseFieldBird(undefined), { ok: true, provided: false, value: undefined });
  assert.deepStrictEqual(parseFieldBird(''), { ok: true, provided: true, value: null });
  assert.deepStrictEqual(parseFieldBird(null), { ok: true, provided: true, value: null });
  for (const key of FIELD_BIRDS) {
    assert.deepStrictEqual(parseFieldBird(key), { ok: true, provided: true, value: key });
  }
});

test('parseFieldBird rejects anything else', () => {
  for (const v of ['RWBL', ' rwbl', 'robin', 'none', 'null', 0, 1, true, false, [], ['rwbl'], {}, 'toString', '__proto__']) {
    assert.strictEqual(parseFieldBird(v).ok, false, JSON.stringify(v));
  }
});

test('parseHighlights: non-strings mean unchanged', () => {
  for (const v of [undefined, null, 5, true, ['a'], {}]) {
    assert.deepStrictEqual(parseHighlights(v), { ok: true, provided: false, value: undefined });
  }
});

test('parseHighlights trims lines and drops blank ones', () => {
  assert.deepStrictEqual(parseHighlights('  one \r\n\r\n two\n\t\nthree  \r'), {
    ok: true,
    provided: true,
    value: 'one\ntwo\nthree',
  });
  assert.deepStrictEqual(parseHighlights(''), { ok: true, provided: true, value: '' });
  assert.deepStrictEqual(parseHighlights(' \n \r\n'), { ok: true, provided: true, value: '' });
});

test('parseHighlights caps the normalised text at 600 characters', () => {
  assert.strictEqual(parseHighlights('x'.repeat(600)).ok, true);
  assert.strictEqual(parseHighlights('x'.repeat(601)).ok, false);
  // Whitespace that normalisation removes does not count.
  assert.strictEqual(parseHighlights(`  ${'x'.repeat(600)}  \n\n\n`).ok, true);
});

const goodBook = () => ({
  id: '19',
  title: 'Excession',
  author: 'Iain M. Banks',
  series: 'Culture',
  series_index: 5.0,
  genres: ['Sci-Fi'],
  finished: '2026-12-18',
  finished_window: null,
  format: 'paperback',
  pages: 464,
  measured: true,
  height_in: 7.72,
  width_in: 5.12,
  thickness_in: 1.18,
  publisher: 'Orbit',
  year: 1997,
  isbn: '9781857234572',
  cover: 'covers/19.jpg',
  spine: { bg: '#1B2454', ink: '#ffffff', accent: '#b3c1f5', font: 'futura', art: [0.45, 0.7, 0.7], extra: 1 },
  private_note: 'not for the API',
});

test('sanitizeBook keeps only the public fields', () => {
  const book = sanitizeBook(goodBook());
  assert.deepStrictEqual(Object.keys(book).sort(), [
    'author', 'finished', 'finished_window', 'format', 'genres', 'height_in', 'id', 'isbn',
    'measured', 'pages', 'publisher', 'series', 'series_index', 'spine', 'thickness_in',
    'title', 'width_in', 'year',
  ]);
  assert.deepStrictEqual(book.spine, {
    bg: '#1b2454', ink: '#ffffff', accent: '#b3c1f5', font: 'futura', art: [0.45, 0.7, 0.7],
  });
  assert.strictEqual(book.title, 'Excession');
  assert.strictEqual(book.pages, 464);
});

test('sanitizeBook drops books with a bad id, title or spine', () => {
  const variants = [
    (b) => { b.id = 19; },
    (b) => { b.id = ''; },
    (b) => { b.id = '../etc'; },
    (b) => { b.id = 'a'.repeat(33); },
    (b) => { b.id = '19.jpg'; },
    (b) => { b.title = ''; },
    (b) => { b.title = 42; },
    (b) => { delete b.spine; },
    (b) => { b.spine.bg = 'red'; },
    (b) => { b.spine.ink = '#fff'; },
    (b) => { b.spine.accent = '#gggggg'; },
    (b) => { b.spine = [1, 2, 3]; },
  ];
  for (const mutate of variants) {
    const b = goodBook();
    mutate(b);
    assert.strictEqual(sanitizeBook(b), null, mutate.toString());
  }
  assert.strictEqual(sanitizeBook(null), null);
  assert.strictEqual(sanitizeBook([]), null);
});

test('sanitizeBook nulls optional fields of the wrong type', () => {
  const b = goodBook();
  Object.assign(b, {
    author: 7, series: {}, series_index: 'five', genres: 'Sci-Fi', finished: '18 Dec 2026',
    finished_window: ['x'], format: true, pages: 12.5, measured: 'yes', height_in: -1,
    width_in: Infinity, thickness_in: '1', publisher: '', year: '1997', isbn: 'ISBN 978',
  });
  b.spine.font = '<script>';
  b.spine.art = [0.5, 1.5, 0.2];
  const book = sanitizeBook(b);
  for (const k of ['author', 'series', 'series_index', 'finished', 'finished_window', 'format', 'pages',
    'measured', 'height_in', 'width_in', 'thickness_in', 'publisher', 'year', 'isbn']) {
    assert.strictEqual(book[k], null, k);
  }
  assert.deepStrictEqual(book.genres, []);
  assert.strictEqual(book.spine.font, null);
  assert.strictEqual(book.spine.art, null);
});

test('sanitizeBook filters genres and checks art', () => {
  const b = goodBook();
  b.genres = ['Sci-Fi', 3, '', 'Humor'];
  b.spine.art = [0, 1, 0.5];
  const book = sanitizeBook(b);
  assert.deepStrictEqual(book.genres, ['Sci-Fi', 'Humor']);
  assert.deepStrictEqual(book.spine.art, [0, 1, 0.5]);
  b.spine.art = [0.1, 0.2];
  assert.strictEqual(sanitizeBook(b).spine.art, null);
  b.spine.art = [0.1, 0.2, '0.3'];
  assert.strictEqual(sanitizeBook(b).spine.art, null);
});

test('sanitizeBooksExport drops malformed books and repeated ids', () => {
  const bad = goodBook();
  bad.spine = null;
  const second = { ...goodBook(), id: 'abc_D-9', title: 'Neuromancer' };
  const dup = { ...goodBook(), title: 'Duplicate' };
  const out = sanitizeBooksExport({ updated: '2026-12-20', books: [goodBook(), bad, 'x', second, dup] });
  assert.strictEqual(out.updated, '2026-12-20');
  assert.deepStrictEqual(out.books.map((b) => b.id), ['19', 'abc_D-9']);
  assert.strictEqual(out.books[0].title, 'Excession');
});

test('sanitizeBooksExport tolerates a malformed document', () => {
  for (const doc of [null, [], 'x', {}, { books: 'no' }, { updated: 5, books: {} }]) {
    assert.deepStrictEqual(sanitizeBooksExport(doc), { updated: null, books: [] });
  }
  assert.deepStrictEqual(sanitizeBooksExport({ updated: 5, books: [] }), { updated: null, books: [] });
});

test('sanitizeCoverCredit accepts Open Library pages only', () => {
  assert.deepStrictEqual(
    sanitizeCoverCredit({ source: 'Open Library', url: 'https://openlibrary.org/isbn/9781857234572' }),
    { label: 'Open Library', url: 'https://openlibrary.org/isbn/9781857234572' },
  );
  assert.deepStrictEqual(
    sanitizeCoverCredit({ source: 'Open Library', url: 'https://openlibrary.org/works/OL27258W' }),
    { label: 'Open Library', url: 'https://openlibrary.org/works/OL27258W' },
  );
  for (const url of [
    'http://openlibrary.org/works/OL1W',
    'https://openlibrary.org.evil.com/works/OL1W',
    'https://evil.com/https://openlibrary.org/',
    'https://openlibrary.org@evil.com/x',
    'https://openlibrary.org/',
    'https://openlibrary.org/works/OL1W?x="><script>',
    'https://openlibrary.org/../x',
    'javascript:alert(1)',
    42,
  ]) {
    assert.strictEqual(sanitizeCoverCredit({ source: 'Open Library', url }), null, String(url));
  }
  assert.strictEqual(sanitizeCoverCredit(null), null);
  assert.strictEqual(sanitizeCoverCredit('https://openlibrary.org/works/OL1W'), null);
});

test('sanitizeCoverCredits skips bad ids and bad entries', () => {
  const credits = sanitizeCoverCredits({
    19: { source: 'Open Library', url: 'https://openlibrary.org/isbn/9781857234572' },
    104: { source: 'Open Library', url: 'https://example.com/x' },
    '../x': { source: 'Open Library', url: 'https://openlibrary.org/works/OL1W' },
  });
  assert.deepStrictEqual([...credits.keys()], ['19']);
  assert.strictEqual(sanitizeCoverCredits(null).size, 0);
  assert.strictEqual(sanitizeCoverCredits([1]).size, 0);
});

test('coverUrl is absolute and versioned by mtime', () => {
  assert.strictEqual(
    coverUrl('https://api.rogerkutyna.com', '19', 1766246400123.456),
    'https://api.rogerkutyna.com/uploads/books/covers/19.jpg?v=1766246400123',
  );
  assert.strictEqual(coverUrl('https://x', '../19', 1), null);
  assert.strictEqual(coverUrl('https://x', '19', NaN), null);
  assert.strictEqual(coverUrl('https://x', '19', undefined), null);
});

test('parseFieldBird: projects only accept the four project birds', () => {
  const { PROJECT_BIRDS } = require('../fieldTrip');
  assert.deepStrictEqual(parseFieldBird('baea', PROJECT_BIRDS), { ok: true, provided: true, value: 'baea' });
  for (const k of ['rwbl', 'sosp', 'cago']) assert.strictEqual(parseFieldBird(k, PROJECT_BIRDS).ok, false);
  assert.strictEqual(parseFieldBird('rwbl').ok, true); // photos accept all seven
});
