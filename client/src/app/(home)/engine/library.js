// A little free library on a post: a gabled wooden box with a glass door and
// two shelves, holding recently finished books as real-proportioned 3D books.
//
// Does not import three; the page passes its THREE in. Units are metres.
// Group origin = ground point under the post, +z = the side the door faces, y up.
//
//   const lib = await createLibrary({ THREE, books, coverUrl, showCovers, fonts, renderer });
//   scene.add(lib.group);  lib.hitTest(raycaster) -> {book} | {box:true} | null
//   lib.setHover(book|null);  lib.bounds;  lib.dispose();
//
// Books stand upright on the two shelves, spine toward the door and titles reading
// top to bottom, newest first from the top shelf's left end; the last book on a
// shelf leans on its neighbour when there is room.

const IN = 0.0254;          // metres per inch
const BOOK_SCALE = 1.5;     // books are drawn 1.5x real size so spines read from ~1.8 m
const MAX_BOOKS = 16;

// Box dimensions (metres)
const BW = 0.84;            // outer width of the body
const BD = 0.45;            // outer depth of the body
const TW = 0.022;           // wall thickness
const POST_H = 1.0;         // top of post = underside of the box
const FLOOR_T = 0.03;       // bottom plate
const EAVE = 1.93;          // top of the side walls (each shelf clears a 9.4 in book at 1.5x)
const RISE = 0.26;          // gable rise above the eave
const OVER = 0.06;          // roof overhang (sides)
const OVER_Z = 0.07;        // roof overhang (front and back)
const ROOF_T = 0.028;
const DOOR_T = 0.025;
const STILE = 0.035;        // door frame stile width
const RAIL = 0.04;          // door frame rail height
const DOOR_Y0 = POST_H + FLOOR_T + 0.005, DOOR_Y1 = EAVE - 0.015;
const MID = (DOOR_Y0 + RAIL + DOOR_Y1 - RAIL) / 2;          // centre of the middle rail
const FRONT = BD / 2;                                        // front face of the walls; the door sits in front of it
const GLASS_Z = FRONT + DOOR_T * 0.45;
const SPINE_GAP = 0.016;    // spines stand this far behind the glass
const SHELF_T = 0.02;
const LIFT = 0.008;         // shelf tops sit a little above the rails so bottom spines are not cut off from above
const FLOOR_TOP = DOOR_Y0 + RAIL + LIFT;
const SHELF_TOP = MID + RAIL / 2 + LIFT;
const CEIL = EAVE - 0.02;
const OPEN_HALF = BW / 2 - STILE - 0.008;                    // half width of what the glass shows

const WOOD = { wall: "#7d5d40", trim: "#6b4f36", roof: "#5a4030", post: "#5f4632", inside: "#3e2d20", shelf: "#6f5238", hinge: "#2f2a26", knob: "#b48a4c" };

// font key -> [weight, uppercase, letter tracking (em)]; weights match the page's loaded faces
const FONT_STYLE = {
  din: [600, true, 0.04], futura: [500, false, 0], avenir: [800, false, 0], impact: [400, false, 0.02],
  rockwell: [700, false, 0], phosphate: [400, true, 0.02], charter: [600, false, 0], gill: [600, false, 0],
};
const FALLBACK = { din: "sans-serif", futura: "sans-serif", avenir: "sans-serif", impact: "sans-serif", rockwell: "serif", phosphate: "sans-serif", charter: "serif", gill: "sans-serif" };

