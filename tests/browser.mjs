import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const dir = path.resolve('.artifacts')
mkdirSync(dir, { recursive: true })
const errors = [],
  network = []
const target = process.argv[2] || pathToFileURL(path.resolve('dist/PhysicsEye.html')).href
const page = await browser.newPage({
  viewport: { width: 1440, height: 1120 },
  locale: 'en-US',
  acceptDownloads: true,
})
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text().slice(0, 150))
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url()) && r.url() !== target) network.push(r.url())
})
page.setDefaultTimeout(15000)
const $ = (s) => page.locator(s)
const button = (s) => $('#' + s).click()
async function setValue(id, v) {
  await $('#' + id).fill(String(v))
  await $('#' + id).press('Tab')
}
async function range(id, v) {
  await $('#' + id).evaluate((el, x) => {
    el.value = x
    el.dispatchEvent(new Event('input'))
  }, v)
}
async function out(kind) {
  await button('export')
  const pending = page.waitForEvent('download')
  await button('out-' + kind)
  const file = await pending
  const f = path.join(dir, file.suggestedFilename())
  await file.saveAs(f)
  return readFileSync(f, 'utf8')
}
async function marker(x, y) {
  const b = await $('#canvas').boundingBox()
  await page.mouse.click(b.x + (b.width * x) / 960, b.y + (b.height * y) / 540)
}
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
try {
  await page.goto(target)
  await $('#events .moments button.future').first().waitFor()
  assert.equal(await overflow(), false)
  assert.equal(
    await page.evaluate(
      () =>
        new Set([...document.querySelectorAll('[id]')].map((el) => el.id)).size ===
        document.querySelectorAll('[id]').length,
    ),
    true,
  )
  assert.match(await $('#fitted').innerText(), /9\.81/)
  assert.match(await $('#validation').innerText(), /0\.41 px/)
  const original = await out('json')
  await page.mouse.move(10, 8)
  await page.screenshot({ path: path.join(dir, 'lab.png'), fullPage: true })
  await button('play')
  await page.waitForFunction(() => +document.querySelector('#scrub').value > 1.39)
  await button('play')
  await button('next')
  await button('prev')
  await $('#events .future').first().click()
  assert.ok(+(await $('#scrub').inputValue()) > 2.45)
  await range('scrub', 1.31)
  await button('sandbox')
  await button('mars')
  assert.match(await $('#num-g').innerText(), /3.71/)
  assert.equal(await out('json'), original)
  await page.screenshot({ path: path.join(dir, 'sandbox.png'), fullPage: true })
  await button('normal')
  await range('cutoff', 0.4)
  assert.equal(await $('#export').isDisabled(), true)
  await $('[data-plot="residual"]').click()
  assert.equal(await $('#value').innerText(), '—')
  await range('cutoff', 2.45)
  await $('[data-plot="velocity"]').click()
  assert.match(await $('#value').innerText(), /m\/s/)
  for (const m of ['spring', 'projectile', 'pendulum', 'bounce']) {
    await button('scene')
    await button('load-' + m)
    const run = JSON.parse(await out('json'))
    assert.equal(run.fit.model, m)
    assert.ok(run.metrics.test.count > 0)
    assert.match(await out('python'), /import math|from math/)
    assert.match(await out('html'), /Holdout/i)
  }
  const csv = await out('csv')
  await $('#file').setInputFiles({ name: 'trace.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await $('#ppm').waitFor()
  await setValue('floor', 541)
  await setValue('ppm', 180)
  assert.match(await $('#fitted').innerText(), /9\.81/)
  console.log('Playback, imports, split, scenario isolation, four demos and exports passed')
  if (existsSync('dist/marker.webm')) {
    await $('#file').setInputFiles('dist/marker.webm')
    await $('#track').waitFor()
    await page.waitForFunction(() => document.querySelector('#video').readyState >= 2)
    await setValue('radius', 17)
    await marker(105, 142)
    await button('ruler')
    await marker(60, 439)
    await marker(60, 299)
    assert.ok(Math.abs(+(await $('#ppm').inputValue()) - 140) < 2)
    await button('contact')
    await marker(230, 439)
    assert.ok(Math.abs(+(await $('#floor').inputValue()) - 439) < 2)
    await setValue('floor', 439)
    await setValue('ppm', 140)
    await button('track')
    await $('#events .future').first().waitFor({ timeout: 60000 })
    const run = JSON.parse(await out('json'))
    assert.equal(run.source, 'video')
    assert.equal(run.fit.model, 'bounce')
    assert.equal(run.points.length, 108)
    assert.equal(run.metrics.test.count, 43)
    assert.ok(Math.abs(run.fit.params.g - 9.81) < 0.1)
    assert.ok(Math.abs(run.fit.params.e - 0.74) < 0.02)
    assert.ok(run.metrics.test.rmse_px < 2)
    console.log('Video sample', run.points.length, run.fit.params, run.metrics.test)
    await button('scene')
    if (await $('#bench').count()) {
      await button('bench')
      await $('#events')
        .getByText(/Synthetic reference/)
        .waitFor({ timeout: 60000 })
      const bench = JSON.parse(await out('json'))
      assert.equal(bench.source, 'benchmark')
      assert.equal(bench.metrics.train.count, 65)
      const report = await out('html')
      assert.match(report, /Synthetic video benchmark/i)
      const doc = await browser.newPage()
      await doc.setContent(report)
      await doc.pdf({ path: path.join(dir, 'sample.pdf'), preferCSSPageSize: true })
      await doc.close()
    } else await button('close')
    await button('scene')
    await button('load-bounce')
  }
  await button('language')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.match(await $('#sceneTitle').innerText(), /弹跳/)
  assert.equal(await overflow(), false)
  await page.screenshot({ path: path.join(dir, 'mobile.png'), fullPage: true })
  await button('help')
  await page.keyboard.press('Escape')
  assert.equal(await $('#dialog').isVisible(), false)
  await button('sandbox')
  await button('moon')
  assert.equal(await overflow(), false)
  await page.setViewportSize({ width: 350, height: 704 })
  assert.equal(await overflow(), false)
  assert.deepEqual(errors, [])
  assert.deepEqual(network, [])
  console.log('Mobile layout, Chinese UI and network isolation passed')
} finally {
  await browser.close()
}
