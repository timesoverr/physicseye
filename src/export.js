/**
 * Offline, deterministic exports. No filename, file handle, frame buffer or
 * UI state is serialized. Measurements remain data, never executable markup.
 */
const models = {
  bounce: [
    'Bouncing ball',
    'Each impact reverses vertical velocity. Gravity and the coefficient of restitution stay constant.',
  ],
  projectile: ['Projectile', 'Constant acceleration, no air resistance and no impacts.'],
  pendulum: [
    'Pendulum',
    'Damped horizontal oscillation with a quadratic arc approximation. Suitable for small swings.',
  ],
  spring: ['Spring', 'Vertical damped oscillation about a fixed equilibrium.'],
}
const variables = {
  g: ['Gravity', 'g', 'u/s²'],
  e: ['Restitution', 'e', ''],
  vx: ['Initial x velocity', 'vₓ', 'u/s'],
  vy: ['Initial y velocity ↑', 'vᵧ', 'u/s'],
  period: ['Period', 'T', 's'],
  damping: ['Damping rate', 'λ', 's⁻¹'],
  amplitude: ['Initial envelope', 'A', 'u'],
}
const entries = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => Number.isFinite(obj?.[k])).map((k) => [k, obj[k]]))

function snapshot({ source, width, height, points, options, fit, benchmark }) {
  if (typeof fit.model !== 'string' || !Object.hasOwn(models, fit.model))
    throw new Error('Unknown fitted model')
  if (!['px', 'm'].includes(fit.units)) throw new Error('Invalid measurement units')
  if (fit.units === 'm' && (!Number.isFinite(options.ppm) || options.ppm <= 0))
    throw new Error('A calibrated run needs a positive pixels-per-metre scale')
  if (fit.model === 'bounce' && !Number.isFinite(options.floorY))
    throw new Error('A bounce replay requires the center contact line')
  if (!points.length || ![width, height, options.cutoff].every(Number.isFinite))
    throw new Error('Missing samples, image size or split time')

  const keys = Object.keys(variables)
  const ci = {}
  for (const k of keys) {
    const pair = fit.ci?.[k]
    if (Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)) ci[k] = pair
  }
  const params = entries(fit.params, keys)
  const initial = entries(fit.initial, ['t0', 'x0', 'y0', 'center', 'cos', 'sin', 'other', 'bend'])
  const metrics = {
    train: { count: 0, rmse_px: null, max_px: null },
    test: { count: 0, rmse_px: null, max_px: null },
  }
  const sum = { train: 0, test: 0 }
  let last = -Infinity
  const observations = points.map(({ t, x, y, confidence }) => {
    if (![t, x, y].every(Number.isFinite) || t <= last)
      throw new Error('Expected finite observations with increasing timestamps')
    last = t
    const { x: px, y: py } = fit.predict(t)
    const dx = x - px,
      dy = y - py
    const error = Math.hypot(dx, dy)
    const split = t <= options.cutoff ? 'train' : 'test'
    const bucket = metrics[split]
    sum[split] += error ** 2
    if (!Number.isFinite(sum[split])) throw new Error('Non-finite prediction or residual')
    bucket.count++
    bucket.max_px = Math.max(error, bucket.max_px ?? 0)
    return {
      t,
      x,
      y,
      confidence: Number.isFinite(confidence) ? confidence : null,
      split,
      predicted_x: px,
      predicted_y: py,
      residual_x: dx,
      residual_y: dy,
      error_px: error,
    }
  })
  for (const [k, group] of Object.entries(metrics)) {
    if (group.count) group.rmse_px = Math.sqrt(sum[k] / group.count)
  }
  return {
    schema: 'physicseye.run.v1',
    title: models[fit.model][0],
    source: benchmark ? 'benchmark' : ['video', 'demo', 'csv'].includes(source) ? source : 'samples',
    width,
    height,
    coordinates: 't in seconds, x right and y down in pixels',
    options: {
      model: options.model === 'auto' ? 'auto' : fit.model,
      ppm: fit.units === 'm' ? options.ppm : null,
      floorY: fit.model === 'bounce' ? options.floorY : null,
      cutoff: options.cutoff,
    },
    fit: {
      model: fit.model,
      units: fit.units,
      params,
      ci,
      initial,
      warnings: (fit.warnings || []).map(String),
    },
    metrics,
    points: observations,
  }
}

