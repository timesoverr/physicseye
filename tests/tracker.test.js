import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MarkerTracker, trackVideo } from '../src/tracker.js'

const orange = [244, 92, 16],
  dark = [33, 38, 49]
const ball = (x, y, r, rgb = orange) => ({ x, y, r, rgb })

// Independent rasterizer supplies a cropped frame on the same pixel-center
// convention as Canvas.drawImage. No trajectory is visible to the tracker.
function render(objects, background = dark) {
  return function read(left, top, rw, rh, w, h) {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = left + ((i + 0.5) * rw) / w
        const y = top + ((j + 0.5) * rh) / h
        let c = background
        for (const item of objects) {
          const dx = x - item.x,
            dy = y - item.y
          if (dx * dx + dy * dy < item.r ** 2) {
            c = item.stripe && Math.abs(dx) < 1 ? dark : item.rgb
          }
        }
        const k = 4 * (j * w + i)
        data[k] = c[0]
        data[k + 1] = c[1]
        data[k + 2] = c[2]
        data[k + 3] = 255
      }
    }
    return data
  }
}

test('recovers the subpixel center of a striped marker despite a click on a seam', () => {
  const tracker = new MarkerTracker(640, 360, { x: 101, y: 122, radius: 12 })
  const p = tracker.sample(0, render([{ ...ball(101.15, 121.85, 14), stripe: true }]))
  assert.ok(Math.hypot(p.x - 101.15, p.y - 121.85) < 0.3)
  assert.ok(p.confidence > 0.8 && p.confidence <= 1)
})

test('keeps the moving ball at speed reversals despite a nearby stationary distractor', () => {
  const tracker = new MarkerTracker(1920, 1080, { x: 130, y: 300, radius: 13 })
  const errors = []
  for (let i = 0; i < 90; i++) {
    const x = 130 + i * 9.5,
      y = 420 - Math.abs(((i + 5) % 20) - 10) * 24
    const p = tracker.sample(i / 30, render([ball(x, y, 12), ball(x + 32, y, 5), ball(210, 100, 12)]))
    assert.ok(p, 'lost the marker at frame ' + i)
    errors.push(Math.hypot(p.x - x, p.y - y))
  }
  assert.ok(Math.max(...errors) < 0.3)
})

test('oscillating white marker on dark background, under gradual exposure drift', () => {
  const tracker = new MarkerTracker(720, 405, { x: 250, y: 150, radius: 16 })
  for (let i = 0; i < 100; i++) {
    const x = 250 + 25 * Math.sin(i / 5),
      y = 150 + i / 70
    const level = 247 - i * 0.75
    const p = tracker.sample(i / 60, render([ball(x, y, 7, [level, level, level])]))
    assert.ok(p && Math.hypot(p.x - x, p.y - y) < 0.35)
  }
})

test('marks missing samples as gaps and resumes on the original time base', () => {
  const tracker = new MarkerTracker(320, 240, { x: 55, y: 80, radius: 10 })
  for (let i = 0; i < 10; i++) {
    const hidden = i >= 4 && i <= 6,
      x = 55 + i * 6
    const p = tracker.sample(i / 30, render(hidden ? [] : [ball(x, 80, 10)]))
    if (hidden) assert.equal(p, null)
    else {
      assert.equal(p.t, i / 30)
      assert.equal(p.x, x)
    }
  }
})

test('retains native coordinates for large markers in high-resolution video', () => {
  const tracker = new MarkerTracker(3840, 2160, { x: 1600, y: 990, radius: 98 })
  const p = tracker.sample(2, render([ball(1645, 981, 127)]))
  assert.ok(Math.hypot(p.x - 1645, p.y - 981) < 1.1)
})

test('rejects uniform regions, clipped markers, invalid clicks and reversed time', () => {
  const seed = { x: 60, y: 60, radius: 9 }
  assert.throws(() => new MarkerTracker(320, 180, { ...seed, x: NaN }), RangeError)
  assert.throws(() => new MarkerTracker(320, 180, seed).sample(1, render([])), /distinct marker/)
  const edge = new MarkerTracker(320, 180, { ...seed, x: 4 })
  assert.throws(() => edge.sample(1, render([ball(4, 60, 9)])), /distinct marker/)
  const tracker = new MarkerTracker(320, 180, seed)
  tracker.sample(0.3, render([ball(60, 60, 10)]))
  assert.throws(() => tracker.sample(0.2, render([])), /increase/)
})

