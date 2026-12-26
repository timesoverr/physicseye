// All coordinates refer to the original (unscaled) image, with y increasing down.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const sq = (x) => x * x

// Opponent color distance. Give the brightness component less influence
// when the seed has enough chroma to distinguish it in shadow.
function distance2(r, g, b, c) {
  const dr = r - c.r,
    dg = g - c.g,
    db = b - c.b
  const y = (dr + dg + db) / 3
  return c.ky * y * y + 0.55 * (sq(dr - y) + sq(dg - y) + sq(db - y))
}

function color(r, g, b) {
  const chroma = Math.max(r, g, b) - Math.min(r, g, b)
  return { r, g, b, ky: clamp(1 - chroma / 140, 0.2, 1) }
}

// Select a representative patch color, not just the clicked pixel (which
// may be a highlight or a seam). Favor colors absent from the outer ring.
function learn(data, w, h, x, y, radius) {
  const core = [],
    ring = []
  const step = Math.max(1, Math.floor(radius / 8))
  for (let j = 0; j < h; j += step) {
    for (let i = 0; i < w; i += step) {
      const d = (sq(i + 0.5 - x) + sq(j + 0.5 - y)) / sq(radius)
      if (d > 0.36 && (d < 3 || d > 6)) continue
      const k = (j * w + i) * 4
      const c = color(data[k], data[k + 1], data[k + 2])
      c.weight = 1 / (1 + 12 * d)
      if (d < 1) core.push(c)
      else ring.push(c)
    }
  }
  if (!core.length) throw new Error('Select the center of a visible marker.')
  let best = -Infinity,
    seed
  for (const c of core) {
    let support = 0,
      surround = 0
    for (const p of core) support += p.weight * Math.max(0, 1 - distance2(p.r, p.g, p.b, c) / 1600)
    for (const p of ring) surround += Math.max(0, 1 - distance2(p.r, p.g, p.b, c) / 1600)
    const score = support * (1 - (0.96 * surround) / Math.max(1, ring.length))
    if (score > best) {
      best = score
      seed = c
    }
  }
  const distances = ring.map((p) => Math.sqrt(distance2(p.r, p.g, p.b, seed))).sort((a, b) => a - b)
  const contrast = distances[Math.floor(distances.length / 3)] ?? 110
  seed.threshold = clamp(contrast * 0.58, 17, 76 - 16 * seed.ky)
  return seed
}

// Fallback for colored markers next to a similarly shaded hand or support.
// Project onto the seed chroma minus the median surrounding chroma. A local
// center-surround filter is insensitive to a change in background brightness.
function huePatch(data, w, h, x, y, r, travel, model, dx, dy) {
  const boxX = Math.max(2, Math.round(Math.max(r * 0.67, Math.abs(dx) * 0.41)))
  const boxY = Math.max(2, Math.round(Math.max(r * 0.67, Math.abs(dy) * 0.41)))
  if (!model) {
    if (x < r || y < r || x > w - r || y > h - r) return
    const inner = [],
      outer = []
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const distance = Math.hypot(i + 0.5 - x, j + 0.5 - y) / r
        const k = 4 * (j * w + i)
        const rg = data[k] - data[k + 1],
          bg = data[k + 2] - data[k + 1]
        if (distance < 0.8) inner.push([rg, bg])
        if (distance > 1.6 && distance < 2.6) outer.push([rg, bg])
      }
    if (!inner.length || !outer.length) return
    const median = (ar, k) => ar.map((p) => p[k]).sort((a, b) => a - b)[ar.length >> 1]
    const a = median(inner, 0) - median(outer, 0)
    const b = median(inner, 1) - median(outer, 1)
    const norm = Math.sqrt(sq(a) + sq(b) - a * b)
    if (norm < 16) return
    model = { r: (a - b / 2) / norm, b: (b - a / 2) / norm, min: Math.max(3.5, norm * 0.06) }
  }
  const stride = w + 1,
    summed = new Float64Array(stride * (h + 1))
  for (let j = 0; j < h; j++) {
    let row = 0
    for (let i = 0; i < w; i++) {
      const k = 4 * (j * w + i)
      row += model.r * (data[k] - data[k + 1]) + model.b * (data[k + 2] - data[k + 1])
      summed[(j + 1) * stride + i + 1] = row + summed[j * stride + i + 1]
    }
  }
  function sum(i, j, dx, dy) {
    const top = (j - dy) * stride,
      bottom = (j + dy) * stride
    return (
      summed[bottom + i + dx] - summed[bottom + i - dx] - summed[top + i + dx] + summed[top + i - dx]
    )
  }
  const extent = travel === null ? r * 1.2 : Math.max(r * 2.8, travel * 2.3)
  let best = 0,
    point
  for (let j = 2 * boxY; j <= h - 2 * boxY; j++) {
    for (let i = 2 * boxX; i <= w - 2 * boxX; i++) {
      const d = Math.hypot(i - x, j - y)
      if (
        d > extent ||
        Math.abs(i - x) > r * 2.4 + 2.3 * Math.abs(dx) ||
        Math.abs(j - y) > r * 2.4 + 2.3 * Math.abs(dy)
      )
        continue
      const center = sum(i, j, boxX, boxY)
      const contrast = (4 * center - sum(i, j, 2 * boxX, 2 * boxY)) / (12 * boxX * boxY)
      if (contrast < model.min) continue
      const score = contrast * (1 - (0.55 * d) / extent)
      if (score > best) {
        best = score
        point = { x: i, y: j, model, confidence: clamp(0.32 + (0.23 * score) / model.min, 0, 0.92) }
      }
    }
  }
  return point
}

