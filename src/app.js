import { landmarks } from './events.js'
import { fitMotion } from './physics.js'
const sampleClip = typeof __LAB_CLIP__ === 'string' ? __LAB_CLIP__ : ''
import { trackVideo } from './tracker.js'
import { exportRun } from './export.js'
import { demo, models, clamp, readCSV } from './data.js'
import { labels, icon } from './labels.js'
import { nativePoint, graph, viewport } from './view.js'

const $ = (id) => document.getElementById(id)
const video = $('video'),
  canvas = $('canvas'),
  ctx = canvas.getContext('2d'),
  modal = $('dialog')
let d,
  s,
  url,
  alarm,
  request = 0,
  lastTime,
  controller,
  drag
let zh = navigator.language.toLowerCase().startsWith('zh')
try {
  if (localStorage.getItem('physicseye.lang')) zh = localStorage.getItem('physicseye.lang') === 'zh'
} catch {}
const tr = (k) => labels[k]?.[+zh] || k
const html = (id, body) => {
  $(id).innerHTML = body
}
const val = (id, str) => {
  $(id).textContent = str
}
const fmt = (n, p = 2) =>
  Number.isFinite(n) ? (Math.abs(n) > 9999 ? n.toExponential(2) : n.toFixed(p)) : '—'
const range = (el) =>
  el.style.setProperty('--percent', (100 * (el.value - el.min)) / (el.max - el.min || 1) + '%')
const btn = (id, label, primary = false) =>
  '<button type="button" id="' +
  id +
  '" class="' +
  (primary ? 'primary' : '') +
  '">' +
  tr(label) +
  '</button>'
const field = (id, key, n, min = 0, step = 'any', placeholder = '') =>
  '<label class="field">' +
  tr(key) +
  '<input type="number" id="' +
  id +
  '" value="' +
  (n ?? '') +
  '" min="' +
  min +
  '" step="' +
  step +
  '" placeholder="' +
  placeholder +
  '"></label>'
