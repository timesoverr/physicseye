import test from 'node:test'
import assert from 'node:assert/strict'
import { fitMotion } from '../src/physics.js'

const close = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) <= tol, a + ' != ' + b)
function makeBall({ e = 0.74, fps = 60, g = 9.81, noise = 0.5, h = 381, v = 255 } = {}) {
  // Independent forward simulator: advance to each event and reset velocity.
  const G = g * 180
  let start = 0
  return Array.from({ length: Math.floor(4.2 * fps) + 1 }, (_, i) => {
    const t = i / fps
    for (;;) {
      const flight = (v + Math.sqrt(v * v + 2 * G * h)) / G
      if (flight < 1e-9 || t < start + flight) break
      h = 0
      start += flight
      v = e * (G * flight - v)
    }
    const d = t - start
    const y = 541 - Math.max(0, h + d * (v - (G * d) / 2))
    return { t, x: 96 + 245 * t + noise * Math.sin(i * 78.1), y: y + noise * Math.cos(i * 17.13) }
  })
}

const demo = { model: 'bounce', ppm: 180, floorY: 541, cutoff: 2.45 }
test('demo: recover calibrated launch and held-out bounces', () => {
  const fit = fitMotion(makeBall(), demo)
  close(fit.params.g, 9.81, 0.01)
  close(fit.params.e, 0.74, 0.001)
  close(fit.params.vx, 245 / 180, 0.002)
  close(fit.params.vy, 255 / 180, 0.005)
  close(fit.initial.y0, 160, 0.2)
  close(fit.initial.x0, 96, 0.2)
  assert.equal(fit.units, 'm')
  assert.equal(fit.trainCount, 148)
  assert.equal(fit.testCount, 105)
  assert.ok(fit.testRMSE < 1)
  assert.ok(fit.ci.g[0] < fit.params.g && fit.params.g < fit.ci.g[1])
  assert.ok(fit.ci.e[0] < fit.params.e && fit.params.e < fit.ci.e[1])
})

test('auto recovers model despite irregular frame gaps and outliers', () => {
  const points = makeBall({ fps: 30, e: 0.6, v: -130, noise: 0.7 }).filter((_, i) => i % 7 !== 1)
  points[4].y += 24
  points[25].x -= 40
  const fit = fitMotion(points, { ...demo, model: 'auto' })
  assert.equal(fit.model, 'bounce')
  close(fit.params.g, 9.81, 0.12)
  close(fit.params.e, 0.6, 0.005)
  assert.ok(fit.trainRMSE > 3)
  assert.ok(fit.testRMSE < 2)
})

test('future observations never select or change the fitted model', () => {
  const points = makeBall()
  const altered = points.map((p) => (p.t <= demo.cutoff ? p : { ...p, y: p.y + 2000, x: 0 }))
  const opts = { ...demo, model: 'auto' }
  const a = fitMotion(points, opts),
    b = fitMotion(altered, opts)
  assert.equal(a.model, 'bounce')
  assert.equal(a.model, b.model)
  assert.deepEqual(a.initial, b.initial)
  assert.deepEqual(a.params, b.params)
  assert.deepEqual(a.ci, b.ci)
  assert.equal(a.trainRMSE, b.trainRMSE)
  assert.ok(b.testRMSE > 1500)
})

test('bounce extrapolates past the last collision and responds to overrides', () => {
  const fit = fitMotion(makeBall({ noise: 0 }), demo)
  close(fit.predict(100).y, 541)
  close(fit.predict(2, { e: 0 }).y, 541)
  close(fit.predict(0.5, { g: 2 }).y, 160 - 255 * 0.5 + 180 / 4)
  const elastic = makeBall({ noise: 0, e: 1 })
  for (const p of elastic) close(fit.predict(p.t, { e: 1 }).y, p.y, 1e-5)
  assert.throws(() => fit.predict(2, { e: 1.01 }))
  assert.throws(() => fit.predict(1, { g: -1 }))
})

test('free flight at an arbitrary absolute time origin', () => {
  const points = makeBall({ noise: 0 })
    .slice(0, 45)
    .map((p) => ({ ...p, t: p.t + 5.55 }))
  const fit = fitMotion(points, { cutoff: 6.1, floorY: 541 })
  assert.equal(fit.model, 'projectile')
  assert.equal(fit.units, 'px')
  close(fit.params.g, 9.81 * 180)
  close(fit.params.vy, 255)
  close(fit.testRMSE, 0)
  close(fit.predict(6.05, { g: 2 }).y, 160 - 255 * 0.5 + 0.25)
  assert.equal(fit.initial.t0, 5.55)
})

