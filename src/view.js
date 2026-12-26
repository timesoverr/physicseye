import { atTime, clamp } from './data.js'
import { paintDemo, drawBall } from './studio.js'
export const mint = '#48ecd1',
  amber = '#ffb455',
  muted = '#94a6b8'
function line(c, pts, color, w = 1, dash = []) {
  if (!pts.length) return
  c.beginPath()
  c.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y)
  c.setLineDash(dash)
  c.lineJoin = 'round'
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
  c.setLineDash([])
}
function dot(c, p, r, col) {
  c.fillStyle = col
  c.beginPath()
  c.arc(p.x, p.y, r, 0, Math.PI * 2)
  c.fill()
}
function text(c, str, x, y, col = muted, size = 15, align = 'left') {
  c.fillStyle = col
  c.font = size + 'px Consolas,monospace'
  c.textAlign = align
  c.fillText(str, x, y)
}
export function geometry(d) {
  const k = Math.min(1200 / d.width, 675 / d.height)
  return { k, ox: (1200 - d.width * k) / 2, oy: (675 - d.height * k) / 2 }
}
export function nativePoint(event, d) {
  const b = event.currentTarget.getBoundingClientRect(),
    { k, ox, oy } = geometry(d)
  const x = (((event.clientX - b.left) / b.width) * 1200 - ox) / k,
    y = (((event.clientY - b.top) / b.height) * 675 - oy) / k
  return x >= 0 && x <= d.width && y >= 0 && y <= d.height ? { x, y } : null
}
function projected(c, d, s) {
  const a = s.angle,
    b = s.tilt,
    k = Math.min(1000 / d.width, 525 / d.height)
  const fl = d.options.floorY
  function point(x, y, z = 0) {
    const u = (x - d.width / 2) * k,
      v = (fl - y) * k
    const rx = u * Math.cos(a) - z * Math.sin(a),
      rz = u * Math.sin(a) + z * Math.cos(a)
    const depth = rz * Math.cos(b) + v * Math.sin(b)
    const scale = 1800 / Math.max(500, 1800 + depth)
    return { x: 600 + rx * scale, y: 485 - (v * Math.cos(b) - rz * Math.sin(b)) * scale, scale }
  }
  const g = c.createRadialGradient(600, 395, 0, 600, 380, 700)
  g.addColorStop(0, '#152a36')
  g.addColorStop(1, '#050a11')
  c.fillStyle = g
  c.fillRect(0, 0, 1200, 675)
  const step = 80 / k
  for (let i = -12; i <= 12; i++) {
    const x = d.width / 2 + step * i
    line(c, [point(x, fl, -800), point(x, fl, 800)], '#64869c3b')
    line(
      c,
      [point(-500 / k, fl, i * 80), point(d.width + 500 / k, fl, i * 80)],
      i ? '#64869c40' : '#70aeb1bb',
      i ? 1 : 2,
    )
  }
  line(c, [point(0, fl), point(0, fl - 500 / k)], '#57748b', 2)
  for (let i = 0; i <= 5; i++) {
    const p = point(0, fl - (i * 95) / k)
    text(
      c,
      ((i * 95) / k / (d.options.ppm || 1)).toFixed(d.options.ppm ? 1 : 0),
      p.x - 14,
      p.y + 6,
      muted,
      16,
      'right',
    )
  }
  for (let i = 0; i < 48; i++) {
    const p = d.fit.predict(s.start + ((d.duration - s.start) * i) / 47, s.over)
    line(c, [point(p.x, fl), point(p.x, p.y)], '#f9ae573d', 1.3)
  }
  return (p) => point(p.x, p.y)
}
function reticle(c, p, r, color) {
  c.strokeStyle = color
  c.lineWidth = 2.6
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      c.beginPath()
      c.moveTo(p.x + i * (r - 13), p.y + j * r)
      c.lineTo(p.x + i * r, p.y + j * r)
      c.lineTo(p.x + i * r, p.y + j * (r - 13))
      c.stroke()
    }
}
export function viewport(c, s, d, video, tr) {
  const t = s.time,
    fit = d.fit,
    cut = d.options.cutoff
  const { k, ox, oy } = geometry(d)
  c.save()
  c.setTransform(c.canvas.width / 1200, 0, 0, c.canvas.height / 675, 0, 0)
  c.fillStyle = '#060a10'
  c.fillRect(0, 0, 1200, 675)
  let project = (p) => ({ x: ox + p.x * k, y: oy + p.y * k })
  if (s.sim && fit) project = projected(c, d, s)
  else if (d.source === 'demo') paintDemo(c, d, t)
  else if (d.source === 'video' && video.readyState >= 2)
    c.drawImage(video, ox, oy, d.width * k, d.height * k)
  else {
    c.fillStyle = '#0e1924'
    c.fillRect(ox, oy, d.width * k, d.height * k)
    for (let i = 0; i <= 20; i++)
      line(
        c,
        [
          { x: i * 60, y: 0 },
          { x: i * 60, y: 675 },
        ],
        '#ffffff0d',
      )
    for (let i = 0; i <= 12; i++)
      line(
        c,
        [
          { x: 0, y: i * 60 },
          { x: 1200, y: i * 60 },
        ],
        '#ffffff0d',
      )
  }
  if (!s.sim && (s.overlay || s.setup)) {
    const f = oy + d.options.floorY * k
    if (s.setup && ['bounce', 'auto'].includes(d.options.model)) {
      line(
        c,
        [
          { x: ox, y: f },
          { x: 1200 - ox, y: f },
        ],
        amber,
        2,
        [9, 6],
      )
      text(
        c,
        tr('contact') + '  ' + d.options.floorY.toFixed(1) + ' px',
        1170 - ox,
        f - 10,
        amber,
        17,
        'right',
      )
    }
    if (d.source === 'demo') {
      const spacing = d.options.ppm ? d.options.ppm * 0.5 : 90
      for (let i = 0; i < 6 && f - i * spacing > 83; i++) {
        const y = f - i * spacing
        line(
          c,
          [
            { x: 61, y },
            { x: 76, y },
          ],
          '#bcd4e488',
          1.4,
        )
        text(c, d.options.ppm ? (i * 0.5).toFixed(1) : String(i * 90), 50, y + 5, '#a5baca', 15, 'right')
      }
      text(c, d.options.ppm ? 'm' : 'px', 43, 77, '#a5baca', 16, 'right')
    }
    if (s.selection) {
      const p = project(s.selection)
      c.strokeStyle = mint
      c.lineWidth = 2
      c.beginPath()
      c.arc(p.x, p.y, d.radius * k, 0, Math.PI * 2)
      c.stroke()
      dot(c, p, 2, mint)
    }
    if (s.ruler.length) {
      const pp = s.ruler.map(project)
      pp.forEach((p) => dot(c, p, 5, amber))
      line(c, pp, amber, 2)
    }
  }
  if (!d.points.length) {
    c.restore()
    return
  }
  const position = atTime(d.points, t),
    p = project(position)
  const missing = d.missed && !d.points.some((a) => Math.abs(a.t - t) < 0.55 / d.fps)
  const q = fit ? project(fit.predict(t, s.over)) : p
  const R = d.source === 'demo' ? 34 : Math.max(10, (d.radius || 9) * k)
  if (s.overlay) {
    // Do not fill gaps with invented observations. Markers after the split remain visible.
    const step = Math.max(1, Math.round(d.points.length / 90))
    let group = [],
      last
    for (const pt of d.points) {
      if (pt.t > cut && fit) break
      if (last && pt.t - last.t > 1.8 / d.fps) {
        line(c, group, mint, 3)
        group = []
      }
      group.push(project(pt))
      last = pt
    }
    c.shadowColor = '#23ffe08a'
    c.shadowBlur = 8
    line(c, group, mint, 3)
    c.shadowBlur = 0
    const pred = []
    if (fit) {
      let start = s.sim ? s.start : cut
      for (let i = 0; i <= 460; i++)
        pred.push(project(fit.predict(start + ((d.duration - start) * i) / 460, s.over)))
      line(c, pred, amber, 3.2, [10, 7])
    }
    d.points.forEach((pt, i) => {
      if (i % step) return
      const u = project(pt)
      if (pt.t > cut && fit) dot(c, u, 2.6, '#d5fffaac')
      else if (i % (step * 2) === 0) {
        dot(c, u, 4.1, '#074a49')
        dot(c, u, 2.9, '#affff1')
      }
    })
    if (fit && !s.sim) {
      const split = project(fit.predict(cut)),
        up = split.y > 126
      line(c, [split, { x: split.x, y: split.y + (up ? -46 : 46) }], '#ffce8eaa', 1.4, [3, 4])
      dot(c, split, 7, '#332716')
      dot(c, split, 4.5, amber)
      const str = tr('forecast') + '  ' + cut.toFixed(2) + ' s'
      c.font = '16px Consolas,monospace'
      const tw = c.measureText(str).width + 22,
        sx = clamp(split.x, tw / 2 + 4, 1196 - tw / 2),
        sy = split.y + (up ? -59 : 59)
      c.beginPath()
      c.roundRect(sx - tw / 2, sy - 16, tw, 32, 6)
      c.fillStyle = '#171c22ed'
      c.fill()
      c.lineWidth = 1
      c.strokeStyle = '#ffbd576e'
      c.stroke()
      text(c, str, sx, sy + 5, amber, 16, 'center')
    }
    if (d.source === 'demo' && !s.sim && s.overlay) {
      const h = d.options.ppm ? (d.options.floorY - position.y) / d.options.ppm : 0
      if (h > 0.6 && d.title !== 'spring' && d.title !== 'pendulum') {
        line(
          c,
          [
            { x: p.x, y: p.y + 46 },
            { x: p.x, y: d.options.floorY },
          ],
          '#e2fffc99',
          1.5,
          [4, 5],
        )
        line(
          c,
          [
            { x: p.x - 9, y: d.options.floorY },
            { x: p.x + 9, y: d.options.floorY },
          ],
          '#e2fffc99',
          1.7,
        )
        text(c, h.toFixed(2) + ' m', p.x + 11, (p.y + d.options.floorY + 30) * 0.5, '#d3e7ef', 17)
      }
    }
  }
  if (s.sim && fit) {
    const floor = project({ x: fit.predict(t, s.over).x, y: d.options.floorY })
    c.fillStyle = '#0007'
    c.beginPath()
    c.ellipse(floor.x, floor.y, 34, 10, 0, 0, 7)
    c.fill()
    if (Math.hypot(p.x - q.x, p.y - q.y) > 5) drawBall(c, p.x, p.y, 26 * p.scale, 0, true)
    drawBall(c, q.x, q.y, 26 * q.scale, 2 * t - 0.6)
  } else if (d.source === 'csv') dot(c, p, 9, mint)
  if (s.overlay && !s.busy) {
    if (missing) text(c, tr('missing'), 600, 109, amber, 20, 'center')
    if (!s.sim && !missing) reticle(c, p, R + 8, t <= cut || !fit ? mint : amber)
    if (fit && !s.sim && !missing && t > cut && Math.hypot(q.x - p.x, q.y - p.y) > 6) {
      line(c, [p, q], amber, 1.6)
      dot(c, q, 5, amber)
    }
    const x = 28,
      y = 639
    text(c, '●', x, y, mint, 16)
    text(c, tr('measured'), x + 20, y, '#e6f2f4', 17)
    if (fit) {
      const x2 = x + c.measureText(tr('measured')).width + 58
      line(
        c,
        [
          { x: x2, y: y - 5 },
          { x: x2 + 22, y: y - 5 },
        ],
        amber,
        3,
        [6, 4],
      )
      text(c, tr(s.sim ? 'scenario' : 'forecast'), x2 + 32, y, '#e6f2f4', 17)
    }
  }
  c.restore()
}
export function graph(canvas, d, s) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = w * ratio
    canvas.height = h * ratio
  }
  const c = canvas.getContext('2d')
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  c.clearRect(0, 0, w, h)
  if (!d.points.length || s.busy || (s.plot === 'residual' && !d.fit)) return '—'
  const pts = d.points,
    fit = d.fit,
    scale = d.options.ppm || 1,
    u = fit?.units || (scale === 1 ? 'px' : 'm')
  const horizontal = fit?.model === 'pendulum'
  const unit = s.plot === 'residual' ? 'px' : u + (s.plot === 'velocity' ? '/s' : '')
  const val = (p) => (horizontal ? p.x : d.options.floorY - p.y) / scale
  const measured = [],
    pred = [],
    n = pts.length
  for (let i = 0; i < n; i++) {
    const p = pts[i],
      q = fit?.predict(p.t, s.over)
    if (s.plot === 'residual') {
      measured.push(q ? Math.hypot(q.x - p.x, q.y - p.y) : 0)
    } else if (s.plot === 'velocity') {
      const a = pts[Math.max(0, i - 1)],
        b = pts[Math.min(n - 1, i + 1)]
      measured.push((val(b) - val(a)) / (b.t - a.t))
      if (q) pred.push((val(fit.predict(b.t, s.over)) - val(fit.predict(a.t, s.over))) / (b.t - a.t))
    } else {
      measured.push(val(p))
      if (q) pred.push(val(q))
    }
  }
  const max = Math.max(...measured, ...pred, 0.001),
    min = Math.min(...measured, ...pred, 0)
  const range = max - min,
    left = 48
  const X = (t) => left + ((w - left - 10) * (t - s.start)) / (d.duration - s.start)
  const Y = (y) => 11 + ((h - 34) * (max - y)) / range
  const cut = X(d.options.cutoff)
  if (fit) {
    c.fillStyle = '#f9b45e0b'
    c.fillRect(cut, 9, w - 10 - cut, h - 30)
  }
  for (let i = 0; i < 5; i++) {
    const v = min + (i * range) / 4
    line(
      c,
      [
        { x: left, y: Y(v) },
        { x: w - 10, y: Y(v) },
      ],
      '#2c3742',
      1,
    )
    const n = v.toFixed(range < 0.1 ? 3 : range < 10 ? 2 : range < 100 ? 1 : 0)
    text(c, +n === 0 ? '0' : n, left - 9, Y(v) + 4, muted, 11, 'right')
  }
  const ticks = w < 480 ? 4 : 8
  for (let i = 0; i <= ticks; i++) {
    const t = s.start + (i * (d.duration - s.start)) / ticks
    text(
      c,
      t.toFixed(2) + (i === ticks ? 's' : ''),
      X(t),
      h - 3,
      muted,
      11,
      i === ticks ? 'right' : 'center',
    )
  }
  const coords = measured.map((v, i) => ({ x: X(pts[i].t), y: Y(v) }))
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#3dd9bc35')
  g.addColorStop(1, '#3dd9bc00')
  let from = 0
  for (let j = 1; j <= coords.length; j++) {
    if (j < coords.length && (!d.missed || pts[j].t - pts[j - 1].t < 1.8 / d.fps)) continue
    const group = coords.slice(from, j)
    c.fillStyle = g
    c.beginPath()
    c.moveTo(group[0].x, h - 23)
    for (const p of group) c.lineTo(p.x, p.y)
    c.lineTo(group.at(-1).x, h - 23)
    c.fill()
    line(c, group, mint, 1.9)
    from = j
  }
  if (fit) {
    const path = pred.map((v, i) => ({ x: X(pts[i].t), y: Y(v) }))
    line(
      c,
      path.filter((_, i) => s.sim || i >= fit.trainCount - 1),
      amber,
      2,
      [6, 4],
    )
    line(
      c,
      [
        { x: cut, y: 6 },
        { x: cut, y: h - 21 },
      ],
      '#c7cdd0a0',
      1,
      [3, 4],
    )
  }
  const x = X(s.time)
  let i = 0
  while (i < pts.length - 1 && Math.abs(pts[i + 1].t - s.time) < Math.abs(pts[i].t - s.time)) i++
  line(
    c,
    [
      { x, y: 0 },
      { x, y: h - 21 },
    ],
    '#c2f3ecb0',
    1.2,
  )
  if (d.missed && Math.abs(pts[i].t - s.time) > 0.55 / d.fps) return '—'
  dot(c, coords[i], 5, '#e0fffa')
  dot(c, coords[i], 3, mint)
  return (
    (s.plot === 'residual' ? 'Δ' : (s.plot === 'velocity' ? 'v' : '') + (horizontal ? 'x' : 'y')) +
    ' = ' +
    measured[i].toFixed(2) +
    ' ' +
    unit
  )
}
