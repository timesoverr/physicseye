// PhysicsEye: point-mass and damped-harmonic models. SI when scale is known.
// Image axes are right/down. Returned vy is positive up.
const tau = 2 * Math.PI
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const sq = (x) => x * x
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

function quantile(xs, q) {
  const sorted = xs.slice().sort((a, b) => a - b)
  return sorted[Math.floor(q * (sorted.length - 1))]
}

// Small weighted normal equations, equilibrated before pivoting so seconds,
// pixels and dimensionless parameters can coexist in the same solve.
function equations(rows, values, weights) {
  const n = rows[0].length
  const A = Array.from({ length: n }, () => new Float64Array(n + 1))
  for (let k = 0; k < rows.length; k++) {
    const r = rows[k],
      w = weights?.[k] ?? 1
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += w * r[i] * r[j]
      A[i][n] += w * r[i] * values[k]
    }
  }
  return A
}

function solve(A, lambda = 0, rhs) {
  const n = A.length
  const scale = A.map((r, i) => Math.sqrt(r[i]) || 1)
  const M = A.map((r, i) =>
    r.map((v, j) =>
      j === n ? (rhs ? rhs[i] : v) / scale[i] : v / (scale[i] * scale[j]) + (i === j ? lambda : 0),
    ),
  )
  for (let k = 0; k < n; k++) {
    let p = k
    for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i
    if (Math.abs(M[p][k]) < 1e-11) return null
    ;[M[k], M[p]] = [M[p], M[k]]
    const pivot = M[k][k]
    for (let j = k; j <= n; j++) M[k][j] /= pivot
    for (let i = 0; i < n; i++)
      if (i !== k) {
        const c = M[i][k]
        for (let j = k; j <= n; j++) M[i][j] -= c * M[k][j]
      }
  }
  return M.map((r, i) => r[n] / scale[i])
}

function robustWeights(res) {
  const mad = quantile(res.map(Math.abs), 0.5)
  const clip = Math.max(0.5, mad * 2.2)
  return res.map((r) => Math.min(1, clip / (Math.abs(r) || clip)))
}

function regression(rows, y, passes = 6) {
  let weights, p, res
  for (let i = 0; i < passes; i++) {
    p = solve(equations(rows, y, weights))
    if (!p) throw Error('Insufficient variation in the training frames.')
    res = rows.map((r, k) => y[k] - sum(r.map((v, j) => v * p[j])))
    if (i + 1 < passes) weights = robustWeights(res)
  }
  return { p, res, rows, weights }
}

// 95% normal intervals from local weighted curvature. Not prediction bands.
function intervals({ p, res, rows, weights }, names, scale) {
  const A = equations(rows, res, weights)
  const df = (weights ? sum(weights) : rows.length) - p.length
  const ci = {}
  if (df <= 0) return ci
  const variance = sum(res.map((r, i) => sq(r * (weights?.[i] ?? 1)))) / df
  names.forEach((name, i) => {
    if (!name) return
    const col = solve(
      A,
      0,
      p.map((_, j) => Number(i === j)),
    )
    if (!col || col[i] < 0) return
    const d = 1.96 * Math.sqrt(variance * col[i])
    ci[name] = [(p[i] - d) / scale[i], (p[i] + d) / scale[i]]
  })
  return ci
}

function derivatives(valuesAt, p, values) {
  const rows = values.map(() => new Float64Array(p.length))
  for (let j = 0; j < p.length; j++) {
    const step = Math.max(Math.abs(p[j]), 1) * 1e-6
    const q = p.slice()
    q[j] += step
    const shifted = valuesAt(q)
    for (let i = 0; i < values.length; i++) rows[i][j] = (shifted[i] - values[i]) / step
  }
  return rows
}

// Trust-region damping and adaptive reweighting. Initial guesses are physical
// estimates or frequency scans, never from points beyond the cutoff.
function refine(y, valuesAt, start, project, limit = 32) {
  let p = project(start),
    values = valuesAt(p),
    lambda = 1e-3
  let res = values.map((v, i) => y[i] - v)
  for (let k = 0; k < limit; k++) {
    const rows = derivatives(valuesAt, p, values),
      weights = robustWeights(res)
    const A = equations(rows, res, weights)
    const old = sum(res.map((r, i) => weights[i] * sq(r)))
    if (old < 1e-18) break
    let accepted = false
    for (let tries = 0; tries < 8; tries++) {
      const step = solve(A, lambda)
      if (!step) break
      const next = project(p.map((v, i) => v + step[i]))
      const trial = valuesAt(next)
      const errors = trial.map((v, i) => y[i] - v)
      const cost = sum(errors.map((r, i) => weights[i] * sq(r)))
      if (cost < old) {
        p = next
        values = trial
        res = errors
        accepted = true
        lambda = Math.max(1e-9, lambda / 4)
        if (old - cost < 1e-10 * old) k = limit
        break
      }
      lambda *= 8
    }
    if (!accepted) break
  }
  return { p, res, rows: derivatives(valuesAt, p, values), weights: robustWeights(res) }
}