function notify(message) {
  clearTimeout(alarm)
  val('notice', message)
  $('notice').hidden = false
  alarm = setTimeout(() => ($('notice').hidden = true), 5500)
}
function stat(key, n, unit, places = 2) {
  return (
    '<div class="stat"><span>' +
    tr(key) +
    '</span><strong>' +
    fmt(n, places) +
    ' <small>' +
    unit +
    '</small></strong></div>'
  )
}
function panel() {
  const f = d.fit,
    m = f?.model
  events()
  $('export').disabled = !f || s.busy
  $('sandbox').disabled = !f || s.busy
  $('sandbox').classList.toggle('active', s.sim)
  $('normal').classList.toggle('active', !s.sim)
  $('setup').disabled = s.busy
  $('setup').querySelector('span').textContent = tr(s.setup ? 'done' : 'setup')
  val('paneTitle', tr(s.sim ? 'sandbox' : s.setup ? 'control' : 'pane'))
  $('cutoff').disabled = !d.points.length || s.busy
  const count = d.points.filter((p) => p.t <= d.options.cutoff).length
  const missed = d.missed ? ' · ' + tr('missing') + ' ' + d.missed : ''
  val('train', count + ' ' + tr('train'))
  val('test', d.points.length - count + ' ' + tr('test'))
  val('splitTime', fmt(s.start) + ' –')
  $('splitNumber').disabled = $('cutoff').disabled
  $('splitNumber').value = +d.options.cutoff.toFixed(5)
  val('pred', tr(s.sim ? 'scenario' : 'forecast'))
  $('pred').hidden = !f || s.plot === 'residual'
  if (!f) {
    html('validation', '')
    html(
      'fitted',
      s.busy
        ? '<h3>' + tr('trackingNow') + '</h3>'
        : d.points.length
          ? '<h3>' + tr('failed') + '</h3><p class="warn" id="fitErr"></p><p>' + tr('required') + '</p>'
          : '<p>' + tr('videoHelp') + '</p>',
    )
    if ($('fitErr')) val('fitErr', s.error)
    return
  }
  const p = f.params,
    u = f.units,
    osc = 'period' in p
  const formula = osc ? 'q(t) = A e<sup>−λt</sup> cos(ωt + φ)' : 'h(t) = h₀ + vᵧt − ½gt²'
  const values = osc
    ? stat('period', p.period, 's') +
      stat('damping', p.damping, 's⁻¹', 3) +
      stat('amplitude', p.amplitude, u) +
      stat('frequency', 1 / p.period, 'Hz')
    : stat('g', p.g, u + '/s²') +
      (m === 'bounce' ? stat('e', p.e, '', 3) : '') +
      stat('vx', p.vx, u + '/s') +
      stat('vy', p.vy, u + '/s')
  html(
    'fitted',
    '<div class="row"><h3>' +
      tr(m) +
      '</h3><span class="spacer"></span><span class="chip">' +
      (d.options.ppm ? fmt(d.options.ppm, 1) + ' px/m' : zh ? '像素单位' : 'Pixel units') +
      '</span></div><div class="formula">' +
      formula +
      '</div><div class="stats">' +
      values +
      '</div>' +
      '<details><summary>' +
      tr('detail') +
      '</summary>' +
      Object.entries(f.ci)
        .map(
          ([k, [a, b]]) =>
            '<div class="row"><span>' +
            tr(k) +
            '</span><span class="spacer"></span><span class="mono">' +
            fmt(a, 4) +
            ' – ' +
            fmt(b, 4) +
            '</span></div>',
        )
        .join('') +
      '<p>' +
      tr('limits') +
      '</p></details>',
  )
  const err = d.points.slice(f.trainCount).map((pt) => {
    const a = f.predict(pt.t)
    return Math.hypot(a.x - pt.x, a.y - pt.y)
  })
  const peak = Math.max(0, ...err)
  const path = err
    .map(
      (e, i) =>
        (i ? 'L' : 'M') +
        fmt((i * 130) / (err.length - 1 || 1), 1) +
        ' ' +
        fmt(42 - (38 * e) / (peak || 1), 1),
    )
    .join('')
  html(
    'validation',
    '<h3>' +
      tr('score') +
      '</h3><div class="row"><div><div class="errornum">' +
      fmt(f.testRMSE) +
      ' <small>px</small></div><span class="small">' +
      tr('rmse') +
      '</span></div><div class="spacer"></div><svg class="tinyplot" viewBox="0 0 130 46" preserveAspectRatio="none"><path d="' +
      path +
      ' L130 46 H0Z" fill="#ffb56412"/><path d="' +
      path +
      '" fill="none" stroke="#ffb564" stroke-width="1.4" stroke-linejoin="round"/></svg></div>' +
      '<div class="small row">' +
      tr('training') +
      '<output>' +
      fmt(f.trainRMSE) +
      ' px</output></div><div class="small row">' +
      tr('peak') +
      '<output>' +
      fmt(peak) +
      ' px</output></div><p>' +
      tr('valid').replace('{n}', count).replace('{m}', f.testCount) +
      missed +
      '</p>' +
      f.warnings.map((w) => '<p class="warn">' + w + '</p>').join(''),
  )
}
function redraw() {
  if (!d) return
  viewport(ctx, s, d, video, tr)
  val('value', graph($('graph'), d, s) || '—')
  $('scrub').value = s.time
  range($('scrub'))
  val('clock', fmt(s.time) + 's')
  val('end', fmt(d.duration) + 's')
  const index = Math.round((s.time - s.start) * d.fps)
  val(
    'hud',
    (s.busy
      ? tr('trackingNow') + ' ' + Math.round(s.progress * 100) + '%'
      : (zh ? '帧 ' : 'FRAME ') + String(index).padStart(3, '0')) +
      '  ·  ' +
      fmt(d.fps, d.fps % 1 ? 1 : 0) +
      (d.source === 'demo' ? ' FPS' : ' Hz'),
  )
  val('hint', s.sim ? tr('drag') : s.pick ? tr(s.pick + 'Tip') : '')
  $('hint').hidden = !s.pick && !s.sim
  canvas.style.cursor = s.sim ? 'grab' : s.pick ? 'crosshair' : 'default'
}
function setTime(t, seek = true) {
  s.time = clamp(t, s.start, d.duration)
  if (seek && d.source === 'video' && !s.busy && !s.sim)
    video.currentTime = Math.min(s.time, video.duration)
  redraw()
}
video.addEventListener('seeked', () => {
  if (d?.source === 'video' && !s.busy) redraw()
})
function pause() {
  if (!s) return
  s.playing = false
  cancelAnimationFrame(request)
  video.pause()
  html('play', icon('play'))
}
function tick(stamp) {
  if (!s.playing) return
  const t =
    d.source === 'video' && !s.sim
      ? video.currentTime
      : s.time + Math.min(100, stamp - lastTime) * 0.001 * Number($('speed').value)
  lastTime = stamp
  setTime(t, false)
  if (t >= d.duration || (video.ended && d.source === 'video' && !s.sim)) pause()
  else request = requestAnimationFrame(tick)
}
async function play() {
  if (s.playing) return pause()
  if (s.busy) return
  if (s.time >= d.duration - 0.0001) setTime(s.start)
  s.pick = null
  if (s.ruler.length === 1) s.ruler = []
  if (d.source === 'video' && !s.sim) {
    video.playbackRate = Number($('speed').value)
    try {
      await video.play()
    } catch {
      return notify(tr('badFile'))
    }
  }
  s.playing = true
  lastTime = performance.now()
  html('play', icon('pause'))
  request = requestAnimationFrame(tick)
}
function refit() {
  d.fit = null
  s.over = {}
  if (d.source === 'csv' && !s.manualFloor) {
    d.options.floorY = Math.max(...d.points.filter((p) => p.t <= d.options.cutoff).map((p) => p.y))
    if ($('floor')) $('floor').value = +d.options.floorY.toFixed(3)
  }
  if (d.points.length) {
    try {
      d.fit = fitMotion(d.points, d.options)
    } catch (e) {
      s.error = e.message
    }
  }
  if (!d.fit) s.sim = false
  panel()
  redraw()
}
function bounds() {
  const a = $('scrub'),
    b = $('cutoff')
  s.start = d.points[0]?.t ?? 0
  a.min = s.start
  a.max = d.duration
  b.min = d.points.length ? d.points[Math.min(4, d.points.length - 2)].t : s.start
  b.max = d.points.at(-2)?.t ?? d.duration
  b.step = 'any'
  d.options.cutoff = clamp(d.options.cutoff, +b.min, +b.max)
  b.value = d.options.cutoff
  range(b)
  $('cutMark').style.left = (100 * (b.value - s.start)) / (d.duration - s.start) + '%'
}
function enter(run) {
  pause()
  if (run.source !== 'video' && url) {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    url = null
  }
  d = run
  s = {
    sim: false,
    overlay: true,
    plot: 'position',
    selection: null,
    pick: d.source === 'video' ? 'pick' : null,
    ruler: [],
    angle: -0.48,
    tilt: 0.4,
    setup: d.source !== 'demo',
    over: {},
    time:
      d.source === 'demo'
        ? { bounce: 1.31, projectile: 0.55, spring: 1, pendulum: 1.19 }[d.title]
        : (d.points[0]?.t ?? 0),
  }
  s.base = { ...d.options }
  $('speed').value = '1'
  bounds()
  refit()
  localize()
}
function localize() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  val('language', zh ? 'EN' : '中文')
  for (const el of document.querySelectorAll('[data-i]')) el.textContent = tr(el.dataset.i)
  for (const el of document.querySelectorAll('[data-icon]')) {
    if (el.id === 'play' && s.playing) continue
    el.querySelector(':scope > svg')?.remove()
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon))
    if (el.id) {
      el.title = tr(el.id)
      el.setAttribute('aria-label', tr(el.id))
    }
  }
  val('source', d.benchmark ? tr('benchmark') : d.source === 'demo' ? tr('demo') : zh ? '本地' : 'Local')
  val('sceneTitle', tr(d.source === 'demo' ? d.title : d.source))
  for (const b of document.querySelectorAll('[data-plot]'))
    b.classList.toggle('active', b.dataset.plot === s.plot)
  controls()
  panel()
  redraw()
}

