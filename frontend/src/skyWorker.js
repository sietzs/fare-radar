// Web worker: draws the background onto an OffscreenCanvas, off the page's main thread.
// A small voxel airliner, seen from a chase camera, flies round the board (world in skyWorld.js).
// Renderer: per screen column, cast front to back through the heightmap into a low-res buffer; a pixel that is
// taken stays taken. Each cell is a block column: its top face is drawn between this depth step and the last,
// its wall below that, so blocks read as cubes; a floating span is drawn the same way but leaves what is under
// it open. The frame is drawn on a square sheet and turned, so the horizon leans with the plane.
import { NM, SH, HMAX, rgb, shade, mixc, hash, fbm, C, buildWorld, pathAt, P_GRASS, P_WIN, P_BAND, P_BAND8, P_ARCH, P_LAT } from './skyWorld.js'

const PX = 2
const FAR = 560
const CLOUD_ALT = 170
const FOG_STEPS = 12

// ---- the airliner: a small voxel model (x right, y forward, z up), surface voxels only, each with a normal ----
function buildPlane() {
  const vox = new Map()
  const key = (x, y, z) => `${x},${y},${z}`
  const set = (x, y, z, c) => vox.set(key(x, y, z), [x, y, z, c])
  const WHITE = '#f4f6f8', BELLY = '#c9ced6', WING = '#d3d8df', GREY = '#8d939c', DARK = '#2a2f3a', GLASS = '#33476b', TAIL = '#2f4fbf', STRIPE = '#e2463a'
  for (let y = -15; y <= 14; y++) {           // fuselage, tapered at nose and tail
    const r = y > 10 ? 2.6 - (y - 10) * 0.55 : y < -10 ? 2.6 - (-10 - y) * 0.35 : 2.6
    const zc = y < -10 ? (-10 - y) * 0.3 : 0     // the tail sweeps up
    for (let x = -3; x <= 3; x++)
      for (let z = -3; z <= 4; z++) {
        if (x * x + (z - zc) ** 2 > r * r) continue
        let c = z - zc < -0.8 ? BELLY : WHITE
        if (z - zc > 0.4 && z - zc < 1.6 && Math.abs(x) >= 2 && (y & 1) && y > -9 && y < 10) c = GLASS   // window rows
        if (y >= 11 && y <= 12 && z - zc >= 0.5) c = DARK                                                       // cockpit
        if (Math.abs(z - zc + 0.3) < 0.5 && Math.abs(x) >= 2) c = c === WHITE ? STRIPE : c                     // cheat line
        set(x, y, z, c)
      }
  }
  for (let ax = 3; ax <= 16; ax++)            // swept wings with dihedral
    for (const sx of [-1, 1]) {
      const lead = 3 - (ax - 3) * 0.55, chord = Math.max(2, 6 - (ax - 3) * 0.3)
      const z = -1 + Math.floor((ax - 3) * 0.12)
      for (let y = Math.round(lead - chord); y <= Math.round(lead); y++) set(sx * ax, y, z, WING)
      if (ax === 16) { set(sx * ax, Math.round(lead - chord), z + 1, TAIL); set(sx * ax, Math.round(lead - chord), z + 2, TAIL) }
    }
  for (const sx of [-1, 1])                   // engines under the wings
    for (let y = -1; y <= 4; y++)
      for (let x = -1; x <= 1; x++)
        for (let z = -4; z <= -2; z++) if (x * x + (z + 3) ** 2 <= 2) set(sx * 7 + x, y, z, y === 4 ? DARK : GREY)
  for (let z = 2; z <= 10; z++)               // fin, swept back
    for (let y = -15 - Math.floor((z - 2) * 0.5); y <= -11 - Math.floor((z - 2) * 0.6); y++) set(0, y, z + 1, z > 8 ? STRIPE : TAIL)
  for (let ax = 1; ax <= 6; ax++)             // tailplane
    for (const sx of [-1, 1]) for (let y = -16 - Math.floor(ax * 0.3); y <= -13 - Math.floor(ax * 0.3); y++) set(sx * ax, y, 3, WING)
  // keep the shell, and give each voxel the direction of its open faces
  const out = []
  for (const [x, y, z, c] of vox.values()) {
    let nx = 0, ny = 0, nz = 0
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]])
      if (!vox.has(key(x + dx, y + dy, z + dz))) { nx += dx; ny += dy; nz += dz }
    if (nx || ny || nz || [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].some(([dx, dy, dz]) => !vox.has(key(x + dx, y + dy, z + dz)))) {
      const l = Math.hypot(nx, ny, nz) || 1
      out.push({ x, y, z, c, n: [nx / l, ny / l, nz / l], rgb: [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) })
    }
  }
  return out
}