function finite(value) {
  if (!Number.isFinite(value)) throw Error('Parameters and times must be finite numbers.')
  return value
}

function positive(value) {
  if (finite(value) <= 0) throw Error('Gravity and period must be positive.')
  return value
}

function contact(height, v, g) {
  const a = Math.hypot(v, Math.sqrt(2 * g * height)) / g
  return [v < 0 ? (2 * height) / (a * g - v) : a + v / g, a]
}

// Time to first contact u. Subsequent flight durations follow 2*a*e^k,
// k=1,2,... . Sum the geometric series to avoid any arbitrary bounce cap.
function height(t, u, a, e, g) {
  const d = t - u
  if (d <= 0) return -g * d * (a + 0.5 * d)
  const L = 2 * a * e
  if (L === 0) return 0
  if (e === 1) {
    const r = d % L
    return 0.5 * g * r * (L - r)
  }
  const elapsed = (d * (1 - e)) / L
  if (elapsed >= 1) return 0
  const logE = Math.log(e)
  const k = Math.floor(Math.log1p(-elapsed) / logE)
  const r = d + (L * Math.expm1(k * logE)) / (1 - e)
  return Math.max(0, 0.5 * g * r * (L * Math.exp(k * logE) - r))
}

function ballistic({ t, x, y, t0, scale, floorY }, bounce) {
  const horizontal = regression(
    t.map((u) => [1, u]),
    x,
  )
  const [x0, vx] = horizontal.p
  const ci = intervals(horizontal, [null, 'vx'], [1, scale])
  let y0, vy, g, e
  if (bounce) {
    if (!Number.isFinite(floorY)) throw Error('Set the ball-center contact line to fit a bounce.')
    const fit = bounceFit(
      t,
      y.map((v) => floorY - v),
    )
    const [u, a] = fit.p
    ;[, , e, g] = fit.p
    y0 = floorY - height(0, u, a, e, g)
    vy = (u - a) * g
    Object.assign(ci, intervals(fit, [null, null, 'e', 'g'], [1, 1, 1, scale]))
    if (e <= 1e-6 || e >= 1 - 1e-6) delete ci.e
  } else {
    const vertical = regression(
      t.map((u) => [1, u, -0.5 * u * u]),
      y.map((v) => -v),
    )
    ;[y0, vy, g] = vertical.p
    y0 = -y0
    if (!(g * sq(t.at(-1)) > 1e-6))
      throw Error('No downward acceleration detected. Use a side view of a free flight.')
    Object.assign(ci, intervals(vertical, [null, 'vy', 'g'], [1, scale, scale]))
  }
  const params = { vx: vx / scale, vy: vy / scale, g: g / scale }
  if (bounce) params.e = e
  function predict(time, overrides = {}) {
    const dt = finite(time) - t0
    const gravity = positive(overrides.g ?? params.g) * scale
    let py
    if (!bounce) py = y0 - vy * dt + 0.5 * gravity * dt * dt
    else {
      const elasticity = finite(overrides.e ?? e)
      if (elasticity < 0 || elasticity > 1) throw Error('Restitution must be between zero and one.')
      const [u, a] = contact(Math.max(0, floorY - y0), vy, gravity)
      py = floorY - height(dt, u, a, elasticity, gravity)
    }
    return { x: x0 + vx * dt, y: py }
  }
  return { params, ci, predict, initial: { t0, x0, y0 }, model: bounce ? 'bounce' : 'projectile' }
}