function controls() {
  const opts = d.options
  if (s.sim) {
    const params = d.fit.params
    let str =
      '<div class="row"><h3>' +
      tr('adjust') +
      '</h3><span class="spacer"></span>' +
      btn('reset', 'reset') +
      '</div>'
    for (const k of ['g', 'e', 'period', 'damping']) {
      if (!(k in params)) continue
      const v = s.over[k] ?? params[k],
        unit = { g: d.fit.units + '/s²', e: '', period: 's', damping: 's⁻¹' }[k]
      const [min, max] = {
        g: [Math.min(0.25, params.g * 0.1), Math.max(params.g * 2.5, 25)],
        e: [0, 1],
        period: [params.period * 0.4, params.period * 2.8],
        damping: [0, Math.max(2, params.damping * 2)],
      }[k]
      str +=
        '<div class="adjust"><div class="row"><label for="adj-' +
        k +
        '">' +
        tr(k) +
        '</label><span class="spacer"></span><output id="num-' +
        k +
        '">' +
        fmt(v) +
        ' ' +
        unit +
        '</output></div><input type="range" id="adj-' +
        k +
        '" data-unit="' +
        unit +
        '" data-adjust="' +
        k +
        '" min="' +
        min +
        '" max="' +
        max +
        '" step="any" value="' +
        v +
        '"></div>'
    }
    if (params.g && opts.ppm)
      str +=
        '<div class="actions">' + ['moon', 'mars', 'earth'].map((k) => btn(k, k)).join('') + '</div>'
    html('controls', str + '<p>' + tr('sandboxHelp') + '</p>')
    for (const el of document.querySelectorAll('[data-adjust]')) {
      range(el)
      el.oninput = () => {
        const k = el.dataset.adjust
        s.over[k] = +el.value
        range(el)
        val('num-' + k, fmt(+el.value) + ' ' + el.dataset.unit)
        events()
        redraw()
      }
    }
    events()
    $('reset').onclick = () => {
      s.over = {}
      s.angle = -0.48
      s.tilt = 0.4
      controls()
      redraw()
    }
    if ($('moon'))
      for (const [k, g] of Object.entries({ moon: 1.62, mars: 3.71, earth: 9.81 }))
        $(k).onclick = () => {
          s.over.g = g
          controls()
          redraw()
        }
    return
  }
  if (!s.setup) {
    html('controls', '')
    return
  }
  if (s.busy) {
    html(
      'controls',
      '<h3>' +
        tr('trackingNow') +
        '</h3><progress id="progress" value="0" max="1"></progress> ' +
        btn('cancel', 'stop'),
    )
    $('cancel').onclick = () => controller?.abort()
    return
  }
  let str =
    '<label class="field">' +
    tr('model') +
    '<select id="model">' +
    ['auto', ...models]
      .map(
        (m) =>
          '<option value="' +
          m +
          '" ' +
          (m === opts.model ? 'selected' : '') +
          '>' +
          tr(m) +
          '</option>',
      )
      .join('') +
    '</select></label>'
  str +=
    field('ppm', tr('units') + ' (px/m)', opts.ppm, 0.000001, 'any', tr('unitHint')) +
    field('ref', 'length', s.ref ?? 1, 0.000001) +
    field('floor', 'floor', +opts.floorY.toFixed(3))
  str +=
    '<div class="actions">' +
    btn('ruler', 'setRuler') +
    btn('contact', 'setFloor') +
    btn('reset', 'reset') +
    '</div>'
  if (d.source === 'csv' && !s.manualFloor) str += '<p>' + tr('csvFloor') + '</p>'
  if (d.source === 'video') {
    str +=
      '<p>' +
      tr('videoHelp') +
      '</p>' +
      field('from', 'start', d.from) +
      field('until', 'end', d.until) +
      field('fps', 'fps', d.fps, 1) +
      field('radius', 'radius', d.radius, 2)
    str += '<div class="actions">' + btn('select', 'pick') + btn('track', 'track', true) + '</div>'
  }
  html('controls', str)
  $('model').onchange = (e) => {
    opts.model = e.target.value
    refit()
  }
  $('ppm').onchange = (e) => {
    const v = e.target.value
    if (v !== '' && !(+v > 0)) {
      e.target.value = opts.ppm ?? ''
      return notify(tr('invalid'))
    }
    opts.ppm = v === '' ? null : +v
    s.ruler = []
    refit()
  }
  $('floor').onchange = (e) => {
    const v = e.target.valueAsNumber
    if (!(v >= 0 && v <= d.height)) {
      e.target.value = opts.floorY
      return notify(tr('invalid'))
    }
    s.manualFloor = true
    opts.floorY = v
    refit()
    controls()
  }
  $('ref').onchange = (e) => {
    if (!(e.target.valueAsNumber > 0)) {
      e.target.value = s.ref ?? 1
      return notify(tr('invalid'))
    }
    s.ref = e.target.valueAsNumber
    if (s.ruler.length === 2) scaleRuler()
  }
  $('reset').onclick = () => {
    Object.assign(opts, s.base)
    s.manualFloor = false
    s.ruler = []
    s.pick = null
    s.ref = 1
    bounds()
    refit()
    controls()
  }
  $('ruler').onclick = () => {
    pause()
    s.ruler = []
    s.pick = 'ruler'
    redraw()
  }
  $('contact').onclick = () => {
    pause()
    s.pick = 'floor'
    redraw()
  }
  if (d.source === 'video') {
    for (const k of ['from', 'until', 'fps', 'radius']) {
      $(k).onchange = (e) => {
        const v = e.target.valueAsNumber
        if (
          !Number.isFinite(v) ||
          {
            from: v < 0 || v >= d.until,
            until: v <= d.from || v > video.duration + 0.00001,
            fps: v < 1 || v > 240,
            radius: v < 2 || v > Math.min(d.width, d.height) / 2,
          }[k]
        ) {
          e.target.value = d[k]
          return notify(tr('invalid'))
        }
        d[k] = v
        if (k === 'from') {
          d.marker = null
          pickMarker()
        } else if (k !== 'radius' && d.points.length) clearTrack()
        redraw()
      }
    }
    $('select').onclick = pickMarker
    $('track').onclick = track
  }
}
function clearTrack() {
  pause()
  d.duration = video.duration
  d.points = []
  d.missed = 0
  bounds()
  refit()
}
function pickMarker() {
  pause()
  if (d.points.length) clearTrack()
  s.selection = null
  d.marker = null
  s.pick = 'pick'
  setTime(d.from)
}
function scaleRuler() {
  const [a, b] = s.ruler,
    px = Math.hypot(a.x - b.x, a.y - b.y)
  if (px < 1) {
    s.ruler = []
    s.pick = 'ruler'
    notify(tr('invalid'))
    return
  }
  d.options.ppm = px / (s.ref ?? 1)
  $('ppm').value = +d.options.ppm.toFixed(5)
  s.pick = null
  refit()
}
async function track() {
  if (!d.marker) {
    pickMarker()
    return notify(tr('noPoints'))
  }
  pause()
  s.pick = null
  s.busy = true
  s.progress = 0
  s.selection = null
  controller = new AbortController()
  const lock = [
    'import',
    'scene',
    'language',
    'prev',
    'next',
    'play',
    'scrub',
    'setup',
    'sandbox',
    'export',
    'normal',
    'help',
  ]
  for (const key of lock) $(key).disabled = true
  d.points = []
  d.fit = null
  s.start = d.from
  d.duration = d.until
  controls()
  panel()
  bounds()
  s.start = d.from
  let prev = 0
  try {
    const pts = await trackVideo(video, {
      ...d.marker,
      radius: d.radius,
      start: d.from,
      end: d.until,
      fps: d.fps,
      signal: controller.signal,
      onProgress({ progress, t, point }) {
        s.progress = progress
        s.time = t
        if (point) d.points.push(point)
        if (performance.now() - prev < 33) return
        prev = performance.now()
        $('progress').value = progress
        redraw()
      },
    })
    d.points = pts
    d.duration = pts.at(-1).t
    d.missed = Math.ceil((d.until - d.from) * d.fps - 1e-8) - pts.length
    d.options.cutoff = d.benchmark ? 2.15 : pts[0].t + (d.duration - pts[0].t) * 0.6
    s.base.cutoff = d.options.cutoff
    s.time = pts[0].t
    notify(tr('finished') + ' · ' + pts.length + ' ' + tr('samples'))
  } catch (e) {
    if (e.name !== 'AbortError') notify(e.message)
    d.points = []
    d.duration = video.duration
    s.time = d.from
    s.selection = d.marker
    s.pick = 'pick'
  } finally {
    for (const key of lock) $(key).disabled = false
    s.busy = false
    controller = null
    bounds()
    refit()
    s.setup = !d.fit
    controls()
    panel()
    setTime(s.time)
  }
}
let loading = false
async function load(file, benchmark = false) {
  if (!file || s.busy || loading) return
  pause()
  loading = true
  try {
    if (/\.csv$/i.test(file.name)) {
      if (file.size > 6000000) throw Error()
      enter(readCSV(await file.text()))
      return
    }
    const temp = URL.createObjectURL(file)
    const probe = document.createElement('video')
    probe.muted = true
    probe.preload = 'auto'
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(reject, 12000)
        probe.onloadeddata = () => {
          clearTimeout(timer)
          resolve()
        }
        probe.onerror = () => {
          clearTimeout(timer)
          reject()
        }
        probe.src = temp
      })
      if (
        !(
          Number.isFinite(probe.duration) &&
          probe.duration >= 0.1 &&
          probe.videoWidth &&
          probe.videoHeight
        )
      )
        throw Error()
    } catch {
      URL.revokeObjectURL(temp)
      throw Error()
    }
    if (url) URL.revokeObjectURL(url)
    const width = probe.videoWidth,
      height = probe.videoHeight,
      duration = probe.duration
    url = temp
    video.src = temp
    video.onloadeddata = () => {
      if (d.source === 'video') redraw()
    }
    enter({
      title: 'video',
      source: 'video',
      width,
      height,
      duration,
      from: 0,
      until: Math.min(duration, 15),
      fps: 30,
      radius: Math.max(2, Math.round(Math.min(width, height) * 0.03)),
      points: [],
      benchmark,
      options: {
        model: 'auto',
        ppm: benchmark ? 140 : null,
        floorY: benchmark ? 439 : Math.round(height * 0.8),
        cutoff: duration * 0.6,
      },
    })
    if (benchmark) {
      d.radius = 17
      d.marker = { x: 105, y: 142 }
      const expected = d
      if (video.readyState < 2)
        await new Promise((resolve, reject) => {
          const tm = setTimeout(reject, 10000)
          video.addEventListener(
            'loadeddata',
            () => {
              clearTimeout(tm)
              resolve()
            },
            { once: true },
          )
        })
      if (d === expected && url === temp) await track()
    }
  } catch {
    notify(tr('badFile'))
  } finally {
    loading = false
  }
}
function item(id, key, desc, ic) {
  return (
    '<button type="button" class="item" id="' +
    id +
    '">' +
    icon(ic) +
    '<span>' +
    tr(key) +
    '<small>' +
    tr(desc) +
    '</small></span></button>'
  )
}
function open(key) {
  pause()
  val('dialogTitle', tr(key))
  if (key === 'guide')
    html(
      'body',
      [1, 2, 3, 4].map((i) => '<h3>' + tr('guide' + i) + '</h3><p>' + tr('help' + i) + '</p>').join(''),
    )
  if (key === 'scene') {
    html(
      'body',
      models.map((m) => item('load-' + m, m, 'demo', m)).join('') +
        item('new', 'import', 'formats', 'upload'),
    )
    for (const m of models)
      $('load-' + m).onclick = () => {
        modal.close()
        enter(demo(m))
      }
    $('new').onclick = () => open('import')
    if (sampleClip) {
      $('new').insertAdjacentHTML('beforebegin', item('bench', 'benchmark', 'benchDesc', 'target'))
      $('bench').onclick = () => {
        modal.close()
        load(
          new File([Uint8Array.from(atob(sampleClip), (v) => v.charCodeAt(0))], 'marker.webm', {
            type: 'video/webm',
          }),
          true,
        )
      }
    }
  }
  if (key === 'import') {
    html(
      'body',
      '<p>' +
        tr('localHelp') +
        '</p>' +
        item('chooseVideo', 'openVideo', 'formats', 'upload') +
        item('chooseCSV', 'openData', 'csvHelp', 'chart'),
    )
    for (const id of ['chooseVideo', 'chooseCSV'])
      $(id).onclick = () => {
        modal.close()
        $('file').accept = id === 'chooseCSV' ? '.csv' : 'video/*'
        $('file').click()
      }
  }
  if (key === 'export') {
    html(
      'body',
      '<p>' +
        tr('exportInfo') +
        '</p>' +
        ['html', 'csv', 'json', 'python']
          .map((k) =>
            item(
              'out-' + k,
              { html: 'html', python: 'Python' }[k] || k.toUpperCase(),
              k + 'Desc',
              'down',
            ),
          )
          .join(''),
    )
    for (const k of ['html', 'csv', 'json', 'python'])
      $('out-' + k).onclick = () => {
        const ext = k === 'python' ? 'py' : k
        const href = URL.createObjectURL(
          new Blob([exportRun(k, d)], {
            type:
              ({ html: 'text/html', json: 'application/json', csv: 'text/csv' }[k] || 'text/plain') +
              ';charset=utf-8',
          }),
        )
        const a = document.createElement('a')
        a.download = 'PhysicsEye-' + d.fit.model + '.' + ext
        a.href = href
        a.click()
        setTimeout(() => URL.revokeObjectURL(href), 30000)
        modal.close()
      }
  }
  if (!modal.open) modal.showModal()
}