let onResize = () => {}
function start(canvas, size, still) {
  {
    const ctx = canvas.getContext('2d')
    const setPlace = (place) => postMessage({ place })
    const { H: HM, TOP, SIDEC, ALTC, PAT, FL, FH, FTOP, FSIDE, FALT, FPAT, tiles, maxH } = buildWorld()
    const plane = buildPlane()
    const SKY_TOP = rgb('#4f93e0'), HAZE = rgb('#d3e9fb')
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    const NZ = new Uint8Array(256).map((_, i) => (hash(i & 15, i >> 4) * 4) | 0)
    const TEX = [0.9, 0.96, 1, 1.04]
    const cloudMap = new Uint8Array(64 * 64).map((_, i) => (fbm((i & 63) / 5, (i >> 6) / 5) > 0.58 ? 1 : 0))
    const SUN = [0.45, 0.35, 0.82]   // light direction (x right on the map, y down the map, z up)

    let W = 0, H = 0, D = 0, F = 1, sheet, sctx, img, buf, ybuf, pgx, pgy, fcol, pbuf, pctx
    const rowNow = new Int32Array(HMAX + 2), rowPrev = new Int32Array(HMAX + 2)
    const skyRow = new Uint32Array(4)
    const resize = () => {
      W = Math.ceil(size.w / PX)
      H = Math.ceil(size.h / PX)
      D = Math.ceil(Math.hypot(W, H)) + 2
      F = W * 0.4                                  // wide lens: about 100 degrees across
      canvas.width = W
      canvas.height = H
      sheet = new OffscreenCanvas(D, D)
      sctx = sheet.getContext('2d')
      img = sctx.createImageData(D, D)
      buf = new Uint32Array(img.data.buffer)
      ybuf = new Int32Array(D)
      pgx = new Int32Array(D); pgy = new Int32Array(D); fcol = new Uint8Array(D)
      const P = Math.ceil(W * 0.25)
      pbuf = new OffscreenCanvas(P, P)
      pctx = pbuf.getContext('2d', { willReadFrequently: true })
    }
    resize()
    onResize = (s) => { size = s; resize() }

    const BACK = 48, UP = 14, VOX = 0.38            // chase distance and height (cells), voxel size (cells)
    const jet = { x: 0, y: 0, alt: 50, yaw: 0, pitch: 0, roll: 0, s: 0, climb: 0 }
    const cam = { x: 0, y: 0, alt: 64, yaw: 0, roll: 0 }
    let time = 0, lastName = '', rollT = -1, nextRoll = 14

    const groundNear = (x, y, ahead, yaw) => {      // tallest thing under and just ahead of the jet
      let m = 0
      for (let k = 0; k <= ahead; k += 3)
        for (let d = -6; d <= 6; d += 4) {
          const gx = Math.floor(x + Math.cos(yaw) * k - Math.sin(yaw) * d), gy = Math.floor(y + Math.sin(yaw) * k + Math.cos(yaw) * d)
          const i = ((gy & NM) << SH) | (gx & NM), h = Math.max(HM[i], FH[i])
          if (h > m) m = h
        }
      return m
    }

    const posAt = (s, t) => {                       // the path, weaving left and right of it
      const p = pathAt(s)
      const off = Math.sin(t * 0.42) * 22 + Math.sin(t * 1.07 + 1) * 8
      return { x: p.x - Math.sin(p.yaw) * off, y: p.y + Math.cos(p.yaw) * off }
    }

    const step = (dt) => {
      time += dt
      const v = 34 + Math.sin(time * 0.23) * 6
      jet.s += v * dt
      const a = posAt(jet.s, time), b = posAt(jet.s + 6, time + 6 / v)
      const yaw = Math.atan2(b.y - a.y, b.x - a.x)
      const turn = Math.atan2(Math.sin(yaw - jet.yaw), Math.cos(yaw - jet.yaw)) / Math.max(dt, 1e-3)
      jet.x = a.x; jet.y = a.y; jet.yaw = yaw
      // height: a slow swell, and a pull-up over anything tall ahead
      const want = Math.max(46 + Math.sin(time * 0.31) * 12 + Math.sin(time * 0.83) * 4, groundNear(jet.x, jet.y, 60, yaw) + 16)
      jet.climb += (Math.max(-16, Math.min(34, (want - jet.alt) * 1.6)) - jet.climb) * Math.min(1, dt * 2.2)
      jet.alt += jet.climb * dt
      jet.pitch += (Math.max(-0.12, Math.atan2(jet.climb, v)) + 0.06 - jet.pitch) * Math.min(1, dt * 3)
      // bank into turns, and now and then a full roll
      let bank = Math.max(-1.1, Math.min(1.1, turn * 1.6))
      nextRoll -= dt
      if (nextRoll < 0 && rollT < 0) { rollT = 0; nextRoll = 16 + Math.random() * 10 }
      if (rollT >= 0) {
        rollT += dt / 1.6
        bank += Math.PI * 2 * (rollT < 1 ? rollT * rollT * (3 - 2 * rollT) : 1)
        if (rollT >= 1) rollT = -1
      }
      jet.roll = rollT >= 0 ? bank : jet.roll + (bank - jet.roll) * Math.min(1, dt * 3)
      if (rollT < 0) jet.roll = Math.atan2(Math.sin(jet.roll), Math.cos(jet.roll))
      // the camera hangs back and follows lazily, leaning a little with the jet
      const k = Math.min(1, dt * 2.4)
      const tx = jet.x - Math.cos(jet.yaw) * BACK, ty = jet.y - Math.sin(jet.yaw) * BACK
      cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k
      cam.alt += (jet.alt + UP - cam.alt) * k
      cam.yaw = Math.atan2(jet.y - cam.y, jet.x - cam.x)
      cam.roll += (Math.max(-0.35, Math.min(0.35, bank * 0.25)) - cam.roll) * Math.min(1, dt * 2)
      // name the landmark coming up on the left
      let best = null, bd = 1e9
      const lx = jet.x + Math.cos(jet.yaw) * 60 + Math.sin(jet.yaw) * 40, ly = jet.y + Math.sin(jet.yaw) * 60 - Math.cos(jet.yaw) * 40
      for (const t of tiles) {
        const d = (t[0] - lx) ** 2 + (t[1] - ly) ** 2
        if (d < bd) { bd = d; best = t }
      }
      if (best && best[2] && best[2] + best[3] !== lastName) { lastName = best[2] + best[3]; setPlace({ name: best[2], en: best[3] }) }
    }

    // wall colour of block level k of a column; returns the plain colour and, up close, a framed opening colour
    const OPEN = { [P_WIN]: [0.2, 0.8, 0.3, 0.78], [P_ARCH]: [0.22, 0.78, 0.14, 0.96], [P_LAT]: [0.14, 0.86, 0.18, 0.86] }
    let wcol = 0, wopen = 0, wo = null
    const wall = (pat, side, alt, top, k, h, f, along, len, near) => {
      wopen = 0; wo = null
      let col = side
      if (pat === P_GRASS) col = k === h - 1 ? top : side
      else if (pat === P_BAND) col = ((k / 3) | 0) & 1 ? alt : side
      else if (pat === P_BAND8) col = ((k / 7) | 0) & 1 ? alt : side
      else if (pat >= P_WIN) {
        const o = OPEN[pat]
        if (len >= 4 && near) { if (along > o[0] && along < o[1]) { wo = o; wopen = shade(alt, f * 1.05) } }
        else col = pat === P_WIN ? (k % 3 === 1 ? alt : side) : mixc(side, alt, 0.4)
      }
      wcol = shade(col, f)
    }

    const drawWorld = (hz) => {
      const fx = Math.cos(cam.yaw), fy = Math.sin(cam.yaw), rx = -fy, ry = fx
      const A = cam.alt, half = D / 2, KMAX = maxH + 1
      ybuf.fill(D)
      buf.fill(0)
      fcol.fill(0)
      let z = 1.5
      for (let k = 0; k <= KMAX; k++) rowNow[k] = Math.floor(hz + ((A - k) * F) / z)
      const fogStart = 220
      const tShift = (time * 3) | 0
      while (z < FAR) {
        z += 0.3 + z * 0.0105
        for (let k = 0; k <= KMAX; k++) { rowPrev[k] = rowNow[k]; rowNow[k] = Math.floor(hz + ((A - k) * F) / z) }
        const fog = z > fogStart ? Math.min(1, Math.round(Math.sqrt((z - fogStart) / (FAR - fogStart)) * FOG_STEPS) / FOG_STEPS) : 0
        const near = z < 150, seams = z < 100
        const ax = (rx * z) / F, ay = (ry * z) / F
        let wx = cam.x + fx * z - ax * half, wy = cam.y + fy * z - ay * half
        for (let px = 0; px < D; px++, wx += ax, wy += ay) {
          let cy = ybuf[px]
          if (cy <= 0) continue
          const gx = Math.floor(wx), gy = Math.floor(wy)
          const lx = pgx[px], ly = pgy[px]
          pgx[px] = gx; pgy[px] = gy
          const idx = ((gy & NM) << SH) | (gx & NM)
          // which face the ray came in through (x or y), lit by how squarely it faces the sun (worked out only when a wall is drawn)
          let faceF = 0, along = 0
          // a floating span (arch, deck, eave, bridge): drawn into free pixels only, leaving the gap beneath open
          const fh = FH[idx]
          if (fh && rowNow[fh] < cy) {
            fcol[px] = 1
            const xFace = gx !== lx, lightF = xFace ? (gx > lx ? -0.79 : 0.79) : (gy > ly ? -0.61 : 0.61)
            faceF = 0.6 + 0.32 * (lightF > 0 ? lightF : 0); along = xFace ? wy - gy : wx - gx
            const fl = FL[idx], pat = FPAT[idx], side = FSIDE[idx], alt = FALT[idx]
            for (let k = fh - 1; k >= fl; k--) {
              let a = rowPrev[k + 1], b = rowPrev[k]
              if (a >= cy) break
              const len = b - a, a0 = a
              if (b > cy) b = cy
              if (a < 0) a = 0
              if (a >= b) continue
              wall(pat, side, alt, FTOP[idx], k, fh, faceF, along, len, near)
              let col = wcol, op = wopen
              if (fog) { col = mixc(col, HAZE, fog); if (op) op = mixc(op, HAZE, fog) }
              const g0 = wo ? a0 + Math.round(len * wo[2]) : 0, g1 = wo ? a0 + Math.round(len * wo[3]) : 0
              for (let y = a, o = a * D + px; y < b; y++, o += D) if (buf[o] === 0) buf[o] = op && y >= g0 && y < g1 ? op : col
            }
            let top = FTOP[idx]
            if (fog) top = mixc(top, HAZE, fog)
            const t0 = rowNow[fh] < 0 ? 0 : rowNow[fh], t1 = Math.min(rowPrev[fh], cy)
            for (let o = t0 * D + px, e = t1 * D; o < e; o += D) if (buf[o] === 0) buf[o] = top
          }
          const h = HM[idx]
          const yT = rowNow[h]
          if (yT >= cy) continue
          const free = fcol[px] === 1
          const yR = rowPrev[h]
          if (yR < cy) {   // the wall facing us, a block at a time, with a dark seam on top of each block
            const pat = PAT[idx], side = SIDEC[idx], alt = ALTC[idx]
            const xFace = gx !== lx, lightF = xFace ? (gx > lx ? -0.79 : 0.79) : (gy > ly ? -0.61 : 0.61)
            faceF = 0.6 + 0.32 * (lightF > 0 ? lightF : 0); along = xFace ? wy - gy : wx - gx
            for (let k = h - 1; k >= 0; k--) {
              let a = rowPrev[k + 1], b = rowPrev[k]
              if (a >= cy) break
              const len = b - a, a0 = a
              if (b > cy) b = cy
              if (a < 0) a = 0
              if (a >= b) continue
              wall(pat, side, alt, TOP[idx], k, h, faceF * (0.95 + NZ[(gx * 7 + gy * 13 + k * 5) & 255] * 0.025), along, len, near)
              let col = wcol, op = wopen
              let seam = len >= 3 && seams ? shade(col, 0.8) : col
              if (fog) { col = mixc(col, HAZE, fog); seam = mixc(seam, HAZE, fog); if (op) op = mixc(op, HAZE, fog) }
              const g0 = wo ? a0 + Math.round(len * wo[2]) : 0, g1 = wo ? a0 + Math.round(len * wo[3]) : 0
              for (let y = a, o = a * D + px; y < b; y++, o += D) {
                if (free && buf[o] !== 0) continue
                buf[o] = y === a0 ? seam : op && y >= g0 && y < g1 ? (y === g0 ? shade(op, 1.25) : op) : col
              }
            }
            cy = yR < 0 ? 0 : yR
          }
          // the top face: block texture up close, and the edges between blocks
          let top = TOP[idx]
          if (near) {
            const fxp = wx - gx, fyp = wy - gy
            top = shade(top, TEX[NZ[(((Math.floor(wy * 4) + (h === 0 ? tShift : 0)) & 15) << 4) | (Math.floor(wx * 4) & 15)]] * (seams && h > 0 && (fxp < 0.08 || fyp < 0.08) ? 0.9 : 1))
          }
          if (fog) top = mixc(top, HAZE, fog)
          const y0 = yT < 0 ? 0 : yT
          if (free) { for (let o = y0 * D + px, e = cy * D; o < e; o += D) if (buf[o] === 0) buf[o] = top }
          else for (let o = y0 * D + px, e = cy * D; o < e; o += D) buf[o] = top
          ybuf[px] = y0
        }
      }
      // sky, and a flat layer of blocky clouds above
      const cl = CLOUD_ALT - A
      for (let y = 0; y < D; y++) {
        const above = hz - y
        const t = Math.sqrt(Math.max(0, Math.min(1, above / (D * 0.5))))
        for (let i = 0; i < 4; i++) skyRow[i] = mixc(HAZE, SKY_TOP, Math.min(1, Math.floor((t + (BAYER[(y & 3) * 4 + i] / 16) * 0.1) * 10) / 10))
        let bx = 0, by = 0, sx = 0, sy = 0, cloudCol = 0, clouds = false
        if (above > 0 && cl > 0) {
          const dist = (cl * F) / above
          sx = (rx * dist) / F; sy = (ry * dist) / F
          bx = cam.x + fx * dist - sx * half + time * 4
          by = cam.y + fy * dist - sy * half
          cloudCol = mixc(C.snow, HAZE, Math.min(1, Math.round((dist / 2600) * 4) / 4))
          clouds = dist < 2600
        }
        for (let px = 0, o = y * D; px < D; px++, o++) {
          if (y >= ybuf[px] || buf[o] !== 0) continue
          buf[o] = clouds && cloudMap[((Math.floor((by + sy * px) / 24) & 63) << 6) | (Math.floor((bx + sx * px) / 24) & 63)] ? cloudCol : skyRow[px & 3]
        }
      }
      sctx.putImageData(img, 0, 0)
      return { fx, fy, rx, ry }
    }

    // the jet: every voxel turned by yaw, pitch and roll, projected, drawn far to near, then one dark outline
    const drawJet = (view, hz) => {
      const P = pbuf.width
      const dx = jet.x - cam.x, dy = jet.y - cam.y
      const depth = dx * view.fx + dy * view.fy
      if (depth < 2) return null
      const across = dx * view.rx + dy * view.ry
      const s = (VOX * F) / depth                   // screen px per voxel
      const cy0 = Math.cos(jet.yaw), sy0 = Math.sin(jet.yaw), cp = Math.cos(jet.pitch), sp = Math.sin(jet.pitch), cr = Math.cos(jet.roll), sr = Math.sin(jet.roll)
      const ox = P / 2, oy = P / 2
      const pts = []
      for (const v of plane) {
        const rot = (x, y, z) => {
          const x1 = x * cr + z * sr, z1 = -x * sr + z * cr          // roll about the nose axis
          const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp          // pitch
          return [x1 * sy0 * -1 + y2 * cy0, x1 * cy0 + y2 * sy0, z2]  // yaw: local x is to the right of the heading
        }
        const [wx, wy, wz] = rot(v.x, v.y, v.z)
        const [nx, ny, nz] = rot(v.n[0], v.n[1], v.n[2])
        // into view space: across, ahead, up
        const vx = wx * view.rx + wy * view.ry, vy = wx * view.fx + wy * view.fy
        const light = Math.max(0, nx * SUN[0] + ny * SUN[1] + nz * SUN[2])
        const f = 0.62 + light * 0.5
        pts.push([vy - wz * 0.3, ox + vx * s, oy - (wz + vy * 0.28) * s, `rgb(${Math.min(255, v.rgb[0] * f) | 0},${Math.min(255, v.rgb[1] * f) | 0},${Math.min(255, v.rgb[2] * f) | 0})`])
      }
      pts.sort((a, b) => b[0] - a[0])
      pctx.clearRect(0, 0, P, P)
      const sz = Math.max(1, Math.ceil(s))
      for (const [, x, y, c] of pts) { pctx.fillStyle = c; pctx.fillRect(Math.round(x - sz / 2), Math.round(y - sz / 2), sz, sz) }
      const im = pctx.getImageData(0, 0, P, P), d = im.data, ring = []
      for (let y = 1; y < P - 1; y++)
        for (let x = 1; x < P - 1; x++) {
          const i = y * P + x
          if (d[i * 4 + 3] === 0 && (d[i * 4 + 7] || d[i * 4 - 1] || d[(i + P) * 4 + 3] || d[(i - P) * 4 + 3])) ring.push(i)
        }
      for (const i of ring) d.set([22, 28, 44, 255], i * 4)
      pctx.putImageData(im, 0, 0)
      return { x: D / 2 + (across * F) / depth - ox, y: hz + ((cam.alt - jet.alt) * F) / depth - oy, depth }
    }

    const render = () => {
      // put the jet a little below the middle of the frame
      const hz = Math.round(D / 2 + H * 0.06 - (UP * F) / BACK)
      const view = drawWorld(hz)
      ctx.imageSmoothingEnabled = false
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.rotate(-cam.roll)
      ctx.translate(-D / 2, -D / 2)
      ctx.drawImage(sheet, 0, 0)
      // its shadow on whatever is below, drawn where the sun puts it
      const g = HM[((Math.floor(jet.y) & NM) << SH) | (Math.floor(jet.x) & NM)]
      const lift = jet.alt - g
      const shx = jet.x - (SUN[0] / SUN[2]) * lift, shy = jet.y - (SUN[1] / SUN[2]) * lift
      const sdx = shx - cam.x, sdy = shy - cam.y, sd = sdx * view.fx + sdy * view.fy
      if (sd > 2) {
        const sxp = D / 2 + ((sdx * view.rx + sdy * view.ry) * F) / sd, syp = hz + ((cam.alt - g) * F) / sd
        const span = (32 * VOX * F) / sd
        ctx.globalAlpha = 0.22
        ctx.fillStyle = '#0b2140'
        ctx.fillRect(Math.round(sxp - span / 2), Math.round(syp), Math.round(span), Math.max(1, Math.round(span * 0.12)))
        ctx.fillRect(Math.round(sxp - span * 0.08), Math.round(syp - span * 0.12), Math.round(span * 0.16), Math.round(span * 0.36))
        ctx.globalAlpha = 1
      }
      const j = drawJet(view, hz)
      if (j) ctx.drawImage(pbuf, Math.round(j.x), Math.round(j.y))
      ctx.restore()
    }

    // 60 fps while a frame is cheap, 30 when it is not
    const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16)
    let last = performance.now(), acc = 0, cost = 8, smooth = true
    const frame = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      acc += dt
      raf(frame)
      smooth = cost < (smooth ? 16 : 12)   // with some slack, so it does not flip back and forth
      if (acc < (smooth ? 1 / 61 : 1 / 31)) return
      step(acc)
      acc = 0
      const t0 = performance.now()
      render()
      cost += (performance.now() - t0 - cost) * 0.1
    }
    step(0.5)
    for (let i = 0; i < 40; i++) step(0.05)   // settle the camera behind the jet before the first frame
    if (still) render()
    else raf(frame)
  }
}

onmessage = ({ data }) => {
  if (data.canvas) start(data.canvas, data.size, data.still)
  else if (data.size) onResize(data.size)
}
