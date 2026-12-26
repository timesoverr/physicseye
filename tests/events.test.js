import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, readCSV } from '../src/data.js'
import { landmarks } from '../src/events.js'
import { fitMotion } from '../src/physics.js'

function scene(m) {
  const d = demo(m)
  d.fit = fitMotion(d.points, d.options)
  return d
}
test('Impact markers land at contact, preserve initial state, and switch at the fit boundary', () => {
  const d = scene('bounce'),
    events = landmarks(d)
  assert.equal(events.filter((e) => !e.test).length, 2)
  assert.ok(events.length >= 5)
  for (const { t } of events) assert.ok(Math.abs(d.fit.predict(t).y - d.options.floorY) < 1e-6)
  const moon = landmarks(d, { g: 1.62 })
  assert.ok(moon[0].t > events[0].t)
  assert.equal(landmarks(d, { e: 0 }).length, 1)
})
test('Oscillator turning times and projectile apex agree with extrema of the fitted path', () => {
  for (const name of ['pendulum', 'spring', 'projectile']) {
    const d = scene(name),
      marks = landmarks(d)
    assert.ok(marks.length)
    const key = name === 'pendulum' ? 'x' : 'y'
    for (const { t } of marks) {
      const a = d.fit.predict(t - 1e-5)[key],
        b = d.fit.predict(t + 1e-5)[key]
      assert.ok(Math.abs(a - b) < 1e-6)
    }
  }
})
test('CSV times are strict, inputs are finite and the initial floor ignores withheld y', () => {
  const s = (tail) =>
    't,x,y\n' + Array.from({ length: 20 }, (_, i) => [i, i, i > 15 ? tail : i].join(',')).join('\n')
  const x = readCSV(s(16)),
    y = readCSV(s(500))
  assert.equal(x.options.floorY, y.options.floorY)
  assert.throws(() => readCSV(s('Infinity')))
  assert.throws(() => readCSV(s(500).replace('1,1,1', '0,1,1')))
  assert.throws(() => readCSV(s(500).replace('t,x,y', 'x,y,z')))
})