function step(direction) {
  if (s.busy) return
  pause()
  const next = d.points.length
    ? direction === 1
      ? d.points.find((p) => p.t > s.time + 1e-6)
      : d.points.findLast((p) => p.t < s.time - 1e-6)
    : null
  setTime(next?.t ?? s.time + direction / d.fps)
}
$('prev').onclick = () => step(-1)
$('next').onclick = () => step(1)
$('play').onclick = play
$('scrub').oninput = (e) => {
  pause()
  setTime(+e.target.value)
}
$('speed').onchange = (e) => {
  video.playbackRate = +e.target.value
}
$('splitNumber').onchange = (e) => {
  const t = e.target.valueAsNumber
  if (!Number.isFinite(t) || t < +$('cutoff').min - 1e-5 || t > +$('cutoff').max + 1e-5) {
    panel()
    return notify(tr('invalid'))
  }
  d.options.cutoff = t
  bounds()
  refit()
  controls()
}
$('cutoff').oninput = (e) => {
  d.options.cutoff = +e.target.value
  bounds()
  refit()
  controls()
}
$('setup').onclick = () => {
  pause()
  s.sim = false
  s.over = {}
  s.setup = !s.setup
  s.pick = null
  s.selection = null
  s.ruler = []
  if (s.setup && d.source === 'video' && !d.points.length) {
    s.selection = d.marker
    s.pick = d.marker ? null : 'pick'
  }
  controls()
  panel()
  setTime(s.time)
}
for (const mode of ['normal', 'sandbox'])
  $(mode).onclick = () => {
    if (s.busy) return
    pause()
    s.sim = mode === 'sandbox'
    s.setup = false
    s.pick = null
    s.selection = null
    s.ruler = []
    s.over = {}
    controls()
    panel()
    setTime(s.time)
  }
