// The world the background flies over: a board-game ring of 40 tiles in an open sea, each city tile carrying
// its landmark built from blocks at real proportions (very tall towers compressed so they fit the frame).
//
// Map: one cell = one block. Per cell there is a ground column (0..H) and optionally one floating span
// (FL..FH) above it — that is what lets arches, observation decks, eaves, bridges and outstretched arms
// exist in a heightmap. Each column also has a top colour, a wall colour and a wall pattern.

export const N = 1024, NM = N - 1, SH = 10
export const HMAX = 127
export const T = 44                       // board tile, cells
export const SIDE = 11 * T
export const B0 = (N - SIDE) >> 1, B1 = B0 + SIDE
export const BASE = 4                     // board ground height

// wall patterns
export const P_PLAIN = 0, P_GRASS = 1, P_WIN = 2, P_BAND = 3, P_BAND8 = 4, P_ARCH = 5, P_LAT = 6

export const rgb = (h) => {
  const n = parseInt(h.slice(1), 16)
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
}
export const shade = (c, f) => {
  const r = Math.min(255, (c & 255) * f) | 0, g = Math.min(255, ((c >> 8) & 255) * f) | 0, b = Math.min(255, ((c >> 16) & 255) * f) | 0
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0
}
export const mixc = (a, b, t) => {
  const k = 1 - t
  return (0xff000000 |
    ((((a >> 16) & 255) * k + ((b >> 16) & 255) * t) << 16) |
    ((((a >> 8) & 255) * k + ((b >> 8) & 255) * t) << 8) |
    ((a & 255) * k + (b & 255) * t)) >>> 0
}
export function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1, y * 2.1) * 0.27 + vnoise(x * 4.3, y * 4.3) * 0.15 + vnoise(x * 8.7, y * 8.7) * 0.08

export const C = Object.fromEntries(Object.entries({
  water: '#3a6fd8', water2: '#3367cf', grass: '#6cb33e', grass2: '#5aa236', forest: '#3e8a33', dirt: '#8a5a33', sand: '#e3d391',
  sand2: '#cfbd78', stone: '#8f8f8f', stone2: '#a9a9a9', granite: '#b3ab9b', white: '#f2f2f2', marble: '#eee8da', black: '#262626',
  red: '#c8352e', red2: '#a02a26', gold: '#f2c230', orange: '#e8862a', wood: '#8a5a32', leaves: '#3f8f2e', leaves2: '#4f9f38',
  glass: '#a9d7f0', glassD: '#4f7fa6', copper: '#6fb59a', iron: '#c9ccd1', dark: '#3b3b44', brick: '#a2533f', blue: '#3d56c9',
  purple: '#8a4fc0', pink: '#e58fb4', lime: '#8fd14f', snow: '#fafafa', brown: '#6b4a2e', teal: '#2f9b9b', navy: '#283a8a',
  yellow: '#f5dd4b', bronze: '#7d6448', bronzeD: '#3f3124', tokyo: '#e8521f', travertine: '#d9c8a2', arch: '#4a3b2a',
  lead: '#5f6e7c', gothic: '#d8c38f', gothicD: '#6f6248', roofY: '#e7b532', roofG: '#6a717b', dancheong: '#2f8f6b',
  palaceRed: '#b8312a', soapstone: '#e7e2d6', pyramid: '#d4b878', limestone: '#c9bfa5', sail: '#f5f3ec', sail2: '#e6e1d3',
}).map(([k, v]) => [k, rgb(v)]))

// ---- board: 40 tiles clockwise from the START corner (bottom right); k = 0 is a corner ----
// [name, english, builder, colour group]
export const SIDES = [
  { inner: [0, -1], ground: 'grass', tiles: [['출발', 'START', 'start'], ['타이베이', 'TAIPEI', 't101', 'pink'], ['', '', 'city'], ['베이징', 'BEIJING', 'forbidden', 'pink'], ['황금열쇠', 'GOLDEN KEY', 'key'], ['도쿄', 'TOKYO', 'tokyo', 'orange'], ['', '', 'city'], ['아그라', 'AGRA', 'taj', 'orange'], ['', '', 'park'], ['서울', 'SEOUL', 'namsan', 'red']] },
  { inner: [1, 0], ground: 'grass', tiles: [['무인도', 'DESERT ISLAND', 'island'], ['아테네', 'ATHENS', 'parthenon', 'lime'], ['', '', 'city'], ['로마', 'ROME', 'colosseum', 'lime'], ['황금열쇠', 'GOLDEN KEY', 'key'], ['파리', 'PARIS', 'eiffel', 'teal'], ['', '', 'park'], ['런던', 'LONDON', 'bigben', 'teal'], ['', '', 'city'], ['모스크바', 'MOSCOW', 'basil', 'blue']] },
  { inner: [0, 1], ground: 'sand', tiles: [['사회복지기금', 'FUND', 'fund'], ['카이로', 'CAIRO', 'pyramids', 'yellow'], ['', '', 'park'], ['두바이', 'DUBAI', 'burj', 'yellow'], ['황금열쇠', 'GOLDEN KEY', 'key'], ['시드니', 'SYDNEY', 'opera', 'gold'], ['', '', 'city'], ['리우데자네이루', 'RIO DE JANEIRO', 'christ', 'lime'], ['', '', 'park'], ['', '', 'city']] },
  { inner: [-1, 0], ground: 'grass', tiles: [['우주여행', 'SPACE TRAVEL', 'rocket'], ['뉴욕', 'NEW YORK', 'liberty', 'navy'], ['', '', 'city'], ['', '', 'park'], ['황금열쇠', 'GOLDEN KEY', 'key'], ['경복궁', 'GYEONGBOKGUNG', 'palace', 'purple'], ['', '', 'city'], ['', '', 'park'], ['', '', 'city'], ['서울', 'SEOUL', 'seoul', 'red']] },
]
function tileRect(s, k) {
  if (s === 0) return [B1 - (k + 1) * T, B1 - T]
  if (s === 1) return [B0, B1 - (k + 1) * T]
  if (s === 2) return [B0 + k * T, B0]
  return [B1 - T, B0 + k * T]
}

