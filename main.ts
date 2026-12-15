// Deny Everything: The Golden Retriever Sofa Cushion Contest
// A deterministic editorial cartoon drawn entirely in code.
// Pure TypeScript + node:zlib PNG encoder. No network, no external assets.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

// ---------- PNG encoder ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(w: number, h: number, rgba: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (1 + w * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- Canvas (2x supersampled, downsampled for smooth edges) ----------
const W = 1024, H = 1024, SS = 2;
const CW = W * SS, CH = H * SS;
const px = new Uint8ClampedArray(CW * CH * 4);

type Col = [number, number, number, number?];
const C = (hex: string, a = 255): Col => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), a,
];

function blend(x: number, y: number, col: Col) {
  if (x < 0 || y < 0 || x >= CW || y >= CH) return;
  const i = (y * CW + x) * 4;
  const a = (col[3] ?? 255) / 255;
  px[i] = col[0] * a + px[i] * (1 - a);
  px[i + 1] = col[1] * a + px[i + 1] * (1 - a);
  px[i + 2] = col[2] * a + px[i + 2] * (1 - a);
  px[i + 3] = 255;
}
// generic shape fill: test(cx,cy) in 1024-space over a bounding box
function shape(x0: number, y0: number, x1: number, y1: number, test: (x: number, y: number) => boolean, col: Col) {
  const sx0 = Math.max(0, Math.floor(x0 * SS)), sx1 = Math.min(CW - 1, Math.ceil(x1 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS)), sy1 = Math.min(CH - 1, Math.ceil(y1 * SS));
  for (let y = sy0; y <= sy1; y++)
    for (let x = sx0; x <= sx1; x++)
      if (test((x + 0.5) / SS, (y + 0.5) / SS)) blend(x, y, col);
}
function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const r = Math.max(rx, ry);
  shape(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    return u * u + v * v <= 1;
  }, col);
}
// ellipse with a bold cartoon outline
function ellO(cx: number, cy: number, rx: number, ry: number, col: Col, line: Col, lw = 7, rot = 0) {
  ellipse(cx, cy, rx + lw / 2, ry + lw / 2, line, rot);
  ellipse(cx, cy, rx - lw / 2, ry - lw / 2, col, rot);
}
function rrect(x: number, y: number, w: number, h: number, r: number, col: Col) {
  shape(x, y, x + w, y + h, (pxx, pyy) => {
    const qx = Math.max(x + r - pxx, 0, pxx - (x + w - r));
    const qy = Math.max(y + r - pyy, 0, pyy - (y + h - r));
    return qx * qx + qy * qy <= r * r;
  }, col);
}
function rrectO(x: number, y: number, w: number, h: number, r: number, col: Col, line: Col, lw = 7) {
  rrect(x - lw / 2, y - lw / 2, w + lw, h + lw, r + lw / 2, line);
  rrect(x + lw / 2, y + lw / 2, w - lw, h - lw, Math.max(2, r - lw / 2), col);
}
type Pt = [number, number];
function poly(pts: Pt[], col: Col) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  shape(x0, y0, x1, y1, (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, col);
}
function segDist(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  const ex = a[0] + t * dx - x, ey = a[1] + t * dy - y;
  return Math.hypot(ex, ey);
}
function line(a: Pt, b: Pt, w: number, col: Col) {
  shape(Math.min(a[0], b[0]) - w, Math.min(a[1], b[1]) - w, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w,
    (x, y) => segDist(x, y, a, b) <= w / 2, col);
}
function polyline(pts: Pt[], w: number, col: Col, close = false) {
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) line(pts[i], pts[(i + 1) % pts.length], w, col);
}
function polyO(pts: Pt[], col: Col, lineCol: Col, lw = 7) {
  poly(pts, col);
  polyline(pts, lw, lineCol, true);
}
// quadratic bezier sampled to points
function bez(a: Pt, c: Pt, b: Pt, n = 24): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, col: Col) {
  const pts: Pt[] = [];
  const n = Math.max(8, Math.floor(Math.abs(a1 - a0) * r / 6));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  polyline(pts, w, col);
}
// deterministic pseudo-random for fluff scatter
let seed = 123456789;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// ---------- Palette ----------
const INK = C("#22303c");        // cartoon outline
const WALL = C("#f7e3bd");
const WALL_SH = C("#eed3a4");
const FLOOR = C("#c98a56");
const FLOOR_LN = C("#a96f3f");
const RUG = C("#b84a4a");
const RUG_IN = C("#cf6a5e");
const SOFA = C("#1e7a7d");
const SOFA_LT = C("#2a9d9a");
const SOFA_DK = C("#155e63");
const HOLE = C("#0e3f44");
const DOG = C("#eda93f");
const DOG_DK = C("#cf8427");
const DOG_SH = C("#dd9430");
const CREAM = C("#fff0d2");
const FLUFF = C("#ffffff");
const FLUFF_SH = C("#d9e6ee");
const FLUFF_LN = C("#8fa9ba");
const NOSE = C("#33302e");
const PINK = C("#f2a49a");