function csv({ points }) {
  const keys = Object.keys(points[0])
  return (
    keys.join(',') + '\r\n' + points.map((p) => keys.map((k) => p[k]).join(',')).join('\r\n') + '\r\n'
  )
}

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
const fmt = (n, digits = 3) => {
  if (!Number.isFinite(n)) return '—'
  if (Math.abs(n) >= 1e5 || (n && Math.abs(n) < 10 ** -digits)) return n.toExponential(2)
  return Number(n.toFixed(digits)).toString()
}
const xy = (x, y) => `${x.toFixed(2)},${y.toFixed(2)}`
const text = (x, y, label, anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}">${label}</text>`

/** Keep sparse runs legible and bound the number of SVG points for long clips.
 * In each time bin include both extremes so a brief miss stays visible. */
function simplify(values, bins = 420) {
  if (values.length <= bins * 2) return values
  const out = [values[0]]
  for (let i = 0; i < bins; i++) {
    let low = Math.floor((i * values.length) / bins),
      high = low
    const end = Math.floor(((i + 1) * values.length) / bins)
    for (let j = low; j < end; j++) {
      if (values[j][1] < values[low][1]) low = j
      if (values[j][1] > values[high][1]) high = j
    }
    out.push(values[Math.min(low, high)], values[Math.max(low, high)])
  }
  out.push(values.at(-1))
  return out
}

// Graph versus time so the cut and the error graph share the same x axis.
function chart({ points, options, fit }) {
  const axis = fit.model === 'pendulum' ? 'x' : 'y'
  const first = points[0].t,
    dt = points.at(-1).t - first || 1
  const tx = (t) => 58 + (664 * (t - first)) / dt
  const split = Math.max(58, Math.min(722, tx(options.cutoff)))
  let lo = Infinity,
    hi = -Infinity,
    peak = 0
  const pred = 'predicted_' + axis
  for (const p of points) {
    lo = Math.min(lo, p[axis], p[pred])
    hi = Math.max(hi, p[axis], p[pred])
    peak = Math.max(peak, p.error_px)
  }
  if (hi === lo) {
    hi += 1
    lo -= 1
  }
  const pos = (y) => 20 + (107 * (axis === 'y' ? y - lo : hi - y)) / (hi - lo)
  const err = (e) => 225 - (48 * e) / (peak || 1)
  const path = (key, fy) =>
    simplify(points.map((p) => [tx(p.t), fy(p[key])]))
      .map(([x, y]) => xy(x, y))
      .join(' ')
  let grid = ''
  for (let i = 0; i <= 5; i++) {
    const t = first + (i * dt) / 5,
      x = tx(t)
    grid += `<path d="M${x} 10V225" stroke="#dde6ea"/>` + text(x, 244, fmt(t) + ' s')
  }
  for (let i = 0; i <= 2; i++) {
    const value = lo + ((hi - lo) * i) / 2,
      y = pos(value)
    grid +=
      `<path d="M58 ${y}H722" stroke="#d6e1e6" stroke-dasharray="3 3"/>` +
      text(49, y + 4, fmt(value, 1), 'end')
  }
  return `<svg role="img" aria-label="${axis}-coordinate and position error over time" viewBox="0 0 754 250">
    <rect x="58" y="10" width="664" height="215" fill="#f5f9fb"/>
    <rect x="${split}" y="10" width="${722 - split}" height="215" fill="#fff3e4"/>
    ${grid}
    <path d="M58 225H722 M58 177H722" stroke="#d6e1e6"/>
    <polyline points="${path(axis, pos)}" fill="none" stroke="#008374" stroke-width="3.2"/>
    <polyline points="${path(pred, pos)}" fill="none" stroke="#142f4c" stroke-width="1.8" stroke-dasharray="5 3"/>
    <polygon points="58,225 ${path('error_px', err)} 722,225" fill="#f9d9b6"/>
    <polyline points="${path('error_px', err)}" fill="none" stroke="#ac4b16" stroke-width="1.6"/>
    ${text(49, 181, fmt(peak || 1, 2), 'end') + text(49, 228, '0', 'end')}
    <path d="M${split} 10V225" stroke="#ac4b16" stroke-dasharray="3 4"/>
    <rect x="58" y="139" width="664" height="30" fill="white"/>
    ${text(58, 158, '2D POSITION ERROR  /  PX', 'start')}
    ${text(722, 158, `Cutoff  ${fmt(options.cutoff)} s`, 'end')}
  </svg>`
}

