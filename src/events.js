// Exact impact and turning times, independent of frame sampling.
export function landmarks({ fit, options, duration }, over = {}) {
  if (!fit) return []
  const { model, initial: a } = fit,
    p = { ...fit.params, ...over },
    out = []
  function record(t, kind) {
    if (t >= a.t0 && t <= duration && Number.isFinite(t)) out.push({ t, kind, test: t > options.cutoff })
  }
  if (model === 'bounce') {
    const v = Math.hypot(
      p.vy,
      Math.sqrt((2 * p.g * Math.max(0, options.floorY - a.y0)) / (options.ppm || 1)),
    )
    let t = a.t0 + (v + p.vy) / p.g,
      step = ((2 * v) / p.g) * p.e
    for (let i = 0; i < 256 && t <= duration; i++) {
      record(t, 'impact')
      if (step < 0.01) break
      t += step
      step *= p.e
    }
  } else if (model === 'projectile') record(a.t0 + p.vy / p.g, 'apex')
  else {
    const w = (2 * Math.PI) / p.period
    const phase = Math.atan2(a.sin * w - a.cos * p.damping, a.cos * w + a.sin * p.damping)
    const start = a.t0 + (phase < 0 ? phase + Math.PI : phase) / w
    for (let i = 0; i < 256; i++) {
      const t = start + (i * p.period) / 2
      if (t > duration) break
      record(t, 'turn')
    }
  }
  return out
}