// a puffy cloud of stuffing: union of circles, outlined
function fluff(cx: number, cy: number, s: number, n = 7) {
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.7;
    const d = s * (0.35 + rnd() * 0.4);
    blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.62, s * (0.42 + rnd() * 0.3)]);
  }
  blobs.push([cx, cy, s * 0.62]);
  for (const [x, y, r] of blobs) ellipse(x, y + 5, r + 4, r * 0.86 + 4, FLUFF_LN);
  for (const [x, y, r] of blobs) ellipse(x, y, r, r * 0.86, FLUFF);
  // soft inner shading arcs
  for (let i = 0; i < 3; i++) {
    const b = blobs[Math.floor(rnd() * blobs.length)];
    arc(b[0], b[1] + b[2] * 0.25, b[2] * 0.55, Math.PI * 0.15, Math.PI * 0.8, 5, FLUFF_SH);
  }
}
function tuft(x: number, y: number, r: number) {
  const b: [number, number, number][] = [[0, 0, 1], [-0.62, 0.22, 0.58], [0.58, 0.3, 0.52], [-0.25, -0.42, 0.55], [0.42, -0.3, 0.44]];
  for (const [dx, dy, k] of b) ellipse(x + dx * r, y + dy * r + 3, r * k + 3.5, r * k * 0.82 + 3.5, FLUFF_LN);
  for (const [dx, dy, k] of b) ellipse(x + dx * r, y + dy * r, r * k, r * k * 0.82, FLUFF);
}

// ---------- Room ----------
rrect(0, 0, W, H, 0, WALL);
// subtle wall panel stripes
for (let x = 64; x < W; x += 128) rrect(x, 0, 34, 806, 0, C("#f2d9ac", 160));
rrect(0, 782, W, 26, 0, C("#fff6e3"));            // baseboard
line([0, 782], [W, 782], 6, C("#d9bd8d"));
rrect(0, 808, W, H - 808, 0, FLOOR);              // floor
for (let y = 856; y < H; y += 52) line([0, y], [W, y], 5, FLOOR_LN);
for (let i = 0; i < 7; i++) line([i * 170 + 40, 808 + (i % 3) * 52], [i * 170 + 40, 860 + (i % 3) * 52], 5, FLOOR_LN);

// crooked picture frame (collateral damage), tilted hard
{
  const cx = 178, cy = 168, ang = -0.21, cs = Math.cos(ang), sn = Math.sin(ang);
  const T = (x: number, y: number): Pt => [cx + x * cs - y * sn, cy + x * sn + y * cs];
  polyO([T(-108, -82), T(108, -82), T(108, 82), T(-108, 82)], C("#8a5a33"), INK, 7);
  poly([T(-88, -62), T(88, -62), T(88, 62), T(-88, 62)], C("#bfe0ea"));
  // little landscape inside, also sliding
  poly([T(-88, 62), T(-30, -6), T(18, 62)], C("#5f9e6e"));
  poly([T(-6, 62), T(46, 2), T(88, 62)], C("#4c8a5c"));
  const sun = T(52, -34); ellipse(sun[0], sun[1], 17, 17, C("#f6c453"));
  line(T(0, -82), T(0, -128), 5, C("#8a5a33"));   // hanging wire, one nail
  ellipse(cx, cy - 132, 7, 7, INK);
}
// small round clock, hands spun — time of the crime
{
  ellO(858, 150, 62, 62, C("#fff6e3"), INK, 8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    line([858 + Math.cos(a) * 48, 150 + Math.sin(a) * 48], [858 + Math.cos(a) * 55, 150 + Math.sin(a) * 55], 5, INK);
  }
  line([858, 150], [858 + 30, 150 - 26], 8, INK);
  line([858, 150], [858 - 8, 150 + 42], 6, C("#b84a4a"));
  ellipse(858, 150, 8, 8, INK);
}

// rug
ellipse(512, 946, 452, 84, INK);
ellipse(512, 942, 446, 79, RUG);
ellipse(512, 942, 372, 60, RUG_IN);
ellipse(512, 942, 292, 44, RUG);