test('rejects invalid media, sampling options and pre-aborted tracking before decoding', async () => {
  const video = { duration: 100, videoWidth: 640, videoHeight: 360 }
  const seed = { x: 80, y: 80, radius: 10 }
  for (const invalid of [{ start: -1 }, { end: 110 }, { fps: 0 }, { fps: 300 }]) {
    await assert.rejects(trackVideo(video, { ...seed, ...invalid }), RangeError)
  }
  await assert.rejects(trackVideo(video, { ...seed, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})

test('an off-center click follows a grayscale ball through an unsampled impact at 30 Hz', () => {
  const tr = new MarkerTracker(1200, 675, { x: 100, y: 158, radius: 20 })
  const g = 1765.8,
    impactSpeed = Math.sqrt(255 ** 2 + 2 * g * (541 - 160))
  const impact = (impactSpeed + 255) / g
  for (let i = 0; i < 49; i++) {
    const t = i / 30,
      x = 96 + 245 * t
    const y =
      t < impact
        ? 160 - 255 * t + (g * t * t) / 2
        : 541 - 0.74 * impactSpeed * (t - impact) + (g * (t - impact) ** 2) / 2
    const p = tr.sample(t, render([ball(x, y, 11, [43, 45, 47])], [222, 224, 226]))
    assert.ok(p && Math.hypot(p.x - x, p.y - y) < 0.28, 'inaccurate sample ' + i)
  }
})

// Model browser seeks deterministically without requiring a codec in Node.
// Actual decoding and timing must be tested in a browser separately.
class FakeClip extends EventTarget {
  videoWidth = 640
  videoHeight = 360
  duration = 1
  readyState = 2
  paused = false
  time = 0
  seeking = false
  pause() {
    this.paused = true
  }
  get currentTime() {
    return this.time
  }
  set currentTime(t) {
    this.time = t
    this.seeking = true
    queueMicrotask(() => {
      this.seeking = false
      this.dispatchEvent(new Event(this.fail ? 'error' : 'seeked'))
    })
  }
}

function mockCanvas(t) {
  const previous = globalThis.document
  t.after(() => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const context = {
    drawImage(video, left, top, rw, rh, dx, dy, w, h) {
      const center = 120 + 80 * video.currentTime
      const missing = Math.abs(video.currentTime - 0.5) < 0.001
      this.data = render(missing ? [] : [ball(center, 110, 8)])(left, top, rw, rh, w, h)
    },
    getImageData() {
      return this
    },
  }
  globalThis.document = { createElement: () => ({ width: 300, height: 150, getContext: () => context }) }
}

test('trackVideo reports misses, excludes end time, and returns only measured samples', async (t) => {
  mockCanvas(t)
  const video = new FakeClip(),
    progress = []
  const result = await trackVideo(video, {
    x: 140,
    y: 110,
    radius: 8,
    start: 0.25,
    end: 1,
    fps: 8,
    onProgress: (state) => progress.push(state),
  })
  assert.ok(video.paused)
  assert.equal(progress.length, 6)
  assert.equal(progress[2].point, null)
  assert.equal(progress.at(-1).progress, 1)
  assert.deepEqual(
    result.map((p) => p.t),
    [0.25, 0.375, 0.625, 0.75, 0.875],
  )
  for (const p of result) assert.equal(p.x, 120 + p.t * 80)
})

test('trackVideo rejects cancellation mid-seek and media decoding errors', async (t) => {
  mockCanvas(t)
  const options = { x: 120, y: 110, radius: 8, fps: 30 }
  const video = new FakeClip(),
    controller = new AbortController()
  const operation = trackVideo(video, { ...options, signal: controller.signal, start: 0.01 })
  controller.abort()
  await assert.rejects(operation, { name: 'AbortError' })
  video.fail = true
  await assert.rejects(trackVideo(video, options), /decode/)
})

test('separates a colored marker from a similarly shaded support without tracking a blank wall', () => {
  const tr = new MarkerTracker(400, 320, { x: 80, y: 70, radius: 9 })
  const support = Array.from({ length: 7 }, (_, i) => ball(92 + i * 8, 70, 7, [156, 108, 91]))
  const wall = [210, 201, 191]
  for (let i = 0; i < 10; i++) {
    const y = 70 + i * 11
    const marker = ball(80, y, 9, i < 3 ? [182, 89, 100] : [120, 55, 58])
    const point = tr.sample(i / 30, render([...support, marker], wall))
    assert.ok(point && Math.hypot(point.x - 80, point.y - y) <= 3, 'marker frame ' + i)
  }
  assert.equal(tr.sample(10 / 30, render([], wall)), null)
})