// Short horizontal/vertical bridges close stripes without using fabricated
// pixels in the centroid or the color update.
function closeGaps(mask, w, h, gap) {
  for (const [lines, len, di, dj] of [
    [h, w, 1, w],
    [w, h, w, 1],
  ]) {
    for (let j = 0; j < lines; j++) {
      let prev = -gap - 2
      for (let i = 0, k = j * dj; i < len; i++, k += di) {
        if (mask[k] !== 1) continue
        if (i - prev <= gap + 1) {
          for (let p = k - di; p > prev * di + j * dj; p -= di) mask[p] = 2
        }
        prev = i
      }
    }
  }
}

function components(data, w, h, c, radius) {
  const mask = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  const limit = c.threshold ** 2
  for (let i = 0, k = 0; i < mask.length; i++, k += 4) {
    if (distance2(data[k], data[k + 1], data[k + 2], c) <= limit) mask[i] = 1
  }
  closeGaps(mask, w, h, clamp(Math.round(radius * 0.28), 1, 10))
  const out = []
  function add(n) {
    if (mask[n] && mask[n] !== 3) {
      queue[len++] = n
      mask[n] = 3
    }
  }
  let len
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || mask[start] === 3) continue
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0
    let area = 0,
      sx = 0,
      sy = 0,
      r = 0,
      g = 0,
      b = 0
    len = 0
    add(start)
    for (let i = 0; i < len; i++) {
      const n = queue[i],
        x = n % w,
        y = (n / w) | 0
      if (x > 0) add(n - 1)
      if (x < w - 1) add(n + 1)
      if (y > 0) add(n - w)
      if (y < h - 1) add(n + w)
      const k = n * 4
      if (distance2(data[k], data[k + 1], data[k + 2], c) > limit) continue
      sx += x + 0.5
      sy += y + 0.5
      area++
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
      r += data[k]
      g += data[k + 1]
      b += data[k + 2]
    }
    // Edge-clipped objects have systematically biased centroids.
    if (area < 6 || !x0 || !y0 || x1 === w - 1 || y1 === h - 1) continue
    const width = x1 - x0 + 1,
      height = y1 - y0 + 1
    const aspect = Math.min(width, height) / Math.max(width, height)
    const density = area / (width * height)
    if (density < 0.32 || aspect < 0.48) continue
    out.push({
      x: sx / area,
      y: sy / area,
      area,
      radius: (width + height) / 4,
      aspect,
      density,
      r: r / area,
      g: g / area,
      b: b / area,
    })
  }
  return out
}

