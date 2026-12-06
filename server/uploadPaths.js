// Path checks for anything under uploads/ or the chunk scratch directory.
// Kept apart from index.js so they can be tested without a database.
const path = require('path');

// Unconverted originals under uploads/raw/ are never public. express.static
// percent-decodes the path and resolves dot segments before it looks the file
// up, so check the same decoded, normalised path it will use (/uploads/%72aw/x,
// /uploads//raw/x and /uploads/a/../raw/x are all raw/x on disk). `reqPath` is
// req.path as seen by middleware mounted at /uploads.
function isRawUploadPath(reqPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    return true; // malformed encoding: refuse rather than guess
  }
  const normalized = path.posix.normalize(decoded.replace(/\\/g, '/')).toLowerCase();
  return normalized === '/raw' || normalized.startsWith('/raw/');
}

// Resolve `parts` against `root` and return the absolute path only if it lands
// strictly inside `root`; otherwise null. Use it for every filesystem path built
// from request or database data, even where the input is already validated.
function resolveInside(root, ...parts) {
  const base = path.resolve(root);
  const resolved = path.resolve(base, ...parts);
  return resolved.startsWith(base + path.sep) ? resolved : null;
}

module.exports = { isRawUploadPath, resolveInside };