$('overlay').onclick = () => {
  s.overlay = !s.overlay
  $('overlay').style.color = s.overlay ? '' : '#8193a5'
  redraw()
}
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await $('player').requestFullscreen()
  } catch {
    notify(zh ? '当前浏览器不支持全屏' : 'Fullscreen unavailable')
  }
}
$('language').onclick = () => {
  zh = !zh
  try {
    localStorage.setItem('physicseye.lang', zh ? 'zh' : 'en')
  } catch {}
  localize()
}
for (const [id, k] of Object.entries({
  scene: 'scene',
  help: 'guide',
  import: 'import',
  export: 'export',
}))
  $(id).onclick = () => open(k)
$('file').onchange = (e) => {
  load(e.target.files[0])
  e.target.value = ''
}
$('close').onclick = () => modal.close()
modal.onclick = (e) => {
  if (e.target === modal) {
    const b = modal.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      modal.close()
  }
}
$('plots').onclick = (e) => {
  const b = e.target.closest('button')
  if (!b || s.busy) return
  s.plot = b.dataset.plot
  for (const a of $('plots').children) a.classList.toggle('active', a === b)
  $('pred').hidden = !d.fit || s.plot === 'residual'
  redraw()
}
canvas.onpointerdown = (e) => {
  if (s.busy) return
  if (s.sim) {
    drag = { x: e.clientX, y: e.clientY, a: s.angle, b: s.tilt }
    canvas.setPointerCapture(e.pointerId)
    return
  }
  if (!s.pick) return
  if (d.source === 'video' && (video.seeking || video.readyState < 2))
    return notify(zh ? '画面定位中，请稍后点击' : 'Frame is still loading. Click again when it appears.')
  const p = nativePoint(e, d)
  if (!p) return
  pause()
  if (s.pick === 'pick') {
    if (Math.abs(s.time - d.from) > 0.0001) {
      if (s.time >= d.until) return notify(tr('invalid'))
      d.from = s.time
      $('from').value = s.time
    }
    d.marker = p
    s.selection = p
    s.pick = null
  } else if (s.pick === 'floor') {
    s.manualFloor = true
    d.options.floorY = p.y
    $('floor').value = +p.y.toFixed(2)
    s.pick = null
    refit()
    controls()
  } else {
    s.ruler.push(p)
    if (s.ruler.length === 2) scaleRuler()
  }
  redraw()
}
canvas.onpointermove = (e) => {
  if (!drag || !s.sim) return
  s.angle = clamp(drag.a + (e.clientX - drag.x) * 0.007, -1.45, 1.45)
  s.tilt = clamp(drag.b + (e.clientY - drag.y) * 0.007, 0.03, 1.28)
  redraw()
}
canvas.onpointerup =
  canvas.onpointercancel =
  canvas.onlostpointercapture =
    () => {
      drag = null
    }