// stable pseudo-random 0..1 per book and salt
function wobble(id, salt) {
  let h = 2166136261;
  for (const c of String(id) + salt) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

function canvas2d(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
  return [c, c.getContext("2d")];
}

function loadImage(src) {
  return new Promise((ok) => {
    if (!src) return ok(null);
    const i = new Image();
    i.crossOrigin = "anonymous";   // remote covers must not taint the canvases we upload
    i.decoding = "async";
    // decode off the main thread before drawImage needs the pixels (it would decode synchronously)
    i.onload = () => { const d = i.decode ? i.decode() : Promise.resolve(); d.catch(() => {}).then(() => ok(i.naturalWidth ? i : null)); };
    i.onerror = () => ok(null);
    i.src = src;
  });
}

// ---------- geometry builder: quads grouped by material, flat normals, explicit uvs ----------
class Builder {
  constructor(n) { this.parts = Array.from({ length: n }, () => ({ p: [], u: [], c: [] })); }
  quad(mi, v, uv = [[0, 0], [1, 0], [1, 1], [0, 1]], col = null) {
    const P = this.parts[mi];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      P.p.push(...v[k]); P.u.push(...uv[k]);
      if (col) P.c.push(col.r, col.g, col.b);
    }
  }
  tri(mi, v, col = null) {
    const P = this.parts[mi];
    for (const k of [0, 1, 2]) { P.p.push(...v[k]); P.u.push(0, 0); if (col) P.c.push(col.r, col.g, col.b); }
  }
  // axis-aligned box; skip = {px,nx,py,ny,pz,nz: true} omits faces; uvs(face, corners) may override uvs
  box(mi, [x0, y0, z0], [x1, y1, z1], { skip = {}, uvs = null, col = null, mat = {} } = {}) {
    const F = {
      px: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      nx: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
      py: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
      ny: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      pz: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      nz: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    };
    for (const f in F) {
      if (skip[f]) continue;
      const m = mat[f] ?? mi;
      this.quad(m, F[f], uvs ? uvs(f, F[f]) : undefined, typeof col === "function" ? col(f, F[f]) : col);
    }
  }
  build(THREE, withColor = false) {
    const g = new THREE.BufferGeometry(), pos = [], uv = [], col = [];
    let start = 0;
    this.parts.forEach((P, i) => {
      pos.push(...P.p); uv.push(...P.u); if (withColor) col.push(...P.c);
      const n = P.p.length / 3;
      if (n) g.addGroup(start, n, i);
      start += n;
    });
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    if (withColor) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

// ---------- spine texture ----------
const SPINE_PX = 768;   // canvas width along the spine

function drawSpine(ctx, c, b, art, fonts) {
  const s = b.spine || {}, Lin = b.height_in, Tin = b.thickness_in, k = c.width / Lin;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = s.bg || "#5b5b5b"; ctx.fillRect(0, 0, c.width, c.height);
  let left = 0.28 * k;
  if (art) {
    const artW = 0.95 * k;
    const [cx, cy, w] = Array.isArray(s.art) && s.art.length === 3 ? s.art : [0.5, 0.4, 0.7];
    const sw = Math.min(1, w) * art.width, sh = Math.min(sw * c.height / artW, art.height);
    const sx = Math.max(0, Math.min(art.width - sw, cx * art.width - sw / 2));
    const sy = Math.max(0, Math.min(art.height - sh, cy * art.height - sh / 2));
    ctx.drawImage(art, sx, sy, sw, sh, 0, 0, artW, c.height);
    left = artW + 0.2 * k;
  }
  const key = FONT_STYLE[s.font] ? s.font : "avenir";
  const [weight, upper, track] = FONT_STYLE[key];
  const family = (fonts && fonts[key]) || FALLBACK[key];
  const say = (t) => (upper ? String(t).toUpperCase() : String(t));
  const set = (px) => { ctx.font = `${weight} ${px}px ${family}`; if ("letterSpacing" in ctx) ctx.letterSpacing = px * track + "px"; };
  const measure = (t, px) => { set(px); return ctx.measureText(t).width; };
  const right = c.width - 0.28 * k, room = right - left;
  const title = say(b.title || ""), author = say(b.author || "");
  let px = Math.min(Tin * 0.6, 0.5) * k;
  while (px > 9 && measure(title, px) + measure(author, px * 0.6) + 0.3 * k > room) px -= 1;
  const put = (t, size, at, color, align) => {   // centred on the letters, whatever the font's box
    set(size); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
    const m = ctx.measureText("H");
    ctx.fillText(t, at, c.height / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  };
  put(title, px, left, s.ink || "#ffffff", "left");
  put(author, px * 0.6, right, s.accent || s.ink || "#dddddd", "right");
  // a little roundness and wear: darker along the long edges
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  const edge = b.format === "hardcover" ? 0.22 : 0.14;
  g.addColorStop(0, `rgba(0,0,0,${edge})`); g.addColorStop(0.18, "rgba(0,0,0,0)");
  g.addColorStop(0.82, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${edge})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
}

function pageTexture(THREE) {
  const [c, x] = canvas2d(64, 64);
  x.fillStyle = "#efe6d1"; x.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    x.fillStyle = `rgba(120,95,60,${0.06 + ((y * 37) % 7) * 0.012})`; x.fillRect(0, y, 64, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function glassTexture(THREE) {
  const [c, x] = canvas2d(128, 256);
  x.fillStyle = "rgba(200,222,230,0.035)"; x.fillRect(0, 0, 128, 256);
  const streak = (x0, w, a) => {
    x.save(); x.translate(64, 128); x.rotate(-0.5); x.translate(-64, -128);
    const g = x.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, `rgba(255,255,255,${a})`); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(x0, -200, w, 700); x.restore();
  };
  streak(14, 30, 0.1); streak(52, 10, 0.07);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function plaqueTexture(THREE) {
  const [c, x] = canvas2d(512, 128);
  x.fillStyle = "#efe4cc"; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = "#5a4030"; x.lineWidth = 6; x.strokeRect(10, 10, 492, 108);
  x.fillStyle = "#3b2a1e"; x.textAlign = "center"; x.textBaseline = "middle";
  let px = 50;
  const fit = () => { x.font = `600 ${px}px Georgia, serif`; if ("letterSpacing" in x) x.letterSpacing = px * 0.1 + "px"; return x.measureText("RECENTLY READ").width; };
  while (px > 20 && fit() > 430) px -= 2;
  x.fillText("RECENTLY READ", 256 + px * 0.05, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- layout: contiguous groups (newest first) onto the two shelves ----------
function partition(th, parts) {
  // minimise the longest row; groups stay in order
  const n = th.length, pre = [0];
  for (const t of th) pre.push(pre[pre.length - 1] + t);
  const best = Array.from({ length: parts + 1 }, () => new Array(n + 1).fill(Infinity));
  const cut = Array.from({ length: parts + 1 }, () => new Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let p = 1; p <= parts; p++)
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= i; j++) {
        const v = Math.max(best[p - 1][j], pre[i] - pre[j]);
        if (v < best[p][i] - 1e-12) { best[p][i] = v; cut[p][i] = j; }
      }
  const groups = []; let i = n;
  for (let p = parts; p >= 1; p--) { const j = cut[p][i]; groups.unshift([j, i]); i = j; }
  return { groups, tallest: best[parts][n] };
}

export async function createLibrary({ THREE, books = [], coverUrl = () => null, showCovers = true, fonts = {}, renderer = null }) {
  const aniso = renderer?.capabilities?.getMaxAnisotropy?.() || 1;
  const group = new THREE.Group();
  group.name = "little-free-library";
  const disposables = new Set();
  const own = (x) => { disposables.add(x); return x; };
  let disposed = false;

  // ---------- the box ----------
  const woodMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const C = (h) => new THREE.Color(h);
  const inner = { x0: -BW / 2 + TW, x1: BW / 2 - TW, y0: POST_H + FLOOR_T, y1: CEIL, z0: -BD / 2 + TW, z1: FRONT };
  const inside = ([x, y, z]) => x > inner.x0 - 1e-4 && x < inner.x1 + 1e-4 && y > inner.y0 - 1e-4 && y < inner.y1 + 1e-4 && z > inner.z0 - 1e-4 && z < inner.z1 - 1e-3;
  const centroid = (v) => [0, 1, 2].map((a) => (v[0][a] + v[1][a] + v[2][a] + v[3][a]) / 4);
  const wb = new Builder(1);
  // faces that look into the box are darker, so it reads as a box with books in it
  const tone = (hex, dark = WOOD.inside) => { const a = C(hex), d = C(dark); return (f, v) => (inside(centroid(v)) ? d : a); };
  const box = (lo, hi, hex, opt = {}) => wb.box(0, lo, hi, { col: tone(hex, opt.dark), ...opt });

  // post, foot and braces
  box([-0.045, 0, -0.045], [0.045, POST_H, 0.045], WOOD.post);
  box([-0.11, 0, -0.11], [0.11, 0.04, 0.11], WOOD.trim);
  {
    const brace = (s) => {   // diagonal brace from post to underside, as a slanted box
      const g = new THREE.BoxGeometry(0.035, 0.36, 0.05).toNonIndexed();
      g.rotateZ(-s * 0.72); g.translate(s * 0.165, POST_H - 0.14, 0);
      const p = g.attributes.position, col = C(WOOD.post);
      for (let i = 0; i < p.count; i += 3) wb.tri(0, [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]), col);
      g.dispose();
    };
    brace(1); brace(-1);
  }
  // bottom plate with a lip, walls, back, ceiling
  box([-BW / 2 - 0.02, POST_H, -BD / 2 - 0.02], [BW / 2 + 0.02, POST_H + FLOOR_T, FRONT + DOOR_T + 0.015], WOOD.trim);
  box([-BW / 2, POST_H + FLOOR_T, -BD / 2], [-BW / 2 + TW, EAVE, FRONT], WOOD.wall);
  box([BW / 2 - TW, POST_H + FLOOR_T, -BD / 2], [BW / 2, EAVE, FRONT], WOOD.wall);
  box([-BW / 2 + TW, POST_H + FLOOR_T, -BD / 2], [BW / 2 - TW, EAVE, -BD / 2 + TW], WOOD.wall);
  box([-BW / 2 + TW, CEIL, -BD / 2 + TW], [BW / 2 - TW, EAVE, FRONT], WOOD.wall);
  // raised floor and the shelf; their tops sit just above the door rails
  box([inner.x0, POST_H + FLOOR_T, inner.z0], [inner.x1, FLOOR_TOP, FRONT - 0.004], WOOD.shelf, { dark: "#4a3626" });
  box([inner.x0, SHELF_TOP - SHELF_T, inner.z0], [inner.x1, SHELF_TOP, FRONT - 0.004], WOOD.shelf, { dark: "#4a3626" });
  // corner trim strips on the front edges of the walls
  box([-BW / 2 - 0.006, POST_H + FLOOR_T, FRONT - 0.03], [-BW / 2 + 0.012, EAVE, FRONT + 0.002], WOOD.trim);
  box([BW / 2 - 0.012, POST_H + FLOOR_T, FRONT - 0.03], [BW / 2 + 0.006, EAVE, FRONT + 0.002], WOOD.trim);
  // gables (front and back triangles)
  {
    const col = C(WOOD.wall);
    for (const [z0, z1] of [[FRONT - TW, FRONT], [-BD / 2, -BD / 2 + TW]]) {
      const a = [-BW / 2, EAVE, 0], b = [BW / 2, EAVE, 0], t = [0, EAVE + RISE, 0];
      const at = (p, z) => [p[0], p[1], z];
      wb.tri(0, [at(a, z1), at(b, z1), at(t, z1)], col);
      wb.tri(0, [at(b, z0), at(a, z0), at(t, z0)], col);
    }
    // eave trim board across the front, under the roof
    box([-BW / 2 - 0.01, EAVE - 0.012, FRONT - 0.005], [BW / 2 + 0.01, EAVE + 0.02, FRONT + 0.02], WOOD.trim);
  }
  // roof: two boards and a ridge cap
  {
    const half = BW / 2 + OVER, ang = Math.atan2(RISE, BW / 2), len = half / Math.cos(ang) + 0.012;
    const depth = BD + 2 * OVER_Z;
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(len, ROOF_T, depth).toNonIndexed();
      g.rotateZ(-s * ang);
      // the board's top-inner edge sits on the ridge line
      const ridgeY = EAVE + RISE + ROOF_T / Math.cos(ang) * 0.5;
      g.translate(s * (len / 2) * Math.cos(ang), ridgeY - (len / 2) * Math.sin(ang), 0);
      const p = g.attributes.position;
      const roofCol = C(WOOD.roof), under = C("#4b3527");
      for (let i = 0; i < p.count; i += 3) {
        const v = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]);
        const n = new THREE.Vector3().subVectors(new THREE.Vector3(...v[1]), new THREE.Vector3(...v[0]))
          .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...v[2]), new THREE.Vector3(...v[0])));
        wb.tri(0, v, n.y < -0.1 ? under : roofCol);
      }
      g.dispose();
    }
    box([-0.035, EAVE + RISE + ROOF_T * 0.6, -depth / 2 - 0.005], [0.035, EAVE + RISE + ROOF_T * 0.6 + 0.035, depth / 2 + 0.005], WOOD.trim);
  }
  // door: frame (stiles, three rails), hinges, knob
  const dz0 = FRONT, dz1 = FRONT + DOOR_T, dx0 = -BW / 2 + 0.004, dx1 = BW / 2 - 0.004;
  box([dx0, DOOR_Y0, dz0], [dx0 + STILE, DOOR_Y1, dz1], WOOD.trim);
  box([dx1 - STILE, DOOR_Y0, dz0], [dx1, DOOR_Y1, dz1], WOOD.trim);
  box([dx0 + STILE, DOOR_Y0, dz0], [dx1 - STILE, DOOR_Y0 + RAIL, dz1], WOOD.trim);
  box([dx0 + STILE, DOOR_Y1 - RAIL, dz0], [dx1 - STILE, DOOR_Y1, dz1], WOOD.trim);
  box([dx0 + STILE, MID - RAIL / 2, dz0], [dx1 - STILE, MID + RAIL / 2, dz1], WOOD.trim);
  for (const y of [DOOR_Y0 + 0.07, DOOR_Y1 - 0.07]) box([dx0 - 0.008, y - 0.03, dz1 - 0.012], [dx0 + 0.02, y + 0.03, dz1 + 0.003], WOOD.hinge);
  box([dx1 - STILE / 2 - 0.011, MID - 0.011, dz1], [dx1 - STILE / 2 + 0.011, MID + 0.011, dz1 + 0.012], WOOD.trim);
  box([dx1 - STILE / 2 - 0.016, MID - 0.016, dz1 + 0.012], [dx1 - STILE / 2 + 0.016, MID + 0.016, dz1 + 0.03], WOOD.knob);

  const boxMesh = new THREE.Mesh(own(wb.build(THREE, true)), woodMat);
  boxMesh.name = "library-box";
  group.add(boxMesh);

  // glass panes (two, either side of the middle rail)
  const glassTex = own(glassTexture(THREE));
  const glassMat = own(new THREE.MeshBasicMaterial({ map: glassTex, transparent: true, depthWrite: false, toneMapped: false }));
  const panes = [];
  for (const [y0, y1] of [[DOOR_Y0 + RAIL, MID - RAIL / 2], [MID + RAIL / 2, DOOR_Y1 - RAIL]]) {
    const w = dx1 - dx0 - 2 * STILE, h = y1 - y0;
    const m = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h)), glassMat);
    m.position.set((dx0 + dx1) / 2, (y0 + y1) / 2, GLASS_Z);
    m.renderOrder = 2;
    group.add(m); panes.push(m);
  }

  // plaque on the front gable
  const plaqueTex = own(plaqueTexture(THREE));
  plaqueTex.anisotropy = aniso;
  const plaque = new THREE.Mesh(own(new THREE.PlaneGeometry(0.3, 0.075)), own(new THREE.MeshLambertMaterial({ map: plaqueTex, emissive: 0xffffff, emissiveMap: plaqueTex, emissiveIntensity: 0.25 })));
  plaque.position.set(0, EAVE + 0.075, FRONT + 0.006);
  group.add(plaque);

  // ---------- books ----------
  const valid = books.filter((b) => b && b.height_in > 0 && b.width_in > 0 && b.thickness_in > 0);
  const clearLow = SHELF_TOP - SHELF_T - FLOOR_TOP, clearHigh = Math.min(CEIL - 0.02, DOOR_Y1 - RAIL - 0.008) - SHELF_TOP;
  const headroom = Math.min(clearLow, clearHigh) - 0.012;
  const longest = Math.max(0.1, ...valid.slice(0, MAX_BOOKS).map((b) => b.height_in * IN));
  const scale = Math.min(BOOK_SCALE, headroom / longest);
  const u = IN * scale;
  const ROW_X0 = -OPEN_HALF + 0.012, ROW_W = 2 * OPEN_HALF - 0.024, GAP = 0.0015;
  const list = valid.filter((b) => b.thickness_in * u <= ROW_W);
  let n = Math.min(MAX_BOOKS, list.length), layout = null;
  for (; n > 0; n--) {
    layout = partition(list.slice(0, n).map((b) => b.thickness_in * u + GAP), 2);
    if (layout.tallest <= ROW_W) break;
  }
  if (!n) layout = null;
  const shown = list.slice(0, n);
  const shelfY = [SHELF_TOP, FLOOR_TOP];   // top shelf first
  const paperTex = own(pageTexture(THREE));
  const paperMat = own(new THREE.MeshLambertMaterial({ map: paperTex, color: 0xffffff }));
  const fontKeys = new Set(), entries = [];

  // load the cover images first; any that fail just leave the art off
  const imgs = showCovers ? await Promise.all(shown.map((b) => { let src = null; try { src = coverUrl(b); } catch { src = null; } return loadImage(src); })) : shown.map(() => null);
  if (disposed) return null;

  shown.forEach((b, i) => {
    const hard = b.format === "hardcover";
    const L = b.height_in * u, W = b.width_in * u, T = b.thickness_in * u;
    const t = (hard ? 0.1 : 0.02) * u, inset = (hard ? 0.13 : 0.015) * u, bulge = hard ? 0.06 * u : 0;
    const x = L / 2, z = W / 2;

    // spine canvas
    const [sc, sx] = canvas2d(SPINE_PX, Math.max(40, Math.round(SPINE_PX * T / L)));
    const img = imgs[i];
    let cover = null;
    if (img) {   // keep cover textures modest
      const k = Math.min(1, 512 / img.naturalHeight);
      const [cc, cx] = canvas2d(img.naturalWidth * k, img.naturalHeight * k);
      cx.drawImage(img, 0, 0, cc.width, cc.height);
      cover = cc;
    }
    drawSpine(sx, sc, b, cover, fonts);
    fontKeys.add(FONT_STYLE[b.spine?.font] ? b.spine.font : "avenir");
    const spineTex = own(new THREE.CanvasTexture(sc));
    spineTex.colorSpace = THREE.SRGBColorSpace; spineTex.anisotropy = aniso;
    const spineMat = own(new THREE.MeshLambertMaterial({ map: spineTex, emissive: 0xffffff, emissiveMap: spineTex, emissiveIntensity: 0.32, flatShading: true }));
    const bg = new THREE.Color(b.spine?.bg || "#5b5b5b");
    const clothMat = own(new THREE.MeshLambertMaterial({ color: bg, flatShading: true }));
    let coverMat = clothMat;
    if (cover) {
      const ct = own(new THREE.CanvasTexture(cover));
      ct.colorSpace = THREE.SRGBColorSpace; ct.anisotropy = aniso;
      coverMat = own(new THREE.MeshLambertMaterial({ map: ct, emissive: 0xffffff, emissiveMap: ct, emissiveIntensity: 0.12 }));
    }

    // 0 spine, 1 cover, 2 cloth, 3 paper
    const B = new Builder(4);
    const coverUv = (f, v) => (f === "py" ? v.map(([px, , pz]) => [0.5 - pz / W, 0.5 - px / L]) : undefined);
    B.box(2, [-x, T - t, -z], [x, T, z], { skip: { pz: true }, mat: { py: 1 }, uvs: coverUv });
    B.box(2, [-x, 0, -z], [x, t, z], { skip: { pz: true } });
    const paperUv = (f, v) => v.map(([px, py, pz]) => (f === "px" || f === "nx" ? [pz * 12, py * 160] : [px * 12, py * 160]));
    B.box(3, [-x + inset, t, -z + inset], [x - inset, T - t, z - 0.004 * scale], { skip: { py: true, ny: true, pz: true }, uvs: paperUv });
    // spine: rounded on hardcovers
    const seg = bulge ? 4 : 1, i0 = z - 0.1 * u;
    const at = (k) => { const s = (k / seg) * 2 - 1; return { y: (T * k) / seg, z: z + bulge * (1 - s * s) }; };
    for (let k = 0; k < seg; k++) {
      const a = at(k), c = at(k + 1), va = k / seg, vc = (k + 1) / seg;
      B.quad(0, [[-x, a.y, a.z], [x, a.y, a.z], [x, c.y, c.z], [-x, c.y, c.z]], [[0, va], [1, va], [1, vc], [0, vc]]);
      B.quad(2, [[x, a.y, a.z], [x, a.y, i0], [x, c.y, i0], [x, c.y, c.z]]);
      B.quad(2, [[-x, a.y, i0], [-x, a.y, a.z], [-x, c.y, c.z], [-x, c.y, i0]]);
    }
    const geo = own(B.build(THREE));
    const mesh = new THREE.Mesh(geo, [spineMat, coverMat, clothMat, paperMat]);
    mesh.name = "book-" + b.id;
    mesh.userData.book = b;
    entries.push({ b, mesh, spineMat, coverMat, sc, sx, spineTex, cover, L, W, T, bulge });
  });

  // stand them up: the flat book (length along x, thickness up y) turns -90 deg about z,
  // so it runs from y=-L/2 to L/2 with its left face at x=0 and its spine still toward +z
  const LEAN = 0.2;
  layout?.groups.forEach(([j0, j1], s) => {
    const floor = shelfY[s];
    let x = ROW_X0, prev = null;
    for (let j = j0; j < j1; j++) {   // newest at the left
      const e = entries[j], b = e.b;
      const jz = (wobble(b.id, "z") - 0.5) * 0.012;
      const yaw = (wobble(b.id, "r") - 0.5) * 0.06;
      let tilt = 0;
      if (j === j1 - 1 && prev && j1 - j0 > 1) {   // the last book leans left if it has the room
        const reach = prev.L >= e.L * Math.cos(LEAN) ? e.L * Math.sin(LEAN) : prev.L * Math.tan(LEAN);
        if (x + reach + e.T * Math.cos(LEAN) <= ROW_X0 + ROW_W) { tilt = LEAN; x += reach; }
      }
      // with tilt, the bottom-left corner stays at (x, floor)
      const front = FRONT - SPINE_GAP - e.bulge - Math.abs(Math.sin(yaw)) * e.T / 2;
      e.base = new THREE.Vector3(x - (e.L / 2) * Math.sin(tilt), floor + (e.L / 2) * Math.cos(tilt), front - e.W / 2 + jz - 0.006);
      e.mesh.rotation.set(0, yaw, -Math.PI / 2 + tilt);
      e.mesh.position.copy(e.base);
      e.yaw = yaw;
      x += e.T + GAP;
      prev = e;
      group.add(e.mesh);
    }
  });

  // ---------- fonts: draw now, redraw when the faces arrive ----------
  const redraw = () => {
    if (disposed) return;
    for (const e of entries) { drawSpine(e.sx, e.sc, e.b, e.cover, fonts); e.spineTex.needsUpdate = true; }
  };
  if (typeof document !== "undefined" && document.fonts?.load) {
    const loads = [...fontKeys].map((k) => {
      const fam = fonts?.[k]; if (!fam) return Promise.resolve();
      return document.fonts.load(`${FONT_STYLE[k][0]} 40px ${fam}`, "AaBbQq").catch(() => {});
    });
    let loaded = false;
    const all = Promise.all(loads).then(() => { loaded = true; });
    await Promise.race([all, new Promise((r) => setTimeout(r, 2500))]);
    if (disposed) return null;
    redraw();
    if (!loaded) all.then(redraw);   // only when the faces came after the 2.5 s wait
  }

  // ---------- hover (a short tween, self-stopping) ----------
  let hover = null, raf = 0, last = 0;
  const tick = (now) => {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    let busy = false;
    for (const e of entries) {
      const want = e.b === hover ? 1 : 0;
      e.out = e.out ?? 0;
      if (Math.abs(want - e.out) > 1e-3) { e.out += (want - e.out) * (1 - Math.exp(-dt * 16)); busy = true; } else e.out = want;
      e.mesh.position.set(e.base.x, e.base.y + e.out * 0.004, e.base.z + e.out * 0.013);
      e.mesh.rotation.y = e.yaw * (1 - e.out * 0.6);
      e.spineMat.emissiveIntensity = 0.32 + e.out * 0.6;
      if (e.coverMat.emissiveMap) e.coverMat.emissiveIntensity = 0.12 + e.out * 0.4;
    }
    if (busy && !disposed) raf = requestAnimationFrame(tick); else last = 0;
  };
  function setHover(book) {
    const b = book && entries.find((e) => e.b === book || (book.id != null && e.b.id === book.id))?.b || null;
    if (b === hover) return;
    hover = b;
    if (!raf && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(tick);
  }

  // ---------- picking ----------
  const bookMeshes = entries.map((e) => e.mesh);
  function hitTest(raycaster) {
    group.updateMatrixWorld();
    const hits = raycaster.intersectObjects([...bookMeshes, boxMesh, plaque], false);
    const first = hits[0];
    if (first && first.object.userData.book) return { book: first.object.userData.book };
    if (first) return { box: true };
    if (raycaster.intersectObjects(panes, false).length) return { box: true };
    return null;
  }

  const height = EAVE + RISE + ROOF_T * 0.6 + 0.035;
  const bounds = {
    width: BW + 2 * OVER, height, depth: BD + 2 * OVER_Z,
    doorCenter: new THREE.Vector3(0, MID, FRONT + DOOR_T),
    scale, shown: shown.length,
  };

  function dispose() {
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    group.removeFromParent();
    for (const d of disposables) d.dispose?.();
    disposables.clear();
  }

  return { group, hitTest, setHover, bounds, dispose };
}