// read(left, top, width, height, outWidth, outHeight) supplies row-major RGBA.
// This boundary keeps the tracking algorithm independent of the browser.
export class MarkerTracker {
  constructor(width, height, { x, y, radius }) {
    if (
      ![width, height, x, y, radius].every(Number.isFinite) ||
      width < 6 ||
      height < 6 ||
      x < 0 ||
      x >= width ||
      y < 0 ||
      y >= height ||
      radius < 2 ||
      radius > Math.min(width, height) / 2
    ) {
      throw new RangeError('Choose a marker inside the frame with a radius of at least 2 px.')
    }
    Object.assign(this, { width, height, x, y, radius, vx: 0, vy: 0, speed: 0, hits: 0, misses: 0 })
  }

  sample(t, read) {
    if (!Number.isFinite(t) || t <= this.lastSample) throw new RangeError('Sample times must increase.')
    this.lastSample = t
    const { width, height, x, y, radius, hits, misses } = this
    const dt = hits ? t - this.lastT : 0
    const px = x + this.vx * dt,
      py = y + this.vy * dt
    // A collision can reverse direction between samples, shrinking the apparent displacement.
    // Retain a decaying speed envelope so the first full outbound step stays in bounds.
    const travel = Math.max(Math.hypot(px - x, py - y), this.speed * dt)
    const margin =
      hits === 0
        ? 3.5 * radius + 3
        : hits === 1
          ? Math.max(4 * radius, 0.12 * Math.max(width, height), 24)
          : Math.max(16, 3.5 * radius, (this.hue ? 2.4 : 1.45) * travel + radius + 2) +
            misses * Math.max(radius, 6)
    // Keep both sides of the current position in range at a reversal.
    const left = Math.max(0, Math.floor(x - margin))
    const top = Math.max(0, Math.floor(y - margin))
    const rw = Math.min(width, Math.ceil(x + margin)) - left
    const rh = Math.min(height, Math.ceil(y + margin)) - top
    const scale = Math.max(1, radius / 30, rw / 900, rh / 900)
    const w = Math.ceil(rw / scale),
      h = Math.ceil(rh / scale)
    const kx = rw / w,
      ky = rh / h
    const data = read(left, top, rw, rh, w, h)
    if (!hits) {
      this.seed = learn(data, w, h, (x - left) / kx, (y - top) / ky, radius / kx)
      this.color = { ...this.seed }
    }
    const candidates = this.hue ? [] : components(data, w, h, this.color, radius / kx)
    let match,
      best = -Infinity
    for (const p of candidates) {
      p.x = p.x * kx + left
      p.y = p.y * ky + top
      p.area *= kx * ky
      p.radius *= (kx + ky) / 2
      const d = Math.hypot(p.x - px, p.y - py)
      if (!hits && (d > Math.max(3, p.radius * 0.88) || p.radius > radius * 3.4)) continue
      const sizeRatio = hits ? p.area / this.area : 1
      if (sizeRatio < 0.44 || sizeRatio > 1.95) continue
      const colorCost = distance2(p.r, p.g, p.b, this.color) / sq(this.color.threshold)
      const extent =
        hits < 2 ? margin : Math.max(8, 2.15 * radius, 2.25 * travel) + 0.7 * radius * misses
      if (d > extent) continue
      const score =
        1 -
        0.35 * Math.abs(Math.log(sizeRatio)) -
        (0.33 * d) / extent -
        0.24 * colorCost -
        0.32 * (1 - p.aspect) -
        0.18 * Math.max(0, 0.75 - p.density)
      if (score > best) {
        best = score
        match = p
      }
    }
    // A sparse initial component often covers only the lit side of a marker.
    if (this.hue || (!hits && (!match || match.area < 0.75 * Math.PI * sq(match.radius)))) {
      const p = huePatch(
        data,
        w,
        h,
        (px - left) / kx,
        (py - top) / ky,
        radius / kx,
        hits ? travel / kx : null,
        this.hue,
        (px - x) / kx,
        (py - y) / ky,
      )
      if (p) {
        this.hue = p.model
        match = { x: p.x * kx + left, y: p.y * ky + top }
        best = p.confidence
      }
    }
    if (!match || best < 0.45) {
      if (!hits)
        throw new Error('No distinct marker at the selection. Check its center, contrast and radius.')
      this.misses++
      return null
    }
    if (hits) {
      this.speed = Math.max(0.7 * this.speed, Math.hypot(match.x - x, match.y - y) / dt)
      const gain = hits === 1 || misses ? 1 : 0.85
      this.vx += gain * ((match.x - x) / dt - this.vx)
      this.vy += gain * ((match.y - y) / dt - this.vy)
    }
    if (!this.hue && (!hits || best > 0.75)) {
      this.area = hits ? 0.92 * this.area + 0.08 * match.area : match.area
      this.radius = hits ? 0.92 * radius + 0.08 * match.radius : match.radius
      for (const k of ['r', 'g', 'b']) {
        this.color[k] = 0.83 * this.color[k] + 0.14 * match[k] + 0.03 * this.seed[k]
      }
    }
    this.x = match.x
    this.y = match.y
    this.lastT = t
    this.hits++
    this.misses = 0
    return { t, x: match.x, y: match.y, confidence: clamp(best, 0, 1) }
  }
}