const seekGraph = (e) => {
  if (s.busy || !d.points.length) return
  const r = $('graph').getBoundingClientRect()
  setTime(s.start + ((d.duration - s.start) * (e.clientX - r.left - 48)) / (r.width - 58))
}
$('graph').onpointerdown = (e) => {
  pause()
  $('graph').setPointerCapture(e.pointerId)
  seekGraph(e)
}
$('graph').onpointermove = (e) => {
  if ($('graph').hasPointerCapture(e.pointerId)) seekGraph(e)
}
document.addEventListener('keydown', (e) => {
  if (modal.open || s.busy || e.ctrlKey || e.altKey || e.metaKey) return
  if (e.key === 'Escape') {
    s.pick = null
    s.ruler = []
    redraw()
    return
  }
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return
  if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
    e.preventDefault()
    play()
  }
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault()
    step(e.key === 'ArrowLeft' ? -1 : 1)
  }
})
document.addEventListener('dragover', (e) => {
  e.preventDefault()
  if (!s.busy) document.body.classList.add('drop')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop')
})
document.addEventListener('drop', (e) => {
  e.preventDefault()
  document.body.classList.remove('drop')
  modal.close()
  load(e.dataTransfer.files[0])
})
window.addEventListener('resize', redraw)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
enter(demo('bounce'))

