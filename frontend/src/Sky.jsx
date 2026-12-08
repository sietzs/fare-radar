import { useEffect, useRef } from 'react'

// Pixel flight world behind the UI: banded sky, perspective sea with procedural islands, drifting clouds and
// sprite-stacked fighter jets (strip from art/draw_fighter.py, carved with the sprite-stacking skill). Everything is drawn
// into a low-res buffer and upscaled with nearest filtering, so it stays light (no WebGL).
const PX = 3          // screen px per art px
const COUNT = 14      // slices in /fighter.png
const PLANE_BUF = 76
const INK = [28, 40, 70]
const FPS = 30
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const SKY = ['#3f7fc4', '#4a8acb', '#5795d2', '#64a0d8', '#72abde', '#81b7e4', '#92c3ea', '#a5cfef', '#b9dbf3', '#cde6f7', '#dfeffa']
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

// value noise (hash grid + smoothstep), 4 octaves
function hash(x, y) {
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
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1, y * 2.1) * 0.27 + vnoise(x * 4.3, y * 4.3) * 0.15 + vnoise(x * 8.7, y * 8.7) * 0.08

function makeWorld(W, H) {
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const g = c.getContext('2d')
  const img = g.createImageData(W, H)
  const horizon = Math.round(H * 0.46)
  const sky = SKY.map(hex)
  const haze = hex('#d9ecf8')
  const P = {
    deep: hex('#1d4f9c'), sea: hex('#2b67b8'), sea2: hex('#3a7cc8'), shallow: hex('#4fa3d6'), reef: hex('#69c3dc'),
    sand: hex('#e9dca8'), grass: hex('#6dbb4a'), grass2: hex('#58a63d'), forest: hex('#3d8a33'), forest2: hex('#2e6f2c'),
    rock: hex('#8d8f86'), rock2: hex('#a9aba1'), foam: hex('#e8f4fb'),
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const b = BAYER[(y % 4) * 4 + (x % 4)] / 16
      let col
      if (y < horizon) {
        const t = (y / horizon) * (sky.length - 1)
        const i = Math.floor(t)
        col = sky[Math.min(i + (t - i > b ? 1 : 0), sky.length - 1)]
      } else {
        const d = y - horizon + 1.5                 // rows below horizon
        const z = 70 / d                            // distance
        const wx = ((x - W / 2) / W) * z * 2.2
        const wy = z * 1.3
        const n = fbm(wx + 13.7, wy + 4.1)
        if (n > 0.6) {
          const k = (n - 0.6) / 0.4
          col = k < 0.05 ? P.sand : k < 0.2 ? (b < 0.5 ? P.grass : P.grass2) : k < 0.42 ? (b < 0.35 ? P.grass2 : P.forest) : k < 0.6 ? (b < 0.5 ? P.forest : P.forest2) : (b < 0.5 ? P.rock : P.rock2)
        } else if (n > 0.565) col = P.reef
        else if (n > 0.52) col = P.shallow
        else col = n > 0.45 ? P.sea2 : n > 0.36 ? P.sea : P.deep
        if (n <= 0.6 && n > 0.595 && b > 0.4) col = P.foam
        if (n < 0.52 && hash(x * 7, y * 13) > 0.996 - Math.min(d / H, 0.4) * 0.01) col = P.foam   // wave glints
        const fog = Math.max(0, 1 - d / (H * 0.32))   // aerial perspective toward the horizon
        col = mix(col, haze, Math.floor((fog * 0.85 + b * 0.25) * 4) / 4)
      }
      img.data.set([...col, 255], (y * W + x) * 4)
    }
  }
  g.putImageData(img, 0, 0)
  return { canvas: c, horizon }
}