test('training entirely before impact does not identify restitution', () => {
  const points = makeBall()
  assert.throws(() => fitMotion(points, { ...demo, cutoff: 0.7 }), /rebound/)
  assert.throws(() => fitMotion(points, { ...demo, floorY: 300 }), /below/)
  assert.throws(() => fitMotion(points, { ...demo, floorY: undefined }), /line/)
})

for (const model of ['pendulum', 'spring']) {
  test(model + ': estimate damped period under auto and replay on held-out frames', () => {
    const points = Array.from({ length: 150 }, (_, i) => {
      const t = i / 30,
        a = (2 * Math.PI * t) / 1.25
      const q = Math.exp(-0.3 * t) * (80 * Math.cos(a) + 60 * Math.sin(a))
      const d = q + Math.sin(13 * i) * 0.5
      return model === 'pendulum' ? { t, x: 360 + d, y: 250 - 0.002 * q * q } : { t, x: 70, y: 200 + d }
    })
    const fit = fitMotion(points, { ppm: 200, cutoff: 2.7 })
    assert.equal(fit.model, model)
    close(fit.params.period, 1.25, 0.003)
    close(fit.params.damping, 0.3, 0.005)
    close(fit.params.amplitude, 0.5, 0.003)
    const predicted = fit.predict(1, { period: 1, damping: 0 })
    close(model === 'pendulum' ? predicted.x : predicted.y, (model === 'pendulum' ? 360 : 200) + 80, 0.3)
    assert.ok(fit.testRMSE < 1)
    assert.ok(fit.ci.period.length === 2)
    assert.throws(() => fit.predict(1, { damping: -1 }))
  })
}

test('no holdout yields explicit null, warnings and no implied accuracy', () => {
  const fit = fitMotion(makeBall().slice(0, 30), { model: 'projectile' })
  assert.equal(fit.testRMSE, null)
  assert.equal(fit.testCount, 0)
  assert.ok(fit.warnings.length >= 2)
})

test('rejects bad scale, timestamps, invalid coordinates, insufficient samples and invalid model', () => {
  const points = makeBall()
  for (const opts of [{ ppm: -1 }, { ppm: NaN }, { model: 'constructor' }, { cutoff: 0 }])
    assert.throws(() => fitMotion(points, opts))
  assert.throws(() => fitMotion([...points, { ...points.at(-1) }]))
  assert.throws(() => fitMotion([{ t: 0, x: 0, y: Infinity }]))
  assert.throws(() => fitMotion([]))
})

test('grid of 315 synthetic bounces at multiple frame rates, speeds and noise levels', () => {
  for (const fps of [24, 30, 60]) {
    for (const v of [-300, -150, 0, 150, 300]) {
      for (const e of [0.25, 0.45, 0.6, 0.72, 0.85, 0.97, 1]) {
        for (const noise of [0, 1, 2]) {
          const { params } = fitMotion(makeBall({ fps, v, e, noise }), demo)
          close(params.g, 9.81, 0.25)
          close(params.e, e, 0.03)
        }
      }
    }
  }
})

test('calibration changes parameter units but not the fitted pixel trajectory', () => {
  const points = makeBall()
  const a = fitMotion(points, demo)
  const b = fitMotion(points, { ...demo, ppm: 90 })
  const c = fitMotion(points, { ...demo, ppm: null })
  close(a.params.g * 2, b.params.g)
  close(a.params.g * 180, c.params.g)
  close(a.params.vy * 180, c.params.vy)
  close(a.predict(1.25).y, b.predict(1.25).y)
  close(a.predict(3).x, c.predict(3).x)
  close(a.params.e, b.params.e)
  close(a.testRMSE, c.testRMSE)
})

test('floating-point noise in a stationary track cannot establish gravity', () => {
  const points = Array.from({ length: 50 }, (_, i) => ({ t: i / 24, x: 200, y: 300 }))
  assert.throws(() => fitMotion(points, { model: 'auto', floorY: 300 }), /No supported motion/)
  assert.throws(() => fitMotion(points, { model: 'projectile' }), /No downward acceleration/)
})
