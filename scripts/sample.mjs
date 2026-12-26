// Reproducible, camera-free fixture for the complete video tracking pipeline.
// Run from the project root with Node.js and FFmpeg with libvpx-vp9 on PATH.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'

const W = 960,
  H = 540,
  R = 17,
  ground = 439,
  fps = 30,
  count = 108
const scale = 140,
  gravity = 9.81 * scale,
  restitution = 0.74
const floor = ground + R
const clamp = (t, max = 1) => Math.max(0, Math.min(max, t))
const byte = (t) => Math.round(clamp(t, 255))
const sq = (x) => x * x

// Compute ballistic arcs from the exact time of first impact and successive
// flight durations. The collision clock is independent of the sample clock.
function position(t) {
  const x = 105 + t * 200,
    vy = -190
  const speed = Math.sqrt(vy ** 2 + 2 * gravity * (ground - 142))
  const first = (speed - vy) / gravity
  if (t < first) return { x, y: 142 + vy * t + 0.5 * gravity * t * t }
  let u = speed * restitution,
    s = t - first
  while (s > (2 * u) / gravity && u > 0.01) {
    s -= (2 * u) / gravity
    u *= restitution
  }
  return { x, y: u <= 0.01 ? ground : ground - u * s + 0.5 * gravity * s ** 2 }
}

let state = 15997
function random() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return state / 4294967296
}

const backdrop = Buffer.alloc(W * H * 3)
function blend(buf, x, y, r, g, b, alpha = 1) {
  const k = 3 * (x + y * W),
    a = clamp(alpha)
  buf[k] = byte(buf[k] * (1 - a) + r * a)
  buf[k + 1] = byte(buf[k + 1] * (1 - a) + g * a)
  buf[k + 2] = byte(buf[k + 2] * (1 - a) + b * a)
}

function rect(x, y, w, h, rgb, opacity = 1) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) blend(backdrop, i, j, ...rgb, opacity)
}

const white = [208, 227, 232],
  ink = [9, 18, 28],
  accent = [93, 226, 201]
const glyphs = {
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  m: ['00000', '00000', '11111', '10101', '10101'],
}

function label(x, y, text) {
  for (const ch of text) {
    const rows = glyphs[ch]
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i < rows[j].length; i++) {
        if (rows[j][i] === '1') rect(x + 2 * i, y + 2 * j, 2, 2, white, 0.9)
      }
    }
    x += (rows[0].length + 2) * 2
  }
}

function stage() {
  for (let y = 0; y < H; y++) {
    const brushed = random() * 3
    for (let x = 0; x < W; x++) {
      const grain = (random() + random() - 1) * 3.5
      if (y < floor) {
        const light = 48 * Math.exp(-sq((x - 300) / 440) - sq((y + 30) / 360))
        const edge = 0.75 * Math.exp(-(floor - y) / 24)
        const v = (13 + light + grain) * (1 - edge)
        blend(backdrop, x, y, v * 0.7, v + 10, v * 1.05 + 17)
      } else {
        const d = y - floor
        const light = 32 * Math.exp(-sq((x - 340) / 500)) + 26 * Math.exp(-d / 16)
        const v = 25 + light + grain + brushed
        blend(backdrop, x, y, v * 0.8, v + 6, v + 14)
      }
    }
  }
  for (let i = 0; i <= 30; i++) {
    const y = floor - 14 * i
    if (i % 5 === 0 && i) rect(66, y, W - 132, 1, white, i % 10 ? 0.055 : 0.14)
    else for (let x = 130; x <= 830; x += 70) rect(x, y, 1, 1, white, 0.25)
  }
  for (let x = 130; x <= 830; x += 70) {
    rect(x, 22, 1, floor - 22, white, 0.06)
    for (const y of [36, 176, 316]) {
      rect(x - 3, y, 7, 1, white, 0.22)
      rect(x, y - 3, 1, 7, white, 0.22)
    }
  }
  for (const right of [false, true]) {
    const x = right ? W - 60 : 60
    rect(right ? x - 5 : x - 41, 0, 46, floor, ink, 0.5)
    rect(x, 0, 1, floor, white, 0.45)
    for (let i = 0; i <= 30; i++) {
      const y = floor - i * 14,
        n = i % 10 === 0 ? 15 : i % 5 === 0 ? 11 : 6
      rect(right ? x : x - n + 1, y, n, 1, i % 10 === 0 ? accent : white, 0.8)
      if (i && i % 10 === 0) label(right ? x + 17 : x - 36, y - 5, i / 10 + 'm')
    }
  }
  rect(0, floor, W, 1, white, 0.78)
  rect(0, floor + 1, W, 3, ink, 0.52)
  rect(0, 514, W, 1, ink, 0.65)
  rect(0, 515, W, 1, white, 0.3)
  for (let x = 4; x < W; x += 14) {
    const major = (x - 4) % 140 === 0
    rect(x, 516, 1, major ? 12 : 6, major ? accent : white, major ? 1 : 0.4)
  }
}