function makeCloud(rand, big) {
  const w = (big ? 40 : 18) + Math.floor(rand() * (big ? 50 : 26)), h = (big ? 12 : 6) + Math.floor(rand() * (big ? 8 : 4))
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const g = c.getContext('2d')
  const blobs = Array.from({ length: big ? 7 : 4 }, () => [4 + rand() * (w - 8), h * 0.55 + rand() * h * 0.2, 2 + rand() * h * 0.5])
  const hit = (x, y) => blobs.some(([bx, by, r]) => (x - bx) ** 2 + ((y - by) * 1.5) ** 2 < r * r)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!hit(x, y) || y >= h - 1) continue
      g.fillStyle = !hit(x, y + 2) ? '#c9dcef' : !hit(x - 1, y - 2) ? '#ffffff' : '#f1f7fc'
      g.fillRect(x, y, 1, 1)
    }
  return c
}

// Sprite stack with bank and pitch: upper slices shift along the sprite's local axes in proportion to (z - centre),
// and the span narrows with cos(roll), so a banking jet reads as tilted in 3D rather than slid sideways.
function drawStack(ctx, sheet, x, y, turn, squash, roll = 0, pitch = 0, spacing = 1) {
  const w = sheet.width / COUNT, h = sheet.height, c = (COUNT - 1) / 2
  const span = Math.max(0.5, Math.abs(Math.cos(roll)))
  for (let z = 0; z < COUNT; z++) {
    ctx.save()
    ctx.translate(x, y - z * spacing * Math.cos(pitch))
    ctx.scale(1, squash)
    ctx.rotate(turn)
    ctx.translate((z - c) * Math.sin(roll) * 0.9, (z - c) * Math.sin(pitch) * 0.9)
    ctx.scale(span, 1)
    ctx.drawImage(sheet, z * w, 0, w, h, -(w - 1) * 0.5, -(h - 1) * 0.5, w, h)
    ctx.restore()
  }
}

// screen position of a point given in the sprite's local frame (nose = +y), mid-stack height
function localToBuf(lx, ly, cx, cy, turn, squash, liftMid) {
  const rx = lx * Math.cos(turn) - ly * Math.sin(turn)
  const ry = (lx * Math.sin(turn) + ly * Math.cos(turn)) * squash
  return [cx + rx, cy + ry - liftMid]
}

// one 1px outline around the finished stack, never per slice
function outline(ctx, n) {
  const img = ctx.getImageData(0, 0, n, n)
  const d = img.data
  const a = (i) => d[i * 4 + 3] > 0
  const ring = []
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      if (!a(i) && ((x > 0 && a(i - 1)) || (x < n - 1 && a(i + 1)) || (y > 0 && a(i - n)) || (y < n - 1 && a(i + n)))) ring.push(i)
    }
  for (const i of ring) d.set([...INK, 255], i * 4)
  ctx.putImageData(img, 0, 0)
}

// ---- 3D flight: world x (right), h (altitude), z (distance ahead of the camera) -> perspective projection ----
const CAM_H = 34
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

function spawnFighter(rand, anywhere) {
  return {
    x: (rand() - 0.5) * 50, h: 12 + rand() * 34, z: anywhere ? 70 + rand() * 110 : 190,
    yaw: anywhere ? rand() * Math.PI * 2 : -Math.PI / 2 + (rand() - 0.5),   // new arrivals fly in from the horizon
    yawRate: 0, roll: 0, pitch: 0, climb: 0, v: 17 + rand() * 9, phase: rand() * 100, trail: [], tips: [],
  }
}