export function buildWorld() {
  const NN = N * N
  const H = new Uint8Array(NN), TOP = new Uint32Array(NN), SIDEC = new Uint32Array(NN), ALTC = new Uint32Array(NN), PAT = new Uint8Array(NN)
  const FL = new Uint8Array(NN), FH = new Uint8Array(NN), FTOP = new Uint32Array(NN), FSIDE = new Uint32Array(NN), FALT = new Uint32Array(NN), FPAT = new Uint8Array(NN)
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const at = (x, y) => (((y | 0) & NM) << SH) | ((x | 0) & NM)
  const clampH = (h) => Math.min(HMAX, Math.max(0, Math.round(h)))

  // ground column, replacing what is there
  const put = (x, y, h, top, side = top, pat = P_PLAIN, alt = 0) => {
    const i = at(x, y)
    h = clampH(h)
    if (FH[i] && h >= FL[i]) { h = Math.max(h, FH[i]); FH[i] = FL[i] = 0 }   // the span sits on the column now
    H[i] = h; TOP[i] = top; SIDEC[i] = side; PAT[i] = pat; ALTC[i] = alt
  }
  // ground column, only ever growing
  const raise = (x, y, h, top, side = top, pat = P_PLAIN, alt = 0) => { if (clampH(h) >= H[at(x, y)]) put(x, y, h, top, side, pat, alt) }
  // floating span lo..hi; merges with a span or a column it touches
  const fput = (x, y, lo, hi, top, side = top, pat = P_PLAIN, alt = 0) => {
    const i = at(x, y)
    lo = clampH(lo); hi = clampH(hi)
    if (hi <= H[i] || hi <= lo) return
    if (lo <= H[i] + 1) { raise(x, y, hi, top, side, pat, alt); return }
    if (FH[i]) {
      if (lo > FH[i] + 10 || hi < FL[i] - 10) return
      if (hi >= FH[i]) { FTOP[i] = top; FSIDE[i] = side; FPAT[i] = pat; FALT[i] = alt }
      FL[i] = Math.min(FL[i], lo); FH[i] = Math.max(FH[i], hi)
    } else { FL[i] = lo; FH[i] = hi; FTOP[i] = top; FSIDE[i] = side; FPAT[i] = pat; FALT[i] = alt }
  }
  const box = (x0, y0, w, d, h, top, side = top, pat, alt) => {
    for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + w; x++) raise(x, y, h, top, side, pat, alt)
  }
  const fbox = (x0, y0, w, d, lo, hi, top, side = top, pat, alt) => {
    for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + w; x++) fput(x, y, lo, hi, top, side, pat, alt)
  }
  const cbox = (cx, cy, r, h, top, side = top, pat, alt) => box(cx - r, cy - r, 2 * r + 1, 2 * r + 1, h, top, side, pat, alt)
  const disc = (cx, cy, r, h, top, side = top, pat, alt) => {
    const R = Math.ceil(r)
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + 0.5) raise(cx + x, cy + y, h, top, side, pat, alt)
  }
  const fdisc = (cx, cy, r, lo, hi, top, side = top, pat, alt) => {
    const R = Math.ceil(r)
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + 0.5) fput(cx + x, cy + y, lo, hi, top, side, pat, alt)
  }
  // a solid of revolution: radius R(t) for t = 0 (bottom) .. 1 (top); colour(dx, dy, z) may stripe it
  const revolve = (cx, cy, z0, h, R, top, side = top, pat, alt, colour) => {
    let rmax = 0
    for (let t = 0; t <= 1; t += 0.02) rmax = Math.max(rmax, R(t))
    const Rr = Math.ceil(rmax)
    for (let y = -Rr; y <= Rr; y++)
      for (let x = -Rr; x <= Rr; x++) {
        const d = Math.hypot(x, y)
        for (let z = h; z >= 0; z -= 0.5)
          if (R(z / h) >= d) {
            const [t2, s2] = colour ? colour(x, y, z) : [top, side]
            raise(cx + x, cy + y, z0 + z, t2, s2, pat, alt)
            break
          }
      }
  }
  // hipped roof over a rectangle: rises from the eave height inward; lo > 0 makes it overhang as a span
  const hip = (x0, y0, w, d, eave, rise, slope, top, side, lo = 0) => {
    for (let y = 0; y < d; y++)
      for (let x = 0; x < w; x++) {
        const e = Math.min(x, y, w - 1 - x, d - 1 - y)
        const h = eave + Math.min(rise, e * slope)
        const c = e === 0 ? shade(top, 0.85) : top
        if (lo) fput(x0 + x, y0 + y, lo, h, c, side)
        else raise(x0 + x, y0 + y, h, c, side)
      }
  }
  const oak = (x, y, g, s = 1) => {
    const t = Math.round(5 * s)
    raise(x, y, g + t + 4, C.leaves, C.wood)
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2 && hash(x + dx, y + dy) > 0.3) continue
        fput(x + dx, y + dy, g + t, g + t + 3 + (Math.abs(dx) < 2 && Math.abs(dy) < 2 ? 1 : 0), hash(x + dx * 3, y + dy) > 0.5 ? C.leaves : C.leaves2)
      }
  }
  const cypress = (x, y, g) => { raise(x, y, g + 7, C.forest) }
  // lattice tower (Eiffel, Tokyo): half-width w(z) = half0·e^(−z/k); below legTop only the four legs stand
  const lattice = (cx, cy, g, o) => {
    const R = Math.ceil(o.half0)
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const m = Math.max(Math.abs(x), Math.abs(y)) + 0.5, n = Math.min(Math.abs(x), Math.abs(y)) + 0.5
        if (m > o.half0) continue
        const zt = Math.min(o.H, o.k * Math.log(o.half0 / m))
        const zl = Math.min(o.legTop, o.k * Math.log(o.half0 / (n + o.legW)))
        if (zt <= 0.5) continue
        if (zl > 1.5) { if (zl < zt) fput(cx + x, cy + y, g + zl, g + zt, o.top, o.side, o.pat, o.alt) }
        else raise(cx + x, cy + y, g + zt, o.top, o.side, o.pat, o.alt)
      }
    for (const [z, extra, c] of o.decks || []) {   // platforms ring the tower at these heights
      const w = o.half0 * Math.exp(-z / o.k) + extra, Rw = Math.ceil(w)
      for (let y = -Rw; y <= Rw; y++) for (let x = -Rw; x <= Rw; x++) if (Math.max(Math.abs(x), Math.abs(y)) + 0.5 <= w) fput(cx + x, cy + y, g + z - 1, g + z + 1, c || o.top, c || o.side)
    }
  }
  const water = (x0, y0, w, d) => { for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + w; x++) put(x, y, 0, hash(x >> 2, y >> 2) > 0.5 ? C.water : C.water2) }

  // ---- sea and scattered islands, kept clear of the board ----
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = Math.max(B0 - 60 - x, x - B1 - 60, 0), dy = Math.max(B0 - 60 - y, y - B1 - 60, 0)
      const away = Math.min(1, Math.hypot(dx, dy) / 80)
      const land = away > 0 ? fbm(x / 120, y / 120) - 0.6 - (1 - away) * 0.4 : -1
      if (land > 0) {
        const h = 1 + Math.floor(land * 120)
        const top = h < 4 ? C.sand : h > 30 ? C.stone : h > 40 ? C.snow : C.grass
        put(x, y, Math.min(h, 46), top, top === C.grass ? C.dirt : shade(top, 0.8), top === C.grass ? P_GRASS : P_PLAIN)
      } else put(x, y, 0, hash(x >> 2, y >> 2) > 0.5 ? C.water : C.water2)
    }
  for (let i = 0; i < 2500; i++) {   // woods on the islands
    const x = (rand() * N) | 0, y = (rand() * N) | 0, g = H[at(x, y)]
    if (TOP[at(x, y)] === C.grass && g > 4 && g < 28) oak(x, y, g, 0.8 + rand() * 0.4)
  }

  // ---- centre island: two giant dice ----
  disc(N / 2, N / 2, 50, 3, C.sand, C.sand2)
  for (let i = 0; i < 14; i++) { const a = rand() * 6.28, r = 30 + rand() * 16; oak((N / 2 + Math.cos(a) * r) | 0, (N / 2 + Math.sin(a) * r) | 0, 3) }
  const die = (x0, y0, pips) => {
    box(x0, y0, 28, 28, 31, C.white, shade(C.white, 0.88))
    for (const [px, py] of pips) disc(x0 + px, y0 + py, 2.2, 31, C.red, shade(C.white, 0.88))
  }
  die(N / 2 - 34, N / 2 - 20, [[6, 6], [21, 6], [14, 14], [6, 21], [21, 21]])
  die(N / 2 + 8, N / 2 - 6, [[6, 6], [14, 14], [21, 21]])

  // ---- tile contents. (cx, cy) is the tile centre, g the ground height, inner the way to the board's middle ----
  const B = {
    city(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) if (Math.abs(x) <= 1 || Math.abs(y) <= 1) put(cx + x, cy + y, g, (x === 0 || y === 0) && ((x + y) & 3) < 2 ? C.white : C.dark, C.stone)
      for (let q = 0; q < 4; q++) {
        const qx = q & 1 ? 3 : -19, qy = q & 2 ? 3 : -19
        for (let i = 0; i < 2; i++) {
          const w = 6 + ((rand() * 4) | 0), d = 6 + ((rand() * 4) | 0), h = g + 10 + ((rand() * 26) | 0)
          const x0 = qx + (i ? 16 - w : 0), y0 = qy + (i ? 0 : 16 - d)
          const col = [C.marble, C.stone2, C.brick, C.iron, C.granite][(rand() * 5) | 0]
          box(cx + x0, cy + y0, w, d, h, shade(col, 0.85), col, P_WIN, C.glassD)
          if (rand() > 0.4) box(cx + x0 + 1, cy + y0 + 1, w - 2, d - 2, h + 4 + ((rand() * 8) | 0), shade(col, 0.85), col, P_WIN, C.glassD)   // setback
          box(cx + x0 + 1, cy + y0 + 1, 2, 2, H[at(cx + x0 + 1, cy + y0 + 1)] + 1, C.dark)   // plant on the roof
        }
      }
    },
    park(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) {
        const r = Math.hypot(x, y)
        if (r > 12 && r < 14) put(cx + x, cy + y, g, C.sand2, C.dirt)
      }
      disc(cx, cy, 7, g, C.water, C.water)
      for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) if (x * x + y * y <= 49) put(cx + x, cy + y, g - 1, C.water, C.stone)
      fbox(cx - 1, cy - 8, 3, 16, g + 1, g + 2, C.wood, C.brown)   // footbridge over the pond
      for (let i = 0; i < 12; i++) { const a = i * 0.52 + rand() * 0.3, r = 16 + rand() * 3; oak((cx + Math.cos(a) * r) | 0, (cy + Math.sin(a) * r) | 0, g, 0.9 + rand() * 0.4) }
    },
    start(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, ((x >> 2) + (y >> 2)) & 1 ? C.white : C.black, C.dark)
      for (let x = -12; x <= 12; x++) for (let y = -3; y <= 3; y++) put(cx + x, cy + y, g + 1, C.red, C.red2)
      for (let i = 0; i < 9; i++) for (let y = -i; y <= i; y++) put(cx - 20 + i, cy + y, g + 1, C.red, C.red2)   // arrow: the way round
      box(cx + 13, cy - 18, 4, 4, g + 24, C.red, C.red, P_BAND, C.white)
      box(cx + 13, cy + 15, 4, 4, g + 24, C.red, C.red, P_BAND, C.white)
      fbox(cx + 13, cy - 18, 4, 37, g + 20, g + 26, C.white, C.red, P_BAND, C.white)   // the gate's beam
    },
    island(cx, cy) {
      water(cx - 22, cy - 22, 44, 44)
      for (let y = -12; y <= 12; y++) for (let x = -14; x <= 14; x++) {
        const r = Math.hypot(x / 14, y / 11) + fbm((cx + x) / 6, (cy + y) / 6) * 0.3
        if (r < 1) put(cx + x, cy + y, r < 0.6 ? 3 : 2, C.sand, C.sand2)
      }
      const palm = (x, y, lean) => {
        for (let i = 0; i < 12; i++) fput(x + Math.round(i * lean), y, 2 + i, 3 + i, C.wood, C.brown)
        const tx = x + Math.round(12 * lean), z = 15
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]])
          for (let k = 1; k <= 4; k++) fput(tx + dx * k, y + dy * k, z - (k > 2 ? k - 2 : 0), z + 1 - (k > 2 ? k - 2 : 0), C.leaves2)
      }
      palm(cx - 3, cy - 2, 0.35); palm(cx + 4, cy + 3, -0.3)
      box(cx + 6, cy - 6, 4, 3, 5, C.gold, C.wood)                                   // a chest
      box(cx - 12, cy + 14, 9, 3, 2, C.wood, C.brown); raise(cx - 8, cy + 15, 9, C.white) // a boat and its mast
    },
    fund(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, (x + y) & 1 ? C.stone2 : C.granite, C.stone)
      disc(cx, cy, 12, g + 2, C.marble, C.granite); disc(cx, cy, 11, g + 1, C.water)
      for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) if (x * x + y * y <= 121) put(cx + x, cy + y, g + 1, C.water, C.granite)
      disc(cx, cy, 5, g + 5, C.marble, C.granite); disc(cx, cy, 4, g + 4, C.water)
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 16) put(cx + x, cy + y, g + 4, C.water, C.granite)
      disc(cx, cy, 1.5, g + 10, C.marble); raise(cx, cy, g + 13, C.water)
      for (const [x, y, h] of [[-15, -15, 8], [-12, -16, 5], [15, 14, 10], [13, 16, 6], [16, -14, 4]]) disc(cx + x, cy + y, 2, g + h, C.gold, C.gold, P_BAND, C.orange)
    },
    rocket(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, C.stone2, C.stone)
      box(cx - 12, cy - 12, 24, 24, g + 2, C.granite, C.stone)
      box(cx - 3, cy + 4, 6, 14, g - 2, C.dark, C.dark)   // flame trench
      revolve(cx, cy, g + 2, 52, (t) => (t < 0.8 ? 2.6 : 2.6 * Math.cos(((t - 0.8) / 0.2) * Math.PI / 2)), C.white, C.white, P_BAND8, C.black)
      for (const sx of [-1, 1]) revolve(cx + sx * 4, cy, g + 2, 26, (t) => (t < 0.85 ? 1.4 : 1.4 * (1 - (t - 0.85) / 0.15)), C.white, C.white, P_BAND, C.red)
      for (const [x, y] of [[0, 3], [0, -3], [3, 3], [-3, -3]]) raise(cx + x, cy + y, g + 9, C.red)
      box(cx + 6, cy - 2, 4, 4, g + 50, C.red, C.red, P_LAT, C.dark)                // gantry
      fbox(cx + 3, cy - 1, 3, 2, g + 42, g + 44, C.dark, C.dark)                     // its arm to the capsule
    },
    key(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, (x + y) & 1 ? C.gold : C.yellow, C.dirt)
      for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) { const r = Math.hypot(x, y); if (r <= 6 && r >= 3) raise(cx - 9 + x, cy + y, g + 3, C.gold, shade(C.gold, 0.75)) }
      box(cx - 3, cy - 1, 18, 3, g + 3, C.gold, shade(C.gold, 0.75))
      box(cx + 10, cy + 2, 2, 4, g + 3, C.gold, shade(C.gold, 0.75)); box(cx + 13, cy + 2, 2, 3, g + 3, C.gold, shade(C.gold, 0.75))
      box(cx - 8, cy + 10, 14, 8, g + 7, C.wood, C.wood, P_BAND, C.gold); hip(cx - 8, cy + 10, 14, 8, g + 7, 3, 1, C.gold, C.wood)
    },

    // Taipei 101: 508 m. Podium, a tapering base, then eight flared 8-floor segments like a pagoda, crown and spire.
    t101(cx, cy, g) {
      box(cx - 15, cy - 12, 30, 24, g + 9, C.teal, C.teal, P_WIN, C.glassD)
      for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) {
        const m = Math.max(Math.abs(x), Math.abs(y)), chamfer = Math.abs(x) + Math.abs(y)
        for (let z = 30; z >= 0; z--) { const half = 7.5 - z * 0.06; if (m <= half && chamfer <= half * 1.45) { raise(cx + x, cy + y, g + 9 + z, rgb('#4d9a92'), rgb('#4d9a92'), P_WIN, C.glassD); break } }
      }
      for (let s = 0; s < 8; s++) {
        const z0 = g + 39 + s * 8
        for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
          const m = Math.max(Math.abs(x), Math.abs(y)) + 0.5, chamfer = Math.abs(x) + Math.abs(y)
          if (chamfer > 8.5) continue
          if (m <= 4.5) raise(cx + x, cy + y, z0 + 8, rgb('#53a198'), rgb('#4d9a92'), P_BAND8, rgb('#2f6d68'))
          else if (m <= 6 && s === 7) fput(cx + x, cy + y, z0 + Math.round((m - 4.5) * 4), z0 + 8, rgb('#53a198'), rgb('#4d9a92'), P_WIN, C.glassD)
          else if (m <= 5.5) raise(cx + x, cy + y, z0 + 2 + Math.round((m - 4.5) * 4), rgb('#53a198'), rgb('#3f8a83'), P_WIN, C.glassD)
        }
      }
      cbox(cx, cy, 3, g + 107, rgb('#53a198'), rgb('#4d9a92'), P_WIN, C.glassD)
      cbox(cx, cy, 1, g + 112, C.iron)
      raise(cx, cy, g + 124, C.iron)
    },

    // Hall of Supreme Harmony: three white marble terraces, red hall, double-eaved yellow hip roof; red palace walls.
    forbidden(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) {
        const edge = Math.max(Math.abs(x), Math.abs(y))
        if (edge >= 19) put(cx + x, cy + y, g + 7, C.roofY, C.palaceRed)
        else put(cx + x, cy + y, g, ((x >> 1) + (y >> 1)) & 1 ? C.stone2 : C.granite, C.stone)
      }
      box(cx - 15, cy - 11, 30, 22, g + 2, C.marble, shade(C.marble, 0.85), P_BAND, C.white)
      box(cx - 13, cy - 9, 26, 18, g + 4, C.marble, shade(C.marble, 0.85), P_BAND, C.white)
      box(cx - 11, cy - 7, 22, 14, g + 6, C.marble, shade(C.marble, 0.85), P_BAND, C.white)
      for (let x = -11; x <= 10; x += 2) { raise(cx + x, cy - 7, g + 7, C.white); raise(cx + x, cy + 6, g + 7, C.white) }   // balustrade posts
      box(cx - 9, cy - 4, 18, 8, g + 14, C.palaceRed, C.palaceRed, P_WIN, rgb('#6e1a16'))
      hip(cx - 11, cy - 6, 22, 12, g + 13, 2, 1, C.roofY, shade(C.roofY, 0.7), g + 12)        // lower eave, overhanging
      box(cx - 8, cy - 3, 16, 6, g + 16, C.palaceRed, C.palaceRed)
      hip(cx - 10, cy - 5, 20, 10, g + 17, 5, 1, C.roofY, shade(C.roofY, 0.7), g + 16)        // upper roof
      for (const x of [-10, 9]) raise(cx + x, cy, g + 23, C.roofG)                             // ridge ends
      box(cx - 1, cy + 8, 2, 4, g + 3, C.marble)                                               // the stair
    },

    // Tokyo Tower: 333 m, international orange and white bands, main deck at 150 m and top deck at 250 m.
    tokyo(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, (x * x + y * y < 380) ? C.grass : C.stone2, C.dirt)
      box(cx - 18, cy + 11, 22, 8, g + 9, C.white, C.iron, P_WIN, C.glassD)                       // FootTown
      lattice(cx, cy, g, { half0: 12, k: 21, H: 80, legTop: 11, legW: 4, top: C.tokyo, side: C.tokyo, pat: P_BAND8, alt: C.white, decks: [[11, 1.2]] })
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.abs(x) + Math.abs(y) <= 5) fput(cx + x, cy + y, g + 33, g + 39, C.white, C.iron, P_WIN, C.glassD)   // main deck
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) fput(cx + x, cy + y, g + 57, g + 60, C.white, C.iron, P_WIN, C.glassD)                                         // top deck
      raise(cx, cy, g + 90, C.white, C.tokyo, P_BAND, C.white)
    },

    // Taj Mahal: plinth, chamfered mausoleum with iwans, drum and onion dome, four corner chhatris, four minarets.
    taj(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, (Math.abs(x) <= 1 && y > 0) ? C.water : C.grass, C.dirt)
      for (let y = 16; y <= 20; y++) for (const x of [-4, 4]) cypress(cx + x, cy + y, g)
      box(cx - 15, cy - 15, 31, 31, g + 3, C.marble, shade(C.marble, 0.85), P_BAND, C.white)
      for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) if (Math.abs(x) + Math.abs(y) <= 13) {
        const iwan = (Math.abs(x) <= 2 && Math.abs(y) === 9) || (Math.abs(y) <= 2 && Math.abs(x) === 9)
        raise(cx + x, cy + y, g + (iwan ? 17 : 15), C.white, C.marble, P_ARCH, rgb('#b9ad9c'))
      }
      revolve(cx, cy, g + 15, 4, () => 4.3, C.white, C.marble)
      revolve(cx, cy, g + 19, 14, (t) => (t < 0.45 ? 4.3 + 1.9 * Math.sin((t / 0.45) * Math.PI / 2) : 6.2 * Math.pow(Math.cos(((t - 0.45) / 0.55) * Math.PI / 2), 1.3)), C.white, C.marble)
      raise(cx, cy, g + 37, C.gold)
      for (const [x, y] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
        revolve(cx + x, cy + y, g + 15, 3, () => 1.3, C.white, C.marble, P_ARCH, rgb('#b9ad9c'))
        revolve(cx + x, cy + y, g + 18, 4, (t) => 1.9 * Math.sin(Math.PI * Math.min(1, t * 1.3 + 0.2)), C.white, C.marble)
      }
      for (const [x, y] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) {
        disc(cx + x, cy + y, 1, g + 30, C.white, C.marble, P_BAND8, rgb('#ddd5c6'))
        for (const z of [12, 21, 29]) fdisc(cx + x, cy + y, 1.8, g + z, g + z + 1, C.white, C.marble)
        revolve(cx + x, cy + y, g + 30, 4, (t) => 1.6 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.2)), C.white, C.marble)
      }
    },

    // N Seoul Tower on Namsan: a wooded hill, white shaft, observation drum, striped mast.
    namsan(cx, cy, g) {
      let peak = g
      for (let y = -21; y <= 21; y++) for (let x = -21; x <= 21; x++) {
        const d = Math.hypot(x, y) / 21
        if (d >= 1) continue
        const h = g + 26 * Math.pow(1 - d, 1.4) + (fbm((cx + x) / 5, (cy + y) / 5) - 0.5) * 6
        peak = Math.max(peak, h)
        raise(cx + x, cy + y, h, hash(cx + x, cy + y) > 0.75 ? C.leaves2 : C.forest, C.dirt, P_GRASS)
      }
      const zp = Math.round(peak)
      box(cx - 4, cy - 4, 9, 9, zp + 4, C.white, C.iron, P_WIN, C.glassD)
      disc(cx, cy, 1.5, zp + 50, C.white, C.white, P_BAND8, rgb('#e9eef2'))
      fdisc(cx, cy, 3.6, zp + 42, zp + 49, C.iron, C.white, P_WIN, C.glassD)
      fdisc(cx, cy, 2.8, zp + 50, zp + 53, C.white, C.white)
      raise(cx, cy, zp + 70, C.red, C.white, P_BAND, C.red)
      for (let i = 0; i < 18; i++) { const a = rand() * 6.28, r = 8 + rand() * 11; const x = (cx + Math.cos(a) * r) | 0, y = (cy + Math.sin(a) * r) | 0; oak(x, y, H[at(x, y)], 0.7) }
    },

    // Parthenon on the Acropolis: rock plateau, three-step stylobate, 8 × 17 Doric columns, entablature, pediments; no roof.
    parthenon(cx, cy, g) {
      for (let y = -21; y <= 21; y++) for (let x = -21; x <= 21; x++) {
        const r = Math.hypot(x / 20, y / 15) + (fbm((cx + x) / 5, (cy + y) / 5) - 0.5) * 0.35
        if (r < 1) raise(cx + x, cy + y, r < 0.82 ? g + 9 : g + 9 * (1 - r) / 0.18, r < 0.82 ? C.limestone : C.stone, C.limestone)
      }
      const z0 = g + 9
      box(cx - 13, cy - 7, 27, 14, z0 + 1, C.marble, shade(C.marble, 0.85))
      box(cx - 12, cy - 6, 25, 12, z0 + 2, C.marble, shade(C.marble, 0.85))
      box(cx - 11, cy - 5, 23, 10, z0 + 3, C.marble, shade(C.marble, 0.88))
      const zc = z0 + 3
      for (let i = 0; i < 17; i++) { const x = Math.round(-11 + (i * 22) / 16); raise(cx + x, cy - 5, zc + 10, C.marble, C.white); raise(cx + x, cy + 4, zc + 10, C.marble, C.white) }
      for (let i = 1; i < 7; i++) { const y = Math.round(-5 + (i * 9) / 7); raise(cx - 11, cy + y, zc + 10, C.marble, C.white); raise(cx + 11, cy + y, zc + 10, C.marble, C.white) }
      for (let x = -11; x <= 11; x++) for (const y of [-5, 4]) fput(cx + x, cy + y, zc + 10, zc + 13, C.marble, shade(C.marble, 0.9))
      for (let y = -5; y <= 4; y++) for (const x of [-11, 11]) fput(cx + x, cy + y, zc + 10, zc + 13 + Math.round(4.5 - Math.abs(y + 0.5)), C.marble, shade(C.marble, 0.9))   // pediments
      for (let x = -7; x <= 7; x++) for (const y of [-3, 2]) if (hash(cx + x, y) > 0.3) raise(cx + x, cy + y, zc + 3 + Math.round(hash(x, cy + y) * 5), C.marble, shade(C.marble, 0.85))   // ruined cella walls
      box(cx + 6, cy + 9, 7, 5, z0 + 8, C.marble, shade(C.marble, 0.88), P_ARCH, rgb('#9c9282'))   // Erechtheion
      for (const [x, y] of [[-16, 10], [-17, -9], [15, -11], [17, 3]]) oak(cx + x, cy + y, H[at(cx + x, cy + y)], 0.6)
    },

    // Colosseum: 189 × 156 m ellipse, four tiers of arcades, the cavea sloping down to the arena, hypogeum exposed,
    // and the outer ring fallen away on one side as it is today.
    colosseum(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, ((x + y) & 1) ? C.stone2 : C.granite, C.stone)
      const A = 18, Bb = 15, a = 8.5, b = 5.5
      for (let y = -Bb; y <= Bb; y++) for (let x = -A; x <= A; x++) {
        const o = Math.hypot(x / A, y / Bb), i = Math.hypot(x / a, y / b)
        if (o > 1) continue
        const ang = Math.atan2(y, x)
        const fallen = ang > -0.2 && ang < 1.3
        if (i <= 1) {   // arena: the hypogeum's walls and corridors
          put(cx + x, cy + y, (x % 3 === 0 || y % 2 === 0) ? g + 2 : g - 1, (x % 3 === 0 || y % 2 === 0) ? C.travertine : C.arch, C.travertine)
          continue
        }
        // how far from the arena edge to the outer wall, along this ray
        const rr = 1 / Math.hypot(Math.cos(ang) / A, Math.sin(ang) / Bb), ri = 1 / Math.hypot(Math.cos(ang) / a, Math.sin(ang) / b)
        const s = (Math.hypot(x, y) - ri) / (rr - ri)
        if (s > 0.9) raise(cx + x, cy + y, g + (fallen ? 18 + Math.round(hash(x, y) * 4) : 28), C.travertine, C.travertine, P_ARCH, C.arch)
        else if (s > 0.8 && !fallen) raise(cx + x, cy + y, g + 25, C.travertine, C.travertine, P_ARCH, C.arch)
        else raise(cx + x, cy + y, g + 6 + Math.round(s * 16), (Math.round(s * 16) & 1) ? C.travertine : shade(C.travertine, 0.86), C.travertine, P_ARCH, C.arch)
      }
      box(cx + 13, cy + 16, 8, 3, g + 12, C.travertine, C.travertine, P_ARCH, C.arch)   // Arch of Constantine
      fbox(cx + 15, cy + 16, 4, 3, g + 7, g + 12, C.travertine, C.travertine)
      for (let x = 15; x < 19; x++) for (let y = 16; y < 19; y++) put(cx + x, cy + y, g, C.granite, C.stone)
    },

    // Eiffel Tower: 330 m, 125 m square base, platforms at 57, 115 and 276 m, four legs meeting in arches.
    eiffel(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) {
        const lawn = Math.abs(x) > 3 && Math.abs(x) < 17 && Math.abs(y) < 19
        put(cx + x, cy + y, g, lawn ? (((y >> 1) & 1) ? C.grass : C.grass2) : C.sand2, C.dirt, lawn ? P_GRASS : P_PLAIN)
      }
      for (let y = -18; y <= 18; y += 4) { oak(cx - 19, cy + y, g, 0.7); oak(cx + 19, cy + y, g, 0.7) }
      lattice(cx, cy, g, { half0: 14.5, k: 24, H: 78, legTop: 14, legW: 4.5, top: C.bronze, side: C.bronze, pat: P_LAT, alt: C.bronzeD, decks: [[14, 1.6], [29, 1.3], [67, 1]] })
      raise(cx, cy, g + 88, C.bronzeD, C.bronze)
    },

    // Palace of Westminster with the Elizabeth Tower (Big Ben) and Victoria Tower, on the Thames with Westminster Bridge.
    bigben(cx, cy, g) {
      water(cx - 22, cy + 9, 44, 13)
      for (let x = -22; x < 22; x++) put(cx + x, cy + 8, g, C.granite, C.stone)                  // embankment
      fbox(cx + 15, cy + 9, 5, 13, g + 3, g + 5, rgb('#2e7d4f'), rgb('#2e7d4f'), P_ARCH, C.arch)   // Westminster Bridge
      for (const y of [12, 16, 20]) box(cx + 15, cy + y, 5, 1, g + 3, C.granite)                 // its piers
      box(cx - 17, cy - 5, 30, 12, g + 14, C.gothic, C.gothic, P_ARCH, C.gothicD)
      for (let y = 0; y < 12; y++) for (let x = 0; x < 30; x++) raise(cx - 17 + x, cy - 5 + y, g + 14 + Math.min(4, Math.min(y, 11 - y)), C.lead, C.gothic)   // gabled lead roof
      for (let x = -17; x < 13; x += 3) { raise(cx + x, cy - 5, g + 18, C.gothic); raise(cx + x, cy + 6, g + 18, C.gothic) }   // pinnacles
      revolve(cx - 3, cy + 1, g + 18, 12, (t) => 2.3 * (1 - t * 0.9), C.lead, C.gothic)        // central spire
      box(cx - 21, cy - 5, 7, 7, g + 36, C.gothic, C.gothic, P_ARCH, C.gothicD)                  // Victoria Tower
      for (const [x, y] of [[-21, -5], [-15, -5], [-21, 1], [-15, 1]]) raise(cx + x, cy + y, g + 40, C.gold)
      box(cx + 15, cy - 2, 4, 4, g + 38, C.gothic, C.gothic, P_ARCH, C.gothicD)                  // Elizabeth Tower
      for (let y = -3; y <= 2; y++) for (let x = 14; x <= 19; x++) fput(cx + x, cy + y, g + 38, g + 44, C.gothic, (y === -3 || y === 2 || x === 14 || x === 19) && Math.abs(x - 16.5) + Math.abs(y + 0.5) < 4 ? C.white : C.gothic, P_BAND, C.gold)
      box(cx + 15, cy - 2, 4, 4, g + 48, C.gothic, C.gothic, P_ARCH, C.gothicD)
      revolve(cx + 16.5, cy - 0.5, g + 48, 12, (t) => 2.3 * (1 - t), rgb('#4b5f5a'), rgb('#4b5f5a'))
      raise(cx + 16, cy, g + 61, C.gold)
    },

    // St Basil's Cathedral: the central tent spire, four large and four small onion domes, each striped, on a brick base.
    basil(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, ((x + y) & 1) ? C.stone2 : C.granite, C.stone)
      box(cx - 12, cy - 12, 25, 25, g + 6, C.brick, C.brick, P_ARCH, C.white)
      revolve(cx, cy, g + 6, 12, () => 3.8, C.brick, C.brick, P_BAND, C.white)
      revolve(cx, cy, g + 18, 20, (t) => 3.8 * (1 - t * 0.85), C.white, C.white, 0, 0, (x, y, z) => { const c = ((Math.round(z) >> 1) + (Math.round(Math.atan2(y, x) * 2.5) & 1)) & 1 ? C.lime : C.white; return [c, c] })
      revolve(cx, cy, g + 38, 5, (t) => 1.6 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.25)), C.gold, C.gold)
      const onion = (x, y, drumH, r, c1, c2) => {
        revolve(cx + x, cy + y, g + 6, drumH, () => r * 0.75, C.brick, C.brick, P_ARCH, C.white)
        revolve(cx + x, cy + y, g + 6 + drumH, r * 3.4, (t) => (t < 0.4 ? r * (0.8 + 0.2 * Math.sin((t / 0.4) * Math.PI / 2)) : r * Math.pow(Math.cos(((t - 0.4) / 0.6) * Math.PI / 2), 1.4)), c1, c1, 0, 0,
          (dx, dy, z) => { const c = (Math.floor((Math.atan2(dy, dx) / (Math.PI * 2)) * 8 + z * 0.35) & 1) ? c1 : c2; return [c, c] })
        raise(cx + x, cy + y, g + 6 + drumH + Math.round(r * 3.4) + 2, C.gold)
      }
      onion(-8, 0, 10, 3.1, C.red, C.lime); onion(8, 0, 10, 3.1, C.blue, C.white); onion(0, -8, 10, 3.1, C.yellow, C.lime); onion(0, 8, 10, 3.1, C.red, C.white)
      onion(-6, -6, 7, 2.2, C.lime, C.yellow); onion(6, -6, 7, 2.2, C.orange, C.white); onion(-6, 6, 7, 2.2, C.teal, C.white); onion(6, 6, 7, 2.2, C.red, C.yellow)
      box(cx + 14, cy + 13, 4, 4, g + 24, C.white, C.white, P_ARCH, C.brick)            // bell tower
      revolve(cx + 15.5, cy + 14.5, g + 24, 8, (t) => 2.2 * (1 - t), C.lime, C.lime)
    },

    // Giza: Khufu (146 m, 51.8°), Khafre with its casing cap, Menkaure, queens' pyramids and the Sphinx, on sand.
    pyramids(cx, cy, g) {
      for (let y = -21; y <= 21; y++) for (let x = -21; x <= 21; x++) {
        const n = fbm((cx + x) / 9, (cy + y) / 9)
        put(cx + x, cy + y, g + (n > 0.55 ? 1 : 0), n > 0.5 ? C.sand : C.sand2, C.sand2)
      }
      const pyr = (x0, y0, half, h, cap) => {
        for (let y = -half; y <= half; y++) for (let x = -half; x <= half; x++) {
          const m = Math.max(Math.abs(x), Math.abs(y))
          const z = Math.round(h * (1 - m / (half + 0.5)))
          const top = cap && z > h * 0.82 ? rgb('#efe2c0') : ((z & 1) ? C.pyramid : shade(C.pyramid, 0.93))
          raise(cx + x0 + x, cy + y0 + y, g + z, top, shade(C.pyramid, 0.9))
        }
      }
      pyr(-6, -6, 13, 19); pyr(9, 6, 11, 17, true); pyr(15, -14, 5, 8)
      pyr(-17, 3, 2, 3); pyr(-17, 8, 2, 3); pyr(-17, 13, 2, 3)
      box(cx - 6, cy + 14, 10, 3, g + 3, rgb('#c9a46a'), rgb('#b8935a'))   // Sphinx: body
      box(cx + 4, cy + 14, 3, 3, g + 6, rgb('#c9a46a'), rgb('#b8935a'))    // … head
      box(cx + 7, cy + 14, 3, 1, g + 1, rgb('#c9a46a')); box(cx + 7, cy + 16, 3, 1, g + 1, rgb('#c9a46a'))   // … paws
    },

    // Burj Khalifa: 828 m (compressed). Y-shaped plan whose three wings step back in a spiral, then the spire.
    burj(cx, cy, g) {
      for (let y = -21; y <= 21; y++) for (let x = -21; x <= 21; x++) put(cx + x, cy + y, g, y > 9 ? C.water : (((x >> 1) + (y >> 1)) & 1 ? C.stone2 : C.granite), C.stone)
      const axes = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3]
      for (let y = -18; y <= 18; y++) for (let x = -18; x <= 18; x++) {
        const r = Math.hypot(x, y), a = Math.atan2(y, x)
        let top = 0
        for (let z = 112; z >= 0; z--) {
          let inside = r <= 3.2
          for (let w = 0; w < 3 && !inside; w++) {
            const along = r * Math.cos(a - axes[w]), perp = Math.abs(r * Math.sin(a - axes[w]))
            const L = 17 - Math.floor((z + w * 7) / 21) * 3
            inside = along > 0 && perp <= 3 && along <= L
          }
          if (inside) { top = z; break }
        }
        if (top) raise(cx + x, cy + y, g + top, C.iron, C.iron, P_WIN, rgb('#5f86ad'))
      }
      disc(cx, cy, 1.5, g + 118, C.iron, C.iron, P_WIN, rgb('#5f86ad'))
      raise(cx, cy, g + 126, C.iron)
    },

    // Sydney Opera House on Bennelong Point (sail shells facing the harbour) with the Harbour Bridge's arch behind.
    opera(cx, cy, g) {
      water(cx - 22, cy - 22, 44, 44)
      for (let y = -9; y <= 9; y++) for (let x = -14; x <= 16; x++) if (Math.hypot(x / 16, y / 10) < 1.05) put(cx + x, cy + y - 6, g, C.granite, rgb('#c9a98a'))
      box(cx - 12, cy - 13, 24, 13, g + 6, rgb('#d9bfa3'), rgb('#c9a98a'), P_BAND, rgb('#b8957a'))   // podium
      const shell = (u0, v0, len, h, w) => {
        for (let u = 0; u <= len; u++) for (let v = -w; v <= w; v++) {
          const q = u / len, z = h * Math.sqrt(Math.max(0, 1 - q * q)) * Math.pow(Math.max(0, 1 - (v / w) ** 2), 0.4)
          if (z > 0.5) raise(cx + u0 - u, cy + v0 + v, g + 6 + z, ((u + v) & 1) ? C.sail : C.sail2, C.sail)
        }
      }
      shell(12, -10, 8, 24, 3.4); shell(6, -10, 7, 19, 3); shell(0, -10, 6, 14, 2.6); shell(-5, -10, 5, 10, 2.2)      // Concert Hall
      shell(12, -3, 7, 20, 3); shell(6, -3, 6, 16, 2.6); shell(1, -3, 5, 12, 2.3); shell(-3, -3, 4, 8, 1.8)          // Joan Sutherland
      shell(-7, -7, 3, 5, 1.5)                                                                                      // Bennelong restaurant
      // Harbour Bridge: steel arch across the water, the deck hung beneath, granite pylons at each end
      for (let x = -22; x < 22; x++) {
        const t = x / 18
        if (Math.abs(t) <= 1) for (let y = 13; y <= 17; y++) {
          const za = g + 6 + 26 * (1 - t * t)
          if (y === 13 || y === 17) fput(cx + x, cy + y, za - 2, za, C.dark, rgb('#55606c'), P_LAT, C.black)
          if (x % 3 === 0 && (y === 13 || y === 17)) fput(cx + x, cy + y, g + 9, za - 2, rgb('#55606c'))
        }
        fbox(cx + x, cy + 14, 1, 3, g + 8, g + 9, C.dark, C.dark)
      }
      for (const x of [-21, 18]) box(cx + x, cy + 12, 4, 7, g + 18, C.granite, C.granite, P_BAND, C.stone)
    },

    // Christ the Redeemer: 30 m statue, arms spanning 28 m, on an 8 m pedestal atop Corcovado.
    christ(cx, cy, g) {
      let peak = g
      for (let y = -21; y <= 21; y++) for (let x = -21; x <= 21; x++) {
        const d = Math.hypot(x, y * 1.2) / 21
        if (d >= 1) continue
        const h = g + 44 * Math.pow(1 - d, 1.7) + (fbm((cx + x) / 4, (cy + y) / 4) - 0.5) * 6
        peak = Math.max(peak, h)
        const steep = d < 0.35
        raise(cx + x, cy + y, h, steep ? (hash(x, y) > 0.5 ? C.stone : C.stone2) : (hash(cx + x, cy + y) > 0.7 ? C.leaves2 : C.forest), steep ? C.stone : C.dirt, steep ? P_PLAIN : P_GRASS)
      }
      const z = Math.round(peak)
      box(cx - 3, cy - 3, 7, 7, z + 1, C.granite, C.stone)
      box(cx - 1, cy - 1, 3, 3, z + 6, C.soapstone, shade(C.soapstone, 0.9))
      revolve(cx, cy, z + 6, 17, (t) => 1.9 - t * 0.6, C.soapstone, C.soapstone)
      disc(cx, cy, 0.9, z + 25, C.soapstone, C.soapstone)
      for (let x = -8; x <= 8; x++) if (Math.abs(x) > 1) fput(cx + x, cy, z + 19, z + 21, C.soapstone, shade(C.soapstone, 0.92))
      for (let i = 0; i < 16; i++) { const a = rand() * 6.28, r = 10 + rand() * 9; const x = (cx + Math.cos(a) * r) | 0, y = (cy + Math.sin(a) * r) | 0; oak(x, y, H[at(x, y)], 0.7) }
    },

    // Statue of Liberty on Liberty Island: the 11-pointed star of Fort Wood, granite pedestal, copper statue with torch.
    liberty(cx, cy, g) {
      water(cx - 22, cy - 22, 44, 44)
      for (let y = -15; y <= 15; y++) for (let x = -19; x <= 19; x++) if (Math.hypot(x / 19, y / 14) < 1) put(cx + x, cy + y, 2, (x + y) & 1 ? C.grass : C.grass2, C.dirt, P_GRASS)
      for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) {
        const a = Math.atan2(y, x), rs = 8 + 2.6 * Math.max(0, Math.cos(a * 11))
        if (Math.hypot(x, y) <= rs) raise(cx + x, cy + y, 7, C.granite, C.granite, P_BAND, C.stone2)
      }
      for (let z = 0; z <= 13; z++) cbox(cx, cy, z < 4 ? 4 : 3, 7 + z, C.granite, C.granite, P_ARCH, C.stone)
      const z0 = 20
      revolve(cx, cy, z0, 15, (t) => 2.4 - t * 0.9, C.copper, C.copper)
      disc(cx, cy, 1, z0 + 18, C.copper, C.copper)
      for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.45; raise(cx + Math.round(Math.cos(a) * 2), cy + Math.round(Math.sin(a) * 2), z0 + 19, C.copper) }   // crown rays
      fput(cx + 2, cy, z0 + 13, z0 + 21, C.copper, C.copper)            // raised right arm
      fput(cx + 2, cy - 1, z0 + 21, z0 + 23, C.copper, C.copper)
      fput(cx + 2, cy - 1, z0 + 23, z0 + 25, C.gold, C.gold)            // torch flame
      fput(cx - 2, cy + 1, z0 + 7, z0 + 12, C.copper, C.copper)         // tablet
      box(cx - 6, cy + 18, 10, 3, 2, C.white, C.white, P_WIN, C.glassD) // a ferry
    },

    // Gyeongbokgung: Gwanghwamun gate (stone base with three arched passages, timber pavilion), Geunjeongjeon hall
    // on its two-tier stone terrace, dark tiled roofs with deep eaves, Bugaksan behind.
    palace(cx, cy, g) {
      for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) put(cx + x, cy + y, g, ((x + y) & 1) ? C.granite : C.stone2, C.stone)
      for (let y = -21; y <= -12; y++) for (let x = -21; x <= 21; x++) raise(cx + x, cy + y, g + Math.max(0, 18 * (1 - Math.abs(x) / 24) * ((-12 - y) / 9)), C.forest, C.dirt, P_GRASS)   // Bugaksan
      // Gwanghwamun
      box(cx - 9, cy + 14, 18, 6, g + 8, C.granite, C.granite, P_BAND, C.stone)
      for (const x of [-5, -1, 3]) fbox(cx + x, cy + 14, 2, 6, g + 5, g + 8, C.granite, C.granite)   // the three passages open beneath
      box(cx - 6, cy + 15, 12, 4, g + 13, C.palaceRed, C.palaceRed, P_BAND, C.dancheong)
      hip(cx - 8, cy + 13, 16, 8, g + 13, 3, 1, C.roofG, shade(C.roofG, 0.75), g + 12)
      // Geunjeongjeon
      box(cx - 12, cy - 9, 24, 16, g + 2, C.granite, C.granite)
      box(cx - 10, cy - 8, 20, 14, g + 4, C.granite, C.granite)
      for (let x = -10; x < 10; x += 2) { raise(cx + x, cy - 8, g + 5, C.white); raise(cx + x, cy + 5, g + 5, C.white) }
      box(cx - 7, cy - 5, 14, 8, g + 11, C.palaceRed, C.palaceRed, P_WIN, C.dancheong)
      hip(cx - 9, cy - 7, 18, 12, g + 11, 2, 1, C.roofG, shade(C.roofG, 0.75), g + 10)
      box(cx - 6, cy - 4, 12, 6, g + 14, C.palaceRed, C.dancheong)
      hip(cx - 8, cy - 6, 16, 10, g + 15, 5, 1, C.roofG, shade(C.roofG, 0.75), g + 14)
      for (const x of [-8, 7]) raise(cx + x, cy - 1, g + 21, C.dark)
    },

    // Seoul: Lotte World Tower (555 m, a smooth tapering square) over the Han and a block of towers.
    seoul(cx, cy, g) {
      water(cx - 22, cy + 12, 44, 10)
      for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
        const m = Math.max(Math.abs(x), Math.abs(y)) * 0.9 + Math.min(Math.abs(x), Math.abs(y)) * 0.12
        for (let z = 116; z >= 0; z--) { if (m <= 6.2 * (1 - Math.pow(z / 118, 1.8)) + 0.6) { raise(cx + 6 + x, cy - 6 + y, g + z, C.glass, rgb('#dbe5ee'), P_WIN, rgb('#8eb1cc')); break } }
      }
      for (const [x, y, w, d] of [[-19, -18, 8, 7], [-19, -8, 7, 8], [-10, 2, 8, 7], [4, 4, 9, 6], [-19, 3, 6, 6]]) {
        const h = g + 14 + ((rand() * 26) | 0)
        box(cx + x, cy + y, w, d, h, C.iron, rand() > 0.5 ? C.glass : C.marble, P_WIN, C.glassD)
      }
    },
  }

  const tiles = []   // [centre x, centre y, name, english]
  SIDES.forEach((side, s) => {
    side.tiles.forEach(([name, en, kind, group], k) => {
      const [x0, y0] = tileRect(s, k)
      const sand = side.ground === 'sand'
      for (let y = y0; y < y0 + T; y++)
        for (let x = x0; x < x0 + T; x++) {
          const edge = x === x0 || y === y0 || x === x0 + T - 1 || y === y0 + T - 1
          put(x, y, BASE, edge ? C.white : sand ? C.sand : C.grass, sand ? C.sand2 : C.dirt, sand ? P_PLAIN : P_GRASS)
        }
      const cx = x0 + T / 2, cy = y0 + T / 2
      B[kind](cx, cy, BASE)
      if (group) {   // the colour band on the inner edge of a city tile
        const [ix, iy] = side.inner
        for (let i = 1; i < T - 1; i++)
          for (let d = 1; d <= 3; d++) {
            const x = ix === 0 ? x0 + i : ix > 0 ? x0 + T - 1 - d : x0 + d
            const y = iy === 0 ? y0 + i : iy > 0 ? y0 + T - 1 - d : y0 + d
            if (H[at(x, y)] <= BASE + 1) put(x, y, BASE + 1, C[group], shade(C[group], 0.8))
          }
      }
      tiles.push([cx, cy, name, en])
    })
  })

  // every block a slightly different shade, and the sea pale and foamy where it meets land
  const dist = new Uint8Array(NN).fill(255)
  let queue = []
  for (let i = 0; i < NN; i++) {
    if (H[i] > 0) { dist[i] = 0; queue.push(i); TOP[i] = shade(TOP[i], 0.95 + hash(i & NM, i >> SH) * 0.09) }
  }
  for (let d = 1; d <= 6 && queue.length; d++) {
    const next = []
    for (const i of queue)
      for (const j of [i + 1, i - 1, i + N, i - N]) {
        const jj = j & (NN - 1)
        if (dist[jj] === 255) { dist[jj] = d; next.push(jj) }
      }
    queue = next
  }
  const FOAM = rgb('#dff1ff'), SHALLOW = rgb('#5fb4e8'), DEEP = rgb('#2c5bbf')
  for (let i = 0; i < NN; i++) {
    if (H[i] > 0) continue
    const d = dist[i], x = i & NM, y = i >> SH
    if (d === 1) TOP[i] = hash(x * 3, y * 5) > 0.35 ? FOAM : SHALLOW
    else if (d <= 3) TOP[i] = mixc(SHALLOW, TOP[i], (d - 1) / 3)
    else if (d === 255) TOP[i] = mixc(TOP[i], DEEP, 0.35)
  }

  // bake light into the top faces: shadow where something taller (or a span) stands between a cell and the sun,
  // and a softer shade where a taller neighbour crowds it
  for (let y = B0 - 80; y < B1 + 80; y++)
    for (let x = B0 - 80; x < B1 + 80; x++) {
      const i = (y << SH) | x, h = H[i]
      let lit = 1
      for (let k = 1; k <= 64; k++) {
        const j = ((Math.round(y + k * 0.43) & NM) << SH) | (Math.round(x + k * 0.55) & NM), z = h + k * 0.9
        if (H[j] > z || (FH[j] && FH[j] > z && FL[j] <= z)) { lit = 0.66; break }
      }
      if (lit === 1)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]])
          if (H[i + dy * N + dx] > h) { lit = 0.86; break }
      if (lit < 1) TOP[i] = shade(TOP[i], h === 0 ? (lit + 1) / 2 : lit)
    }
  let maxH = 0
  for (let i = 0; i < NN; i++) { if (H[i] > maxH) maxH = H[i]; if (FH[i] > maxH) maxH = FH[i] }
  return { H, TOP, SIDEC, ALTC, PAT, FL, FH, FTOP, FSIDE, FALT, FPAT, tiles, maxH }
}