function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException('Tracking canceled.', 'AbortError')
}

function seek(video, t, signal) {
  checkAbort(signal)
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - t) < 0.000001) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    function done(error) {
      clearTimeout(timer)
      video.removeEventListener('seeked', ready)
      video.removeEventListener('error', fail)
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    function ready() {
      if (!video.seeking && video.readyState >= 2) done()
    }
    function fail() {
      done(new Error('This browser could not decode the selected video.'))
    }
    function abort() {
      done(new DOMException('Tracking canceled.', 'AbortError'))
    }
    const timer = setTimeout(() => done(new Error('Video seek timed out. Try a shorter clip.')), 10000)
    video.addEventListener('seeked', ready)
    video.addEventListener('error', fail)
    signal?.addEventListener('abort', abort, { once: true })
    try {
      video.currentTime = t
    } catch (error) {
      done(error)
    }
  })
}

export async function trackVideo(
  video,
  { x, y, radius, start = 0, end = video.duration, fps = 30, signal, onProgress },
) {
  checkAbort(signal)
  const { videoWidth, videoHeight, duration } = video
  if (
    ![start, end, fps, duration].every(Number.isFinite) ||
    start < 0 ||
    start >= end ||
    end > duration + 0.001 ||
    fps <= 0 ||
    fps > 1000
  ) {
    throw new RangeError('Check the selected time interval and sampling rate.')
  }
  const tracker = new MarkerTracker(videoWidth, videoHeight, { x, y, radius })
  const count = Math.ceil((Math.min(end, duration) - start) * fps - 1e-8)
  if (count > 20000)
    throw new RangeError('Choose a shorter clip or lower the sample rate (20,000 samples max).')
  video.pause()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('A 2D canvas is required to analyze video.')
  const read = (left, top, rw, rh, w, h) => {
    if (canvas.width < w) canvas.width = Math.ceil(w / 64) * 64
    if (canvas.height < h) canvas.height = Math.ceil(h / 64) * 64
    ctx.drawImage(video, left, top, rw, rh, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h).data
  }
  const points = []
  for (let i = 0; i < count; i++) {
    const t = start + i / fps
    await seek(video, t, signal)
    checkAbort(signal)
    const point = tracker.sample(t, read)
    if (point) points.push(point)
    onProgress?.({ progress: (i + 1) / count, t, point })
    checkAbort(signal)
    if (tracker.misses > Math.max(5, Math.ceil(fps * 0.45))) {
      throw new Error('Marker lost. Trim the clip or choose a more distinct marker.')
    }
  }
  if (points.length < 3)
    throw new Error('Too few samples. Use a longer clip or increase the sample rate.')
  return points
}