export default function Sky() {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const sheet = new Image()
    sheet.src = '/fighter.png'
    const pbuf = Object.assign(document.createElement('canvas'), { width: PLANE_BUF, height: PLANE_BUF })
    const pctx = pbuf.getContext('2d', { willReadFrequently: true })
    let seed = 11
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches

    let W = 0, H = 0, F = 1, world = null, clouds = [], planes = [], time = 0
    const resize = () => {
      W = Math.ceil(innerWidth / PX)
      H = Math.ceil(innerHeight / PX)
      F = H * 0.9
      canvas.width = W
      canvas.height = H
      world = makeWorld(W, H)
      const hz = world.horizon
      clouds = [
        ...Array.from({ length: Math.ceil(W / 90) + 1 }, () => ({ img: makeCloud(rand, false), x: rand() * W, y: hz - 6 - rand() * hz * 0.5, v: 0.6 + rand() })),
        ...Array.from({ length: Math.ceil(W / 120) + 1 }, () => ({ img: makeCloud(rand, true), x: rand() * W, y: hz + 6 + rand() * (H - hz) * 0.8, v: 2 + rand() * 2, shadow: true })),
      ]
      planes = Array.from({ length: Math.max(3, Math.round(W / 220)) }, () => spawnFighter(rand, true))
    }
    resize()
    addEventListener('resize', resize)
    const proj = (x, h, z) => [W / 2 + (x * F) / z, world.horizon + ((CAM_H - h) * F) / z]

    const fly = (p, dt) => {
      // wander, then steer back toward the middle of the view when drifting out of it
      let want = Math.sin(time * 0.37 + p.phase) * 0.55 + Math.sin(time * 0.11 + p.phase * 2) * 0.35
      const limit = ((W / 2) * p.z) / F * 0.8
      if (Math.abs(p.x) > limit || p.z < 60 || p.z > 200) {
        want = clamp(wrap(Math.atan2(95 - p.z, -p.x) - p.yaw) * 1.6, -1, 1)
      }
      p.yawRate += (want - p.yawRate) * Math.min(1, dt * 1.4)
      p.yaw = wrap(p.yaw + p.yawRate * dt)
      p.roll += (clamp(-p.yawRate * 1.1, -0.85, 0.85) - p.roll) * Math.min(1, dt * 2.5)   // bank into the turn
      const hWant = 26 + Math.sin(time * 0.29 + p.phase) * 17
      p.climb += (clamp((hWant - p.h) * 0.7, -9, 9) - p.climb) * Math.min(1, dt * 2)
      p.h += p.climb * dt
      p.pitch = clamp(p.climb / p.v, -0.55, 0.55)
      p.x += Math.cos(p.yaw) * p.v * dt
      p.z += Math.sin(p.yaw) * p.v * dt
    }

    let raf = 0, last = performance.now(), acc = 0
    const frame = (t) => {
      const dt = Math.min((t - last) / 1000, 0.1)
      last = t
      acc += dt
      if (!still) raf = requestAnimationFrame(frame)
      if (!still && acc < 1 / FPS) return
      const step = still ? 0 : acc
      acc = 0
      time += step

      ctx.imageSmoothingEnabled = false
      ctx.drawImage(world.canvas, 0, 0)
      for (const c of clouds) {
        c.x += c.v * step
        if (c.x > W + 10) c.x = -c.img.width - 10
        if (c.shadow) {
          ctx.globalAlpha = 0.16
          ctx.fillStyle = '#0b2a5c'
          ctx.fillRect(Math.round(c.x + 6), Math.round(c.y + c.img.height + 4), c.img.width - 8, 3)
          ctx.globalAlpha = 1
        }
        ctx.drawImage(c.img, Math.round(c.x), Math.round(c.y))
      }

      for (const p of planes) fly(p, step)
      planes.forEach((p, i) => { if (p.z < 42 || p.z > 240) planes[i] = spawnFighter(rand, false) })
      // far first, so nearer jets pass in front
      for (const p of [...planes].sort((a, b) => b.z - a.z)) {
        const [sx, sy] = proj(p.x, p.h, p.z)
        const [ax, ay] = proj(p.x + Math.cos(p.yaw) * 3, p.h + p.climb * 0.12, p.z + Math.sin(p.yaw) * 3)
        const turn = Math.atan2(ay - sy, ax - sx) - Math.PI / 2      // strip nose points +y
        const squash = clamp(0.4 + ((CAM_H - p.h + 20) / p.z) * 0.6, 0.4, 0.75)   // oblique, like a chase camera
        const sc = p.z < 68 ? 2 : 1                                    // integer zoom keeps pixels crisp
        const fade = p.z > 140 ? 0.7 : 1

        // shadow on the sea, directly below
        const [gx, gy] = proj(p.x, 0, p.z)
        if (gy < H && gy > world.horizon) {
          ctx.globalAlpha = 0.2 * fade
          ctx.fillStyle = '#0b2a5c'
          const sw = Math.round(14 * sc * Math.max(0.4, Math.abs(Math.cos(p.roll))))
          ctx.fillRect(Math.round(gx - sw / 2), Math.round(gy), sw, Math.max(1, sc))
          ctx.globalAlpha = 1
        }

        // render the jet at 1x, outline once, then blit at the depth zoom
        const B = PLANE_BUF, cx = B / 2, cy = B / 2 + 4, lift = ((COUNT - 1) / 2) * Math.cos(p.pitch)
        pctx.imageSmoothingEnabled = false
        pctx.clearRect(0, 0, B, B)
        drawStack(pctx, sheet, cx, cy, turn, squash, p.roll, p.pitch)
        outline(pctx, B)
        const hl = sheet.height / 2
        const [tx, ty] = localToBuf(0, -hl - 1, cx, cy, turn, squash, lift)
        if (step) {   // afterburner flicker
          pctx.fillStyle = Math.sin(time * 40 + p.phase) > 0 ? '#ffd166' : '#ff7a2e'
          pctx.fillRect(Math.round(tx) - 1, Math.round(ty) - 1, 3, 3)
        }
        const toScreen = ([bx, by]) => [sx + (bx - cx) * sc, sy + (by - cy) * sc]

        // contrails: tail always, wingtip vortices when pulling hard
        if (step) {
          const [qx, qy] = toScreen([tx, ty])
          const prev = p.trail[p.trail.length - 1]   // fill the gap so the trail is continuous
          const n = prev ? Math.min(40, Math.ceil(Math.hypot(qx - prev.x, qy - prev.y))) : 1
          for (let k = 1; k <= n; k++) {
            const f = k / n
            p.trail.push({ x: prev ? prev.x + (qx - prev.x) * f : qx, y: prev ? prev.y + (qy - prev.y) * f : qy, age: 0, w: sc })
          }
          if (Math.abs(p.roll) > 0.5) {
            const half = (sheet.width / COUNT / 2) * Math.max(0.5, Math.abs(Math.cos(p.roll)))
            for (const side of [-1, 1]) {
              const [wx, wy] = toScreen(localToBuf(side * half, -hl * 0.4, cx, cy, turn, squash, lift))
              p.tips.push({ x: wx, y: wy, age: 0, w: 1 })
            }
          }
        }
        ctx.fillStyle = '#ffffff'
        for (const list of [p.trail, p.tips]) {
          for (const d of list) {
            ctx.globalAlpha = (1 - d.age / 3.5) * 0.8 * fade
            ctx.fillRect(Math.round(d.x), Math.round(d.y), d.w + 1, d.w + 1)
          }
        }
        p.trail = p.trail.filter((d) => (d.age += step) < 3.5)
        p.tips = p.tips.filter((d) => (d.age += step) < 1.6)

        ctx.globalAlpha = fade
        ctx.drawImage(pbuf, Math.round(sx - cx * sc), Math.round(sy - cy * sc), B * sc, B * sc)
        ctx.globalAlpha = 1
      }
    }
    sheet.onload = () => {
      if (sheet.width % COUNT !== 0) throw new Error(`fighter strip width ${sheet.width} not divisible by ${COUNT}`)
      raf = requestAnimationFrame(frame)
    }
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={ref} className="sky" aria-hidden="true" />
}