function frame({ x, y }) {
  const buf = Buffer.from(backdrop)
  const height = ground - y
  const blur = 13 + height * 0.08
  for (let j = floor; j < floor + 58; j++) {
    for (let i = Math.floor(x - 88); i <= x + 122; i++) {
      const dx = i + 0.5 - x,
        dy = j + 0.5 - floor
      const shadow = Math.exp(-sq((dx - height * 0.13) / blur) - sq((dy - 2) / (0.39 * blur)))
      const reflection = Math.exp(-sq(dx / (R + dy / 4)) - dy / 23 - height / 29)
      blend(buf, i, j, 4, 9, 13, (shadow * 0.8) / (1 + height / 80))
      blend(buf, i, j, 230, 84, 18, reflection * 0.37)
    }
  }
  for (let j = Math.floor(y - R - 1); j <= y + R + 1; j++) {
    for (let i = Math.floor(x - R - 1); i <= x + R + 1; i++) {
      const a = (i + 0.5 - x) / R,
        b = (j + 0.5 - y) / R
      const distance = Math.hypot(a, b)
      if (distance > 1.04) continue
      const z = Math.sqrt(Math.max(0, 1 - distance ** 2))
      const light = clamp(-0.33 * a - 0.6 * b + 0.72 * z)
      const spec = Math.exp(-sq((a + 0.31) / 0.21) - sq((b + 0.47) / 0.13))
      const rim = 32 * (1 - z) ** 3
      const grain = (random() - 0.5) * 4
      blend(
        buf,
        i,
        j,
        201 + 56 * light + rim + spec * 60 + grain,
        70 + 59 * light + rim + spec * 100 + grain,
        13 + 19 * light + rim + spec * 158 + grain,
        0.5 + (1 - distance) * R,
      )
    }
  }
  return buf
}

mkdirSync('dist', { recursive: true })
stage()
const truth = Array.from({ length: count }, (_, i) => ({ t: i / fps, ...position(i / fps) }))
function* frames() {
  for (const p of truth) yield frame(p)
}
const ffmpeg = spawn(
  'ffmpeg',
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-video_size',
    W + 'x' + H,
    '-pixel_format',
    'rgb24',
    '-framerate',
    String(fps),
    '-i',
    'pipe:0',
    '-c:v',
    'libvpx-vp9',
    '-crf',
    '19',
    '-b:v',
    '0',
    '-deadline',
    'good',
    '-cpu-used',
    '3',
    '-threads',
    '2',
    '-g',
    '15',
    '-lag-in-frames',
    '0',
    '-pix_fmt',
    'yuv420p',
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:v',
    '+bitexact',
    '-vf',
    'settb=1/1000,setpts=trunc(N*1000/30)',
    '-enc_time_base',
    '1:1000',
    '-fps_mode',
    'passthrough',
    'dist/marker.webm',
  ],
  { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true },
)
const [[code]] = await Promise.all([once(ffmpeg, 'close'), pipeline(frames(), ffmpeg.stdin)])
if (code !== 0) throw new Error('FFmpeg exited with code ' + code)
const csv = truth.map(({ t, x, y }) => [t, x, y].map((v) => v.toFixed(9)).join(','))
writeFileSync('dist/marker-truth.csv', ['t,x,y', ...csv, ''].join('\n'))
console.log('Generated dist/marker.webm and dist/marker-truth.csv (' + count + ' samples).')

// Decode the compressed artifact one frame at a time. This check exercises
// segmentation and physics on decoded pixels, independently of browser seeks.
async function verify() {
  const { MarkerTracker } = await import('../src/tracker.js')
  const { fitMotion } = await import('../src/physics.js')
  const tracker = new MarkerTracker(W, H, { x: 105, y: 142, radius: R })
  const decoder = spawn(
    'ffmpeg',
    ['-loglevel', 'error', '-i', 'dist/marker.webm', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true },
  )
  const closed = once(decoder, 'close')
  const rgba = Buffer.alloc(W * H * 4),
    points = []
  function crop(left, top, w, h, outWidth, outHeight) {
    if (w !== outWidth || h !== outHeight) throw new Error('Unexpected scaling of benchmark frame.')
    const pixels = Buffer.alloc(w * h * 4)
    for (let j = 0; j < h; j++) {
      const k = 4 * ((top + j) * W + left)
      rgba.copy(pixels, j * 4 * w, k, k + w * 4)
    }
    return pixels
  }
  let fill = 0,
    error2 = 0,
    maxError = 0
  for await (const chunk of decoder.stdout) {
    let offset = 0
    while (offset < chunk.length) {
      const n = chunk.copy(rgba, fill, offset)
      offset += n
      fill += n
      if (fill < rgba.length) continue
      fill = 0
      const actual = truth[points.length]
      if (!actual) throw new Error('Unexpected extra frame.')
      const point = tracker.sample(actual.t, crop)
      if (!point) throw new Error('Tracker missed frame ' + points.length)
      const d = Math.hypot(point.x - actual.x, point.y - actual.y)
      maxError = Math.max(maxError, d)
      error2 += d ** 2
      points.push(point)
    }
  }
  const [status] = await closed
  if (status !== 0 || fill || points.length !== count) throw new Error('Incomplete FFmpeg decode.')
  const fit = fitMotion(points, { model: 'bounce', cutoff: 2.15, ppm: scale, floorY: ground })
  const rmse = Math.sqrt(error2 / count)
  const { g, e } = fit.params
  console.log({
    tracked: points.length,
    centroidRMSE: rmse,
    maxError,
    g,
    e,
    heldOutRMSE: fit.testRMSE,
  })
  if (
    !(
      fit.trainCount === 65 &&
      fit.testCount === 43 &&
      Number.isFinite(fit.testRMSE) &&
      rmse < 1 &&
      maxError < 2 &&
      Math.abs(g - 9.81) < 0.1 &&
      Math.abs(e - restitution) < 0.01 &&
      fit.testRMSE < 4
    )
  ) {
    throw new Error('Synthetic benchmark outside the expected tolerances.')
  }
}

if (process.argv.includes('--verify')) await verify()