function bounceFit(t, h) {
  const n = h.length,
    end = t[n - 1]
  const span = quantile(h, 0.94) - quantile(h, 0.06)
  if (n < 8 || span < 1) throw Error('Need a visible fall and rebound to fit a bounce.')
  if (quantile(h, 0.15) < -Math.max(2, 0.05 * span))
    throw Error('Too many points below the floor. Check the ball-center contact line.')
  const project = ([u, a, e, g]) => {
    u = clamp(u, t[2], t[n - 3])
    return [u, clamp(a, u / 2, 10 * end), clamp(e, 0, 1), Math.max(1e-6, g)]
  }
  const valuesAt = (p) => t.map((dt) => height(dt, ...p))
  const score = (errors) => sum(errors.map((r) => Math.min(sq(r), sq(span * 0.25))))
  const candidates = []
  // Find a low point followed by a reversal. A short fit ending before
  // impact estimates the unobserved crossing between two sample times.
  let pastMax = -Infinity
  for (let i = 0; i < n - 2; i++) {
    pastMax = Math.max(pastMax, h[i])
    if (
      i < 4 ||
      h[i] > 0.45 * span ||
      h[i] > h[i - 1] ||
      h[i] >= h[i + 1] ||
      pastMax - h[i] < 0.1 * span
    )
      continue
    let lift = 0
    for (let j = i + 1; j < n; j++) {
      if (h[j] < h[i] - 0.05 * span) break
      lift = Math.max(lift, h[j] - h[i])
    }
    if (lift < Math.max(0.5, span * 0.008)) continue
    const fit = regression(
      t.slice(0, i).map((dt) => [1, dt, -0.5 * dt * dt]),
      h.slice(0, i),
    )
    const [h0, v, g] = fit.p
    if (h0 < -0.1 * span || g <= 0) continue
    const [u, a] = contact(Math.max(0, h0), v, g)
    if (u < t[2] || u > t[n - 3] || Math.abs(u - t[i]) > Math.max(0.12 * u, t[i + 1] - t[i - 1]))
      continue
    let best = Infinity,
      start
    for (let step = 1; step <= 100; step++) {
      const p = [u, a, step / 100, g]
      const err = score(valuesAt(p).map((v, k) => v - h[k]))
      if (err < best) {
        best = err
        start = p
      }
    }
    if (start) candidates.push({ start, score: best })
    if (candidates.length === 4) break
  }
  if (!candidates.length)
    throw Error(
      'Need at least four pre-impact frames and a visible rebound before the cutoff. Check the contact line.',
    )
  candidates.sort((a, b) => a.score - b.score)
  const fitted = refine(h, valuesAt, candidates[0].start, project)
  if (fitted.p[2] <= 0.001 || !Number.isFinite(score(fitted.res)))
    throw Error('No measurable rebound. Try a projectile or move the cutoff.')
  return fitted
}

// Fit a damped sinusoid with an unknown offset and phase. Scan cycles across
// the training time span, then jointly refine all five coefficients.
function oscillator({ t, x, y, t0, scale }, pendulum) {
  const main = pendulum ? x : y,
    other = pendulum ? y : x
  const n = t.length,
    span = t[n - 1]
  const maxCycles = Math.min(64, n / 2.5)
  if (n < 8 || quantile(main, 0.9) - quantile(main, 0.1) < 1)
    throw Error('Need at least eight frames of measurable oscillation.')
  const modelValues = ([center, a, b, period, damping]) =>
    t.map(
      (dt) =>
        center +
        Math.exp(-dt * damping) *
          (a * Math.cos((tau * dt) / period) + b * Math.sin((tau * dt) / period)),
    )
  let best = Infinity,
    seed
  const count = Math.min(n, 320)
  const indices = Array.from({ length: count }, (_, i) => Math.round((i * (n - 1)) / (count - 1)))
  const clock = indices.map((i) => t[i]),
    observed = indices.map((i) => main[i])
  const lo = quantile(main, 0.05),
    hi = quantile(main, 0.95)
  const filtered = observed.map((v) => clamp(v, lo - (hi - lo) * 0.3, hi + (hi - lo) * 0.3))
  for (let cycles = 0.6; cycles <= maxCycles; cycles += 0.125) {
    const w = (tau * cycles) / span
    const rows = clock.map((dt) => [1, Math.cos(w * dt), Math.sin(w * dt)])
    const p = solve(equations(rows, filtered))
    if (!p) continue
    const error = sum(rows.map(([_, c, s], j) => sq(filtered[j] - p[0] - p[1] * c - p[2] * s)))
    if (error < best) {
      best = error
      seed = [...p, span / cycles, 0]
    }
  }
  if (!seed) throw Error('No resolvable oscillation. Use a longer training segment.')
  const fit = refine(main, modelValues, seed, ([c, a, b, p, d]) => [
    c,
    a,
    b,
    clamp(p, span / maxCycles, span / 0.6),
    clamp(d, 0, 10 / span),
  ])
  const [center, cos, sin, period, damping] = fit.p
  const ci = intervals(fit, [null, null, null, 'period', 'damping'], [1, 1, 1, 1, 1])
  if (!damping) delete ci.damping
  const amplitude = Math.hypot(cos, sin) / scale
  const params = { period, damping, amplitude }
  let offset = quantile(other, 0.5),
    bend = 0
  if (pendulum) {
    const rows = modelValues(fit.p).map((u) => [1, sq(u - center)])
    const arc = regression(rows, other)
    if (arc.p[1] < 0) [offset, bend] = arc.p
  }
  function predict(time, overrides = {}) {
    const dt = finite(time) - t0
    const angle = (tau * dt) / positive(overrides.period ?? period)
    const d = finite(overrides.damping ?? damping)
    if (d < 0) throw Error('Damping cannot be negative.')
    const q = Math.exp(-d * dt) * (cos * Math.cos(angle) + sin * Math.sin(angle))
    return pendulum ? { x: center + q, y: offset + bend * q * q } : { x: offset, y: center + q }
  }
  const initial = { t0, center, cos, sin, other: offset, bend }
  return { model: pendulum ? 'pendulum' : 'spring', initial, params, ci, predict }
}

