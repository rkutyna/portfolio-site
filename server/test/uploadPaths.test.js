const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { isRawUploadPath, resolveInside } = require('../uploadPaths');

test('isRawUploadPath blocks raw/ however it is spelled', () => {
  for (const p of [
    '/raw',
    '/raw/',
    '/raw/photo-1.nef',
    '/%72aw/photo-1.nef', // percent-encoded "r"
    '/%72%61%77/photo-1.nef',
    '/RAW/photo-1.nef',
    '//raw/photo-1.nef',
    '/./raw/photo-1.nef',
    '/a/../raw/photo-1.nef',
    '/a/%2e%2e/raw/photo-1.nef',
    '/raw%2fphoto-1.nef', // encoded slash
    '/%5craw/photo-1.nef', // encoded backslash
    '/%E0%A4%A', // malformed encoding is refused
  ]) {
    assert.strictEqual(isRawUploadPath(p), true, p);
  }
});

test('isRawUploadPath allows ordinary uploads', () => {
  for (const p of [
    '/photo-1.jpg',
    '/photo-1__thumb.webp',
    '/videos/video-1.mp4',
    '/resume-pages/page-1.webp',
    '/rawhide.jpg',
    '/raw-notes/x.jpg',
    '/%2572aw/x', // double-encoded: express.static opens the literal "%72aw"
  ]) {
    assert.strictEqual(isRawUploadPath(p), false, p);
  }
});

test('resolveInside keeps paths under the root', () => {
  const root = path.resolve('/srv/uploads');
  assert.strictEqual(resolveInside(root, 'a.jpg'), path.join(root, 'a.jpg'));
  assert.strictEqual(resolveInside(root, 'raw/a.nef'), path.join(root, 'raw', 'a.nef'));
  assert.strictEqual(resolveInside(root, 'raw', '../a.jpg'), path.join(root, 'a.jpg'));
});

test('resolveInside refuses escapes and the root itself', () => {
  const root = path.resolve('/srv/uploads');
  for (const parts of [
    ['../etc/passwd'],
    ['/etc/passwd'],
    ['raw/../../x'],
    ['.'],
    [''],
    ['../uploads-other/x'],
  ]) {
    assert.strictEqual(resolveInside(root, ...parts), null, parts.join(','));
  }
});

test('express.static behind the guard never serves raw/', async () => {
  const fs = require('fs');
  const os = require('os');
  const express = require('express');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
  fs.mkdirSync(path.join(root, 'raw'));
  fs.writeFileSync(path.join(root, 'raw', 'secret.nef'), 'raw');
  fs.writeFileSync(path.join(root, 'public.jpg'), 'jpg');

  const app = express();
  app.use('/uploads', (req, res, next) => {
    if (isRawUploadPath(req.path)) return res.status(403).end();
    next();
  }, express.static(root));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const status = async (p) => (await fetch(base + p)).status;
    assert.strictEqual(await status('/uploads/public.jpg'), 200);
    for (const p of [
      '/uploads/raw/secret.nef',
      '/uploads/%72aw/secret.nef',
      '/uploads/raw%2fsecret.nef',
      '/uploads//raw/secret.nef',
      '/uploads/x/%2e%2e/raw/secret.nef',
      '/UPLOADS/raw/secret.nef',
    ]) {
      assert.notStrictEqual(await status(p), 200, p);
    }
  } finally {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