function events() {
  const marks = landmarks(d, s.over)
  const root = $('events')
  root.hidden = !d.fit
  if (!d.fit) return
  const e = s.over.e ?? d.fit.params.e
  const buttons = marks
    .slice(0, 6)
    .map(
      ({ t, kind, test }, i) =>
        '<button type="button" class="' +
        (test ? 'future' : '') +
        '" title="' +
        tr(kind) +
        ' ' +
        (i + 1) +
        '" data-instant="' +
        t +
        '"><small>' +
        (i + 1) +
        '</small>' +
        fmt(t, 3) +
        ' s</button>',
    )
    .join('')
  root.innerHTML =
    '<h3>' +
    tr('landmarks') +
    (marks.length ? ' · ' + tr(marks[0].kind) : '') +
    '</h3><div class="moments">' +
    buttons +
    '</div>' +
    (e != null
      ? '<div class="small row">' +
        tr('energy') +
        '<span class="spacer"></span><output>' +
        fmt(e * e * 100, 1) +
        '%</output></div>'
      : '') +
    '<p>' +
    tr(d.benchmark ? 'benchNote' : 'jump') +
    '</p>'
  for (const b of root.querySelectorAll('button'))
    b.onclick = () => {
      pause()
      setTime(+b.dataset.instant)
    }
}