// ---------- Sofa ----------
ellipse(512, 902, 448, 44, C("#000000", 46));     // ground shadow
// backrest
rrectO(118, 348, 788, 330, 78, SOFA, INK, 9);
rrect(150, 378, 724, 92, 46, SOFA_LT);            // top sheen band
// back cushions (left & right intact, centre one sagging behind dog)
rrectO(158, 402, 252, 238, 44, SOFA_LT, SOFA_DK, 7);
rrectO(614, 402, 252, 238, 44, SOFA_LT, SOFA_DK, 7);
rrectO(398, 396, 228, 244, 44, C("#238b8a"), SOFA_DK, 7);
// tufting buttons on intact cushions
for (const bx of [220, 284, 348, 676, 740, 804])
  for (const by of [470, 556]) ellipse(bx, by, 9, 9, SOFA_DK);
// seat base
rrectO(108, 640, 808, 196, 52, SOFA, INK, 9);
// intact seat cushions left/right
rrectO(150, 626, 238, 104, 34, SOFA_LT, SOFA_DK, 7);
rrectO(636, 626, 238, 104, 34, SOFA_LT, SOFA_DK, 7);
// THE exploded centre cushion: dark torn cavity
polyO([[392, 640], [632, 640], [652, 716], [606, 748], [418, 748], [372, 712]], HOLE, INK, 7);
// sofa legs
rrectO(168, 826, 34, 58, 8, C("#7a4a26"), INK, 6);
rrectO(822, 826, 34, 58, 8, C("#7a4a26"), INK, 6);
// armrests
rrectO(64, 506, 128, 300, 56, SOFA, INK, 9);
rrectO(832, 506, 128, 300, 56, SOFA, INK, 9);
ellipse(128, 540, 52, 34, SOFA_LT);
ellipse(896, 540, 52, 34, SOFA_LT);

// burst seam: jagged torn fabric flaps peeling off the centre cushion
const flapL: Pt[] = [[400, 638], [296, 584], [330, 652], [258, 642], [322, 706], [268, 742], [392, 750], [408, 692]];
const flapR: Pt[] = [[624, 638], [728, 582], [694, 652], [766, 640], [702, 706], [756, 744], [632, 752], [616, 692]];
polyO(flapL, SOFA_LT, INK, 7);
polyO(flapR, SOFA_LT, INK, 7);
poly([[392, 652], [322, 612], [344, 664], [306, 664], [352, 706], [398, 724]], C("#e9f2ec"));
poly([[632, 652], [702, 610], [680, 664], [718, 662], [672, 706], [626, 726]], C("#e9f2ec"));
// ripped stitching dashes along the flaps
for (let i = 0; i < 5; i++) {
  line([392 - i * 4, 656 + i * 18], [378 - i * 4, 664 + i * 18], 5, C("#fff6e3"));
  line([632 + i * 4, 656 + i * 18], [646 + i * 4, 664 + i * 18], 5, C("#fff6e3"));
}
// a coil spring escaping on the right: stacked loops, unmistakable
for (let i = 0; i < 6; i++) {
  const cy = 690 - i * 27, cx = 712 + i * 6;
  arc(cx, cy, 30, Math.PI * 0.05, Math.PI * 1.05, 11, INK);
  arc(cx, cy, 30, Math.PI * 0.05, Math.PI * 1.05, 6, C("#c3d2dd"));
}
arc(750, 514, 30, Math.PI * 0.05, Math.PI * 1.05, 11, INK);
arc(750, 514, 30, Math.PI * 0.05, Math.PI * 1.05, 6, C("#c3d2dd"));

// stuffing erupting behind / around where the dog sits
fluff(392, 648, 74); fluff(636, 646, 76); fluff(512, 668, 88);
fluff(316, 700, 58); fluff(712, 700, 60);

// ---------- The accused: golden retriever, sitting proudly ----------
// tail thumping happily out the right side (zero remorse)
polyO([...bez([612, 756], [716, 782], [792, 706]), ...bez([792, 706], [806, 664], [764, 646]),
       ...bez([764, 646], [700, 632], [640, 682]), ...bez([640, 682], [618, 716], [612, 756])], DOG, INK, 8);
poly([...bez([748, 716], [776, 712], [792, 706]), ...bez([792, 706], [806, 664], [764, 646]),
      ...bez([764, 646], [744, 642], [736, 664]), ...bez([736, 664], [736, 694], [748, 716])], CREAM);