const style = `
@page{size:A4;margin:12mm}
*{box-sizing:border-box}
body{margin:0;background:#e8eff2;color:#192f46;font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
main{max-width:880px;margin:4vh auto;background:white;padding:42px 48px;box-shadow:0 5px 32px #18354e12}
header,footer,.row{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 16px}
header,footer,.metrics,.charthead{border-bottom:1px solid #b7cbd4}
header{padding:0 0 12px;align-items:center}
b{color:#08685e}small,footer{font-size:12px;color:#42576a}
strong{font-weight:670}.num,td,.metric,.formula{font-variant-numeric:tabular-nums}
.logo{font-size:20px;letter-spacing:-.8px;font-weight:750}
.logo span{color:#007a6a}
.tag,h2{font-size:11px;letter-spacing:1.4px;font-weight:700;text-transform:uppercase}
.tag{color:#006b5e}
h1{margin:18px 0 1px;font-size:35px;line-height:1.16;letter-spacing:-1px}
h2{margin:0}
p{margin:5px 0;color:#344a60}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);margin:18px 0;padding:14px 0;border-top:2px solid #19394c}
.metrics section+section{padding-left:17px;border-left:1px solid #d6e3e8}
.metric{font-size:27px;font-weight:650;letter-spacing:-.5px;display:block}
.metric~small{display:block}
.charthead{padding-bottom:7px}
svg{display:block;width:100%;font:12px system-ui,sans-serif;fill:#41576a}
.ochre{color:#9e430b}
figure{margin:0}
table{border-collapse:collapse;width:100%;margin:8px 0 12px;text-align:left;font-size:13px}
th,td{padding:6px 8px;border-bottom:1px solid #dce6e9}
th{background:#edf4f6;color:#34495d;font-size:12px;font-weight:600}
td:nth-child(2){font-weight:670}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:16px;border-top:1px solid #b7cbd4;padding-top:13px}
.pair p,aside,footer{font-size:13px}
.formula{font:13px/1.6 ui-monospace,Consolas,monospace;color:#0b605b}
aside{background:#fff5e9;color:#69370b;padding:10px 14px;margin-top:10px}
footer{border-top:1px solid #b7cbd4;border-bottom:0;margin-top:14px;padding-top:9px;font-size:11px}
@media screen and (max-width:630px){
  main{padding:18px;margin:0}.pair{grid-template-columns:1fr;gap:13px}
  .metrics{grid-template-columns:1fr 1fr;gap:10px}
  .metrics section+section{padding:0;border:0}
  .metric{font-size:22px}th,td{padding:5px 2px;font-size:12px}
}
@media print{
  body{background:white}main{margin:0;max-width:none;padding:0;box-shadow:none}
  body,.pair p,aside{font-size:9pt}h1{font-size:23pt}
  figure,section,tr,aside{break-inside:avoid}
  *{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}`

function mechanism(model) {
  if (model === 'bounce' || model === 'projectile') {
    return (
      'x = x₀ + S vₓ τ<br>y = y₀ + S (½ g τ² − vᵧ τ)' +
      (model === 'bounce' ? '<br>vᵧ(after) = −e vᵧ(before)' : '')
    )
  }
  return (
    'q = exp(−λτ) [a cos ωτ + b sin ωτ]<br>ω = 2π/T<br>' +
    (model === 'spring' ? 'y = c + q &nbsp; x = x₀' : 'x = c + q &nbsp; y = y₀ + k q²')
  )
}

