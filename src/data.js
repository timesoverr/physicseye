export const models = ['bounce', 'projectile', 'pendulum', 'spring']
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export function demo(model) {
  let seed = 589
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5
  const duration = { bounce: 4.2, projectile: 1.38, pendulum: 7.6, spring: 6.8 }[model]
  const cutoff = { bounce: 2.45, projectile: 0.76, pendulum: 4.2, spring: 3.8 }[model]
  const floorY = 541,
    ppm = 180
  // The synthetic scene is deliberately independent of the fitter.
  function position(t) {
    if (model === 'spring') return { x: 600, y: 355 + 176 * Math.cos(5.8 * t) * Math.exp(-0.26 * t) }
    if (model === 'pendulum') {
      const angle = -0.71 * Math.cos(t * 3.26) * Math.exp(-0.04 * t)
      return { x: 600 + 435 * Math.sin(angle), y: 82 + 435 * Math.cos(angle) }
    }
    if (model === 'projectile') return { x: 86 + 742 * t, y: 533 - 1218 * t + 882.9 * t * t }
    let dt = t,
      vy = -255,
      y = 160
    const a = 1765.8
    for (let i = 0; i < 60; i++) {
      const hit = (-vy + Math.sqrt(vy * vy + 2 * a * (floorY - y))) / a
      if (dt < hit) break
      dt -= hit
      vy = -(vy + a * hit) * 0.74
      y = floorY
      if (hit < 0.0001) {
        dt = 0
        break
      }
    }
    return { x: 96 + 245 * t, y: y + vy * dt + 0.5 * a * dt * dt }
  }
  let count = Math.round(duration * 60)
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const t = (i * duration) / count,
      p = position(t)
    return { t, x: p.x + rand() * 0.95, y: p.y + rand() * 0.95 }
  })
  return {
    title: model,
    source: 'demo',
    width: 1200,
    height: 675,
    duration,
    fps: 60,
    points,
    position,
    options: { model, ppm, floorY, cutoff },
  }
}
export function readCSV(text) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((l) => l.split(',').map((s) => s.trim()))
  const [header, ...raw] = rows
  const alt = header?.slice(0, 4).join(',') === 'image,t_s,x_px,y_px'
  if (!alt && header?.slice(0, 3).join(',') !== 't,x,y') throw Error('header')
  const data = alt ? raw.map((row) => row.slice(1, 4)) : raw
  if (data.length < 12 || data.length > 10000) throw Error('count')
  const points = data.map((r) => {
    const [t, x, y] = r.map(Number)
    if (
      ![t, x, y].every(Number.isFinite) ||
      r.slice(0, 3).some((v) => !v) ||
      t < 0 ||
      t > 86400 ||
      x < 0 ||
      y < 0 ||
      x > 30000 ||
      y > 30000
    )
      throw Error('row')
    return { t, x, y }
  })
  if (points.some((p, i) => i && p.t - points[i - 1].t < 1e-6)) throw Error('time')
  const duration = points.at(-1).t,
    first = points[0].t
  const width = Math.max(100, Math.ceil(Math.max(...points.map((p) => p.x)) * 1.06))
  const height = Math.max(100, Math.ceil(Math.max(...points.map((p) => p.y)) * 1.14))
  const cutoff = first + (duration - first) * 0.65
  const floorY = Math.max(...points.filter((p) => p.t <= cutoff).map((p) => p.y))
  return {
    title: 'CSV',
    source: 'csv',
    width,
    height,
    duration,
    fps: (points.length - 1) / (duration - first),
    points,
    options: { model: 'auto', ppm: null, floorY, cutoff },
  }
}
export function atTime(pts, t) {
  let lo = 0,
    hi = pts.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (pts[mid].t < t) lo = mid
    else hi = mid
  }
  const a = pts[lo],
    b = pts[hi],
    k = clamp((t - a.t) / (b.t - a.t || 1), 0, 1)
  return { x: a.x + k * (b.x - a.x), y: a.y + k * (b.y - a.y) }
}
