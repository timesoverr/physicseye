// Usage: node scripts/compare.mjs positions-rebond.csv [PhysicsEye-projectile.json]
// Accept a local StapsUp CSV. This script sends no network requests and includes no footage.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fitMotion } from '../src/physics.js'
const [file, result] = process.argv.slice(2)
if (!file) throw Error('Pass the path to positions-rebond.csv (see docs/validation.md)')
const [header, ...rows] = readFileSync(file, 'utf8').trim().split(/\r?\n/)
assert.ok(header.startsWith('image,t_s,x_px,y_px,'))
const pts = rows.slice(0, 16).map((row) => {
  const [, t, x, y] = row.split(',').map(Number)
  return { t, x, y }
})
assert.equal(pts.length, 16)
const fit = fitMotion(pts, { model: 'projectile', ppm: 161.14298662488878, cutoff: 0.4 })
console.log('Manual points', {
  train: fit.trainCount,
  test: fit.testCount,
  g: fit.params.g,
  heldOutPx: fit.testRMSE,
})
if (result) {
  const auto = JSON.parse(readFileSync(result, 'utf8'))
  const distances = auto.points.map((p) => {
    const q = pts[Math.round(p.t * 25)]
    assert.ok(q && Math.abs(q.t - p.t) < 0.0001, 'Use only frames 0 to 15 at 25 Hz')
    return (q.x - p.x) ** 2 + (q.y - p.y) ** 2
  })
  assert.ok(distances.length)
  console.log('Video track', {
    samples: distances.length,
    g: auto.fit.params.g,
    heldOutPx: auto.metrics.test.rmse_px,
    manualDifferencePx: Math.sqrt(distances.reduce((a, b) => a + b, 0) / distances.length),
  })
}