function report(run) {
  const {
    title,
    source,
    options,
    points,
    fit,
    metrics: { train, test },
  } = run
  const origin = {
    video: 'Video tracking',
    demo: 'Synthetic demo',
    benchmark: 'Synthetic video benchmark',
    csv: 'CSV observations',
    samples: 'Samples',
  }[source]
  const time = (p) => fmt(p.t) + ' s'
  const score = (n) => (n == null ? '—' : fmt(n, 2) + ' px')
  const label = fit.model === 'pendulum' ? 'X coordinate' : 'Y coordinate'
  const rows = Object.entries(fit.params)
    .map(([key, value]) => {
      const [name, symbol, unit] = variables[key],
        ci = fit.ci[key]
      return `<tr><td>${name} &nbsp; <b>${symbol}</b></td><td>${fmt(value, 4)}</td>
      <td>${ci ? ci.map((n) => fmt(n, 4)).join(' to ') : '—'}</td><td>${unit.replace('u', fit.units) || '1'}</td></tr>`
    })
    .join('')
  const alerts = [...fit.warnings]
  if (source === 'demo' || source === 'benchmark')
    alerts.push(
      'This synthetic trace demonstrates the method. It provides no evidence of real-world precision.',
    )
  if (!test.count && !alerts.some((a) => a.includes('No held-out')))
    alerts.push('No observations were held out. Prediction accuracy is unknown.')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>PhysicsEye · ${title} · Lab report</title><style>${style}</style></head>
<body><main>
<header><div class="logo">Physics<span>Eye</span></div><span class="tag">Motion analysis &nbsp; / &nbsp; ${origin}</span></header>
<div class="row"><h1>${title}</h1><small>${run.width} × ${run.height} px &nbsp; · &nbsp; ${points.length} samples</small></div>
<p class="num">${time(points[0])} – ${time(points.at(-1))} &nbsp; · &nbsp; ${options.model === 'auto' ? 'Automatic model selection' : 'Fixed model'} &nbsp; · &nbsp; Fit through ${fmt(options.cutoff)} s</p>
<div class="metrics">
<section><h2>Fit RMSE</h2><span class="metric">${score(train.rmse_px)}</span><small>${train.count} fitting samples</small></section>
<section><h2>Holdout RMSE</h2><span class="metric ochre">${score(test.rmse_px)}</span><small>${test.count} unseen samples</small></section>
<section><h2>Peak holdout error</h2><span class="metric">${score(test.max_px)}</span><small>${test.count ? 'Forecast to ' + time(points.at(-1)) : 'No holdout'}</small></section>
</div>
<figure><div class="row charthead"><h2>${label} &nbsp; / &nbsp; px</h2>
<small><b>━ Observed</b> &nbsp; ┄ Model &nbsp; <strong class="ochre">▨ Holdout</strong></small></div>
${chart(run)}
<figcaption><small>RMSE is the square root of the mean squared 2D distance. Each sampled position has equal weight.</small></figcaption></figure>
<div class="pair"><section><h2>Model</h2>
<p class="formula">${mechanism(fit.model)}</p>
<p>${models[fit.model][1]}</p></section>
<section><h2>Calibration</h2>
<p>${
    fit.units === 'm'
      ? `Scale &nbsp; <b>${fmt(options.ppm)} px/m</b>. Length estimates assume motion in a single plane at this scale.`
      : 'No metric scale. Lengths and their derivatives use pixels.'
  }
${fit.model === 'bounce' ? `Center at contact &nbsp; <b>${fmt(options.floorY)} px</b>.` : ''}</p>
<p>Image axes point right and down. τ measures seconds from each segment’s start.${Object.hasOwn(fit.params, 'vy') ? ' S is the scale in px/m, or 1 without calibration. Positive vᵧ points up.' : ''}</p></section></div>
<table><thead><tr><th>Parameter</th><th>Estimate</th><th>Approx. 95% interval</th><th>Unit</th></tr></thead><tbody>${rows}</tbody></table>
<small>Intervals use a local linear approximation. They exclude scale, perspective and model bias. A dash means unavailable.</small>
${alerts.length ? `<aside>${alerts.map((a) => esc(a)).join('<br>')}</aside>` : ''}
<footer><span>PhysicsEye &nbsp; / &nbsp; Offline lab report</span><span>Fitted model only · No video frames included</span></footer>
</main></body></html>`
}

function python(run) {
  if (!Number.isFinite(run.fit.initial.t0)) throw new Error('Replay requires the fitted initial state')
  // Exclude warnings and any free text from the Python data cell.
  const data = {
    model: run.fit.model,
    initial: run.fit.initial,
    params: run.fit.params,
    ppm: run.options.ppm,
    contact: run.options.floorY,
    cutoff: run.options.cutoff,
    samples: run.points.map((p) => [p.t, p.x, p.y, p.predicted_x, p.predicted_y]),
  }
  return `# %% PhysicsEye | ${run.title} | ${run.source}
# Python 3.8+. Run normally to verify predictions, or add --plot for a figure.
# Measurements use (time in seconds, x and y in pixels), with y down.
# The original fitted parameters are held fixed. No video file is needed.
import json
import math
import sys

DATA = json.loads('''${JSON.stringify(data).replace('[[', '[\n  [').replaceAll('],[', '],\n  [').replace(']]', ']\n]')}''')
FIT = DATA["params"]
STATE = DATA["initial"]


# %% Equations of motion
def predict(t, params=None):
    """Position in image pixels, with optional overrides in fitted units."""
    p = {**FIT, **(params or {})}
    dt = t - STATE["t0"]
    if DATA["model"] in ("spring", "pendulum"):
        angle = math.tau * dt / p["period"]
        q = math.exp(-p["damping"] * dt) * (
            STATE["cos"] * math.cos(angle) + STATE["sin"] * math.sin(angle)
        )
        main = STATE["center"] + q
        other = STATE["other"] + STATE["bend"] * q * q
        return (main, other) if DATA["model"] == "pendulum" else (other, main)

    scale = DATA["ppm"] or 1
    g, vy = p["g"] * scale, p["vy"] * scale
    x = STATE["x0"] + p["vx"] * scale * dt
    y = STATE["y0"] - vy * dt + 0.5 * g * dt * dt
    if DATA["model"] == "projectile":
        return x, y

    floor = DATA["contact"]
    e = p["e"]
    height = max(0, floor - STATE["y0"])
    a = math.hypot(vy, math.sqrt(2 * g * height)) / g
    hit = 2 * height / (a * g - vy) if vy < 0 else a + vy / g
    after = dt - hit
    if after <= 0:
        return x, floor + g * after * (a + 0.5 * after)
    span = 2 * a * e
    if span == 0:
        return x, floor
    if e == 1:
        phase = after % span
    else:
        fraction = after * (1 - e) / span
        if fraction >= 1:
            return x, floor
        jumps = math.floor(math.log1p(-fraction) / math.log(e))
        log_shrink = jumps * math.log(e)
        phase = after + span * math.expm1(log_shrink) / (1 - e)
        span *= math.exp(log_shrink)
    return x, floor - max(0, 0.5 * g * phase * (span - phase))


# %% Independent replay and error calculation
def verify():
    groups = {"train": [], "test": []}
    delta = 0
    for t, x, y, ref_x, ref_y in DATA["samples"]:
        xp, yp = predict(t)
        distance = math.hypot(x - xp, y - yp)
        delta = max(delta, math.hypot(xp - ref_x, yp - ref_y))
        groups["train" if t <= DATA["cutoff"] else "test"].append(distance)
    for name, values in groups.items():
        if not values:
            print(name, "no samples")
            continue
        rmse = math.sqrt(math.fsum(d * d for d in values) / len(values))
        print(f"{name}  n={len(values)}  RMSE={rmse:.6f} px  max={max(values):.6f} px")
    print(f"Max deviation from exported predictions  {delta:.6g} px")
    if delta > 1e-5:
        raise ValueError("Replayed positions differ from the exported fit")


# %% Optional visualization
def plot():
    import matplotlib.pyplot as plt
    t, x, y, _, _ = zip(*DATA["samples"])
    px, py = zip(*(predict(s) for s in t))
    fig, axes = plt.subplots(2, 1, sharex=True)
    for ax, obs, model, label in zip(axes, (x, y), (px, py), ("x", "y")):
        ax.plot(t, obs, ".", label="Observed", color="#008374")
        ax.plot(t, model, "--", label="Model", color="#142f4c")
        ax.set_ylabel(label + " (px)")
        if DATA["cutoff"] < t[-1]:
            ax.axvspan(DATA["cutoff"], t[-1], color="#ef9737", alpha=0.15)
    axes[0].legend()
    axes[1].invert_yaxis()
    axes[1].set_xlabel("Time (s)")
    fig.tight_layout()
    plt.show()


if __name__ == "__main__":
    verify()
    if "--plot" in sys.argv:
        plot()
`
}

export function exportRun(kind, run) {
  const data = snapshot(run)
  switch (kind) {
    case 'json':
      return JSON.stringify(data, null, 2) + '\n'
    case 'csv':
      return csv(data)
    case 'html':
      return report(data)
    case 'python':
      return python(data)
    default:
      throw new Error('Unknown export format')
  }
}