// ---- flight path: round the board inside its ring, clockwise, corners cut in an arc ----
const INSET = T + 34                      // over the inner sea, so the landmarks pass on the left, side on
const PC0 = B0 + INSET, PC1 = B1 - INSET, PR = 60
const STRAIGHT = PC1 - PC0 - 2 * PR
const SEG = STRAIGHT + (Math.PI / 2) * PR
const LAP = 4 * SEG
// per side: where its straight starts, the heading, and the centre of the corner that follows (to the right)
const LEGS = [
  [PC1 - PR, PC1, Math.PI, PC0 + PR, PC1 - PR],
  [PC0, PC1 - PR, -Math.PI / 2, PC0 + PR, PC0 + PR],
  [PC0 + PR, PC0, 0, PC1 - PR, PC0 + PR],
  [PC1, PC0 + PR, Math.PI / 2, PC1 - PR, PC1 - PR],
]
export function pathAt(s) {
  s = ((s % LAP) + LAP) % LAP
  const i = Math.floor(s / SEG), u = s - i * SEG
  const [sx, sy, yaw, ccx, ccy] = LEGS[i]
  if (u < STRAIGHT) return { x: sx + Math.cos(yaw) * u, y: sy + Math.sin(yaw) * u, yaw }
  const y2 = yaw + (u - STRAIGHT) / PR
  return { x: ccx + Math.sin(y2) * PR, y: ccy - Math.cos(y2) * PR, yaw: y2 }
}