arc(788, 612, 40, -0.9, 0.1, 7, INK);   // wag motion above tail tip
arc(796, 600, 62, -0.85, -0.05, 7, INK);

// body: upright, chest out, planted in the wreckage
polyO([...bez([512, 452], [404, 470], [392, 620]), ...bez([392, 620], [388, 742], [452, 792]),
       ...bez([452, 792], [512, 812], [572, 792]), ...bez([572, 792], [636, 742], [632, 620]),
       ...bez([632, 620], [620, 470], [512, 452])], DOG, INK, 9);
// cream chest bib
poly([...bez([512, 486], [452, 520], [452, 640]), ...bez([452, 640], [456, 740], [512, 770]),
      ...bez([512, 770], [568, 740], [572, 640]), ...bez([572, 640], [572, 520], [512, 486])], CREAM);
// haunches splayed either side
ellO(404, 756, 74, 62, DOG_SH, INK, 8, 0.5);
ellO(620, 756, 74, 62, DOG_SH, INK, 8, -0.5);

// front legs straight down like a good boy, paws planted ON the fluff
rrectO(448, 648, 52, 158, 24, DOG, INK, 8);
rrectO(524, 648, 52, 158, 24, DOG, INK, 8);
ellO(474, 816, 46, 30, CREAM, INK, 8);
ellO(550, 816, 46, 30, CREAM, INK, 8);
for (const px0 of [474, 550]) for (const off of [-16, 0, 16])
  line([px0 + off, 800], [px0 + off, 820], 5, INK);
// hind paws peeking out sideways
ellO(356, 818, 52, 30, CREAM, INK, 8, -0.25);
ellO(668, 818, 52, 30, CREAM, INK, 8, 0.25);
for (const off of [-18, 0, 18]) {
  line([344 + off, 802], [340 + off, 822], 5, INK);
  line([656 + off, 802], [660 + off, 822], 5, INK);
}

// ----- head, tilted innocently, side-eye to viewer -----
const HX = 512, HY = 342, TILT = -0.13;
const csT = Math.cos(TILT), snT = Math.sin(TILT);
const HP = (x: number, y: number): Pt => [HX + x * csT - y * snT, HY + x * snT + y * csT];
// floppy ears first (behind skull)
{
  const earL: Pt[] = [...bez(HP(-108, -66), HP(-196, -40), HP(-192, 74)), ...bez(HP(-192, 74), HP(-184, 138), HP(-116, 132)),
                      ...bez(HP(-118, 168), HP(-96, 60), HP(-104, -30))];
  const earR: Pt[] = [...bez(HP(108, -66), HP(196, -40), HP(192, 74)), ...bez(HP(192, 74), HP(184, 138), HP(116, 132)),
                      ...bez(HP(118, 168), HP(96, 60), HP(104, -30))];
  polyO(earL, DOG_DK, INK, 9);
  polyO(earR, DOG_DK, INK, 9);
  // ear feathering strokes
  for (let i = 0; i < 3; i++) {
    polyline(bez(HP(-150 + i * 16, 20 + i * 8), HP(-158 + i * 16, 90), HP(-142 + i * 14, 118)), 6, C("#b06f1e"));
    polyline(bez(HP(150 - i * 16, 20 + i * 8), HP(158 - i * 16, 90), HP(142 - i * 14, 118)), 6, C("#b06f1e"));
  }
}
// skull
ellipse(HX, HY, 138, 128, INK, TILT);
ellipse(HX, HY, 130, 120, DOG, TILT);
// forehead sheen + cheek fluff tufts
{
  const [fx, fy] = HP(-38, -78); ellipse(fx, fy, 58, 34, C("#f7c05e"), TILT - 0.4);
}
// muzzle
{
  const [mx, my] = HP(0, 66);
  ellipse(mx, my, 84, 62, INK, TILT);
  ellipse(mx, my, 76, 54, CREAM, TILT);
  const [nx, ny] = HP(0, 30);
  ellipse(nx, ny, 34, 25, NOSE, TILT);
  const [hx2, hy2] = HP(-12, 20); ellipse(hx2, hy2, 11, 7, C("#8b857e"), TILT - 0.5);
  // philtrum + smug little closed smile, lifted on one side
  polyline(bez(HP(0, 52), HP(0, 66), HP(0, 76)), 6, INK);
  polyline(bez(HP(0, 76), HP(-30, 94), HP(-56, 82)), 7, INK);
  polyline(bez(HP(0, 76), HP(34, 98), HP(64, 78)), 7, INK);   // smirk rises higher right
  // guilty tongue tip poking out the corner
  const tongue: Pt[] = [...bez(HP(40, 88), HP(58, 92), HP(60, 112)), ...bez(HP(60, 112), HP(48, 128), HP(36, 112)),
                        ...bez(HP(36, 112), HP(32, 98), HP(40, 88))];
  polyO(tongue, PINK, INK, 6);
}
// eyes: big, round, pupils slid sideways at the viewer — "who, me?"
for (const s of [-1, 1]) {
  const [ex, ey] = HP(s * 58, -28);
  ellipse(ex, ey, 27, 31, INK, TILT);
  ellipse(ex, ey, 22, 26, C("#ffffff"), TILT);
  const [pxx, pyy] = HP(s * 58 - 11, -22);          // pupils glance left, at us
  ellipse(pxx, pyy, 12.5, 14.5, NOSE, TILT);
  const [gx, gy] = HP(s * 58 - 13, -32);
  ellipse(gx, gy, 4.5, 5.5, C("#ffffff"));
  // raised innocent brows
  polyline(bez(HP(s * 88, -82), HP(s * 58, -102), HP(s * 28, -86)), 9, DOG_DK);
}
// blush of the shameless
for (const s of [-1, 1]) { const [bx, by] = HP(s * 102, 34); ellipse(bx, by, 20, 12, C("#f2a49a", 150), TILT); }
// a crooked angel halo: butter wouldn't melt (it would)
{
  const [hx3, hy3] = HP(-6, -168);
  ellipse(hx3, hy3, 74, 22, C("#b8860b"), TILT + 0.16);
  ellipse(hx3, hy3, 74, 22, C("#f6c453"), TILT + 0.16);
  ellipse(hx3, hy3, 52, 13, WALL, TILT + 0.16);
}
// evidence: a puff of stuffing perched on his head + one stuck to an ear
{ const [tx, ty] = HP(46, -128); tuft(tx, ty, 34); }
{ const [tx, ty] = HP(-168, 128); tuft(tx, ty, 26); }
// ...and a strand dangling from the corner of his mouth
{
  const [mx, my] = HP(-58, 86);
  tuft(mx - 18, my + 34, 28);
}

