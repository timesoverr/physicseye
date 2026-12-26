import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { demo, readCSV } from '../src/data.js'
import { fitMotion } from '../src/physics.js'
import { exportRun } from '../src/export.js'

function example(model, options = {}) {
  const run = demo(model)
  Object.assign(run.options, options)
  run.fit = fitMotion(run.points, run.options)
  return run
}

test('JSON captures the sample-level split, initial conditions, pixel errors and model parameters', () => {
  const run = example('bounce', { model: 'auto', cutoff: demo('bounce').points[147].t })
  const out = JSON.parse(exportRun('json', run))
  assert.equal(out.schema, 'physicseye.run.v1')
  assert.equal(out.fit.model, 'bounce')
  assert.equal(out.options.model, 'auto')
  assert.deepEqual(out.fit.initial, run.fit.initial)
  assert.deepEqual(out.fit.params, run.fit.params)
  assert.deepEqual(out.fit.ci, run.fit.ci)
  const boundary = out.points.findIndex((p) => p.t === out.options.cutoff)
  assert.equal(out.points[boundary].split, 'train')
  assert.equal(out.points[boundary + 1].split, 'test')
  const p = out.points.at(-1)
  assert.equal(p.residual_y, p.y - p.predicted_y)
  assert.equal(p.error_px, Math.hypot(p.residual_x, p.residual_y))
  for (const split of ['train', 'test']) {
    assert.equal(out.metrics[split].count, run.fit[split + 'Count'])
    assert.ok(Math.abs(out.metrics[split].rmse_px - run.fit[split + 'RMSE']) < 1e-10)
  }
})

test('CSV round trips observations in native image units without spreadsheet formulas', () => {
  const run = example('projectile', { ppm: null })
  run.points[0].confidence = '=SUM(1)'
  run.points[1].confidence = 0
  run.points[2].confidence = 0.87
  const csv = exportRun('csv', run)
  assert.ok(
    csv.startsWith('t,x,y,confidence,split,predicted_x,predicted_y,residual_x,residual_y,error_px\r\n'),
  )
  assert.ok(!csv.includes('SUM'))
  assert.equal(csv.split('\r\n')[2].split(',')[3], '0')
  assert.equal(csv.split('\r\n')[3].split(',')[3], '0.87')
  assert.deepEqual(
    readCSV(csv).points,
    run.points.map(({ t, x, y }) => ({ t, x, y })),
  )
  assert.match(exportRun('html', run), /px\/s²/)
})

test('HTML is standalone and escapes warnings, exports omit titles and unknown metadata', () => {
  const run = example('spring')
  run.source = 'video'
  run.title =
    run.name =
    run.options.url =
    run.points[0].raw =
    run.fit.initial.metadata =
      'sensitiveFilename'
  run.fit.warnings.push('<script>alert(1)</script>')
  for (const kind of ['html', 'json', 'python', 'csv']) {
    assert.doesNotMatch(exportRun(kind, run), /sensitiveFilename/)
  }
  const page = exportRun('html', run)
  assert.doesNotMatch(page, /<script|<img|<iframe|https?:\/\//i)
  assert.match(page, /&lt;script&gt;/)
  assert.match(page, /<svg role="img"/)
  assert.match(page, /Video tracking/)
  assert.match(page, /Holdout RMSE/)
  assert.ok(page.includes('Forecast to ' + run.duration + ' s'))
  assert.equal(page, exportRun('html', run))
})

test('Missing holdout has no score and never appears as a zero error', () => {
  const run = example('spring', { cutoff: demo('spring').duration })
  const out = JSON.parse(exportRun('json', run))
  assert.deepEqual(out.metrics.test, { count: 0, rmse_px: null, max_px: null })
  const page = exportRun('html', run)
  assert.match(page, /No holdout/)
  assert.doesNotMatch(page, /NaN|Infinity|undefined|Forecast to/)
})

test('Reject invalid numeric data and unsupported formats', () => {
  const run = example('spring')
  assert.throws(() => exportRun('png', run), /Unknown export/)
  run.points[0].x = NaN
  assert.throws(() => exportRun('csv', run), /finite/)
  run.points[0].x = 0
  run.fit.predict = () => ({ x: Infinity, y: 0 })
  assert.throws(() => exportRun('html', run), /Non-finite/)
})

test('Each embedded Python replay independently reproduces every position', (t) => {
  const py = process.platform === 'win32' ? 'python' : 'python3'
  const version = spawnSync(py, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 8))'], {
    timeout: 5000,
  })
  if (version.status !== 0) return t.skip('Python 3.8+ unavailable')
  for (const model of ['bounce', 'projectile', 'pendulum', 'spring']) {
    const run = example(model, model === 'projectile' ? { ppm: null } : {})
    const input = exportRun('python', run)
    const result = spawnSync(py, ['-I', '-'], { input, encoding: 'utf8', timeout: 10000 })
    assert.equal(result.status, 0, model + ' ' + result.stderr)
    assert.ok(
      result.stdout.includes('test  n=' + run.fit.testCount + '  RMSE=' + run.fit.testRMSE.toFixed(6)),
    )
  }
})