function residuals(points, fit) {
  return points.map(({ t, x, y }) => {
    const p = fit.predict(t)
    return Math.hypot(x - p.x, y - p.y)
  })
}

function rms(errors) {
  return errors.length ? Math.sqrt(sum(errors.map(sq)) / errors.length) : null
}

const models = {
  bounce: (data) => ballistic(data, true),
  projectile: (data) => ballistic(data, false),
  pendulum: (data) => oscillator(data, true),
  spring: (data) => oscillator(data, false),
}

/**
 * Estimate motion on t <= cutoff only. All coordinates and residuals are px.
 * Relative time in seconds starts at the first input timestamp.
 */
export function fitMotion(points, { model = 'auto', ppm = null, floorY, cutoff } = {}) {
  if (!Array.isArray(points) || !points.length) throw Error('Track some points first.')
  if (ppm != null && !(Number.isFinite(ppm) && ppm > 0))
    throw Error('Pixels per metre must be positive.')
  if (model !== 'auto' && !Object.hasOwn(models, model)) throw Error('Unknown motion model.')
  cutoff ??= points.at(-1)?.t
  finite(cutoff)
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (!p || ![p.t, p.x, p.y].every(Number.isFinite)) throw Error('Each point needs finite t, x and y.')
    if (i && p.t <= points[i - 1].t) throw Error('Point times must be strictly increasing.')
  }
  const train = points.filter((p) => p.t <= cutoff)
  if (train.length < 4) throw Error('Use at least four training points before the cutoff.')
  const test = points.slice(train.length)
  const t0 = train[0].t
  const data = {
    t0,
    scale: ppm ?? 1,
    floorY,
    t: train.map((p) => p.t - t0),
    x: train.map((p) => p.x),
    y: train.map((p) => p.y),
  }
  let fit
  const warnings = []
  if (model !== 'auto') fit = models[model](data)
  else {
    let best = Infinity
    const n = train.length
    // Penalize extra parameters. Discard a small upper tail of tracking
    // mistakes for ranking only. Both published RMSEs include every point.
    for (const [key, count] of Object.entries({ projectile: 5, bounce: 6, pendulum: 7, spring: 6 })) {
      try {
        const candidate = models[key](data)
        const errors = residuals(train, candidate)
          .sort((a, b) => a - b)
          .slice(0, Math.ceil(n * 0.95))
        const score = n * Math.log(Math.max(1e-8, sq(rms(errors)))) + count * Math.log(n)
        if (score < best) {
          best = score
          fit = candidate
        }
      } catch {
        // Missing contact line or inadequate movement for this candidate.
      }
    }
    if (!fit) throw Error('No supported motion detected. Verify tracking, floor and cutoff.')
  }
  const trainingErrors = residuals(train, fit)
  const trainRMSE = rms(trainingErrors)
  const testRMSE = rms(residuals(test, fit))
  if (ppm == null) warnings.push('No length calibration. Distances and acceleration are in pixel units.')
  if (!test.length) warnings.push('No held-out frames. Prediction accuracy is untested.')
  if (fit.params.period && fit.params.period > data.t.at(-1))
    warnings.push('Less than one cycle observed. Period and damping may be unreliable.')
  if (fit.ci.g && fit.ci.g[0] <= 0) warnings.push('Acceleration is poorly constrained.')
  if (fit.model === 'pendulum') warnings.push('Pendulum uses a small-angle approximation.')
  const extent = Math.hypot(...[data.x, data.y].map((arr) => quantile(arr, 0.95) - quantile(arr, 0.05)))
  if (trainRMSE > Math.max(2, 0.05 * extent))
    warnings.push('Large training residual. Check outliers, camera perspective and model choice.')
  return {
    ...fit,
    units: ppm == null ? 'px' : 'm',
    trainRMSE,
    testRMSE,
    trainCount: train.length,
    testCount: test.length,
    warnings,
  }
}