// ---------- Foreground fluff: drifts, spill, airborne chaos ----------
// big drifts burying the seat front and spilling to the floor
fluff(238, 772, 74); fluff(786, 772, 74);
fluff(512, 902, 82, 9);
fluff(238, 876, 78); fluff(786, 876, 78);
fluff(128, 540, 44); fluff(896, 540, 44);          // on the armrests
fluff(356, 668, 52); fluff(668, 668, 52);          // either side of the dog
// floor piles
fluff(118, 946, 56); fluff(912, 946, 58); fluff(512, 968, 64, 8);
// airborne tufts everywhere — the explosion is still settling
const air: [number, number, number][] = [
  [96, 300, 26], [238, 96, 22], [420, 84, 26], [640, 70, 20], [790, 262, 28],
  [940, 380, 24], [70, 660, 24], [956, 680, 26], [300, 262, 20], [724, 150, 22],
  [150, 430, 20], [884, 452, 20], [512, 128, 18], [356, 168, 16], [676, 330, 18],
];
for (const [x, y, r] of air) tuft(x, y, r);
// tiny specks
for (let i = 0; i < 30; i++) {
  let x = 30 + rnd() * 964, y = 30 + rnd() * 560; const r = 2.5 + rnd() * 4.5;
  if (x > 330 && x < 694 && y > 180 && y < 830) x = x < 512 ? x - 300 : x + 300;
  ellipse(x, y, r + 2, r * 0.85 + 2, FLUFF_LN);
  ellipse(x, y, r, r * 0.85, FLUFF);
}
// a torn scrap of cushion fabric draped over his front paw — final evidence
polyO([[424, 784], [496, 772], [506, 802], [478, 796], [484, 830], [452, 812], [438, 834], [428, 808]], SOFA_LT, INK, 6);
line([442, 792], [456, 800], 5, C("#fff6e3"));
line([462, 788], [476, 796], 5, C("#fff6e3"));

// ---------- Downsample + write ----------
const out = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++)
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * CW + x * SS + dx) * 4;
        r += px[i]; g += px[i + 1]; b += px[i + 2];
      }
    const o = (y * W + x) * 4, n = SS * SS;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
const dir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(dir + "/entry.png", encodePNG(W, H, out));
console.log("entry.png written:", W, "x", H);
