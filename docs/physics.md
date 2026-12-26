# Motion models and validation

## Measure before fitting

Use a fixed camera looking perpendicular to the motion plane. A calibration ruler must be in the same plane. Use the **centre of the object at contact** as the bounce floor line. If the object is a ball with a 20 px radius, put this line 20 px above the surface. A floor error biases both gravity and restitution. Perspective, timing errors, slow-motion video playback, lens distortion and camera motion can dominate the statistical uncertainty.

Points use seconds and original image pixels, with x right and y down. Each observation needs a strictly increasing timestamp. Missing frames are fine if the retained timestamps represent actual elapsed times. A positive pixels-per-metre scale converts fitted lengths to metres. Without calibration the fit stays in pixels. Gravity in pixels per second squared cannot establish gravity in SI units.

## API

```js
import { fitMotion } from './src/physics.js'

const fit = fitMotion(points, {
  model: 'bounce',
  ppm: 180,
  floorY: 541,
  cutoff: 2.45
})
const forecast = fit.predict(3.0)
const experiment = fit.predict(3.0, { g: 1.62, e: 0.55 })
```

- Supply `points` as `[{ t, x, y }, ...]`. All values must be finite. Set `ppm: null` to work in pixels.
- `model` accepts `auto`, `bounce`, `projectile`, `pendulum` and `spring`. A bounce needs `floorY`.
- Samples at or before `cutoff` train the model. If omitted, all samples train it. Later observations only score the forecast. Fix the calibration line, cutoff and model choice before looking at the test segment. If you use that segment to tune parameters, its error becomes exploratory. Use an independent clip for a new test.
- `predict(t, overrides)` takes an absolute time in seconds and returns a position in original pixels. Changing parameters does not refit or alter the stored metrics.
- `initial` holds the fitted state at `t0`, the first available time. `params` uses the selected length units, `m` or `px`, and seconds. `trainRMSE` and `testRMSE` are always in pixels. A missing test set gives `testRMSE: null`.
- `ci` contains approximate 95% intervals where local uncertainty could be estimated. Read `warnings` before interpreting results.

## Translation and impacts

Write `s = ppm` or 1 without calibration, and `u = t - initial.t0`. Positive launch velocity `vy` points **up**. Gravity `g` is the positive magnitude of downward acceleration. In free flight

```text
x = x0 + s vx u
y = y0 - s vy u + s g u² / 2
```

The model neglects drag and spin. In the bounce model the floor is stationary and level. Velocity in x stays constant through impact. Each collision reverses the vertical velocity and multiplies its magnitude by a constant coefficient of restitution `0 ≤ e ≤ 1`.

Let `h0 = (floorY - y0) / s` and `a = sqrt(vy² + 2 g h0) / g`. The first impact occurs at `u = a + vy/g`. Subsequent flights last `2 a e`, `2 a e²`, and so on. The solver sums these intervals as a geometric series. When `e < 1`, the ball reaches vertical rest after an additional `2 a e / (1 - e)` seconds. Horizontal motion still continues in this idealization.

The solver estimates continuous contact times between frames. It finds candidate height minima near the supplied floor, fits the pre-impact parabola, scans restitution, then jointly refines the contact time, impact speed divided by gravity, restitution and gravity. Provide at least four frames before the first impact and a clear rebound, ideally two full rebounds. A short or undersampled rebound can confound contact position, gravity and restitution. The solver declines to fit a bounce if it cannot find a measurable rebound. To simulate an inelastic collision, set `e: 0` on an already fitted bounce.

## Oscillators

For `period = T` in seconds and damping rate `damping = d` in inverse seconds, define the displacement in pixels using the coefficients in `initial`.

```text
q = exp(-d u) [cos × cos(2π u / T) + sin × sin(2π u / T)]
main = center + q
secondary = other + bend × q²
```

Here the leading `cos` and `sin` factors are signed fitted coefficients in pixels. `amplitude` is the initial envelope magnitude in selected length units. A spring uses y as its main axis and constant x. A pendulum uses x as its main axis and approximates its projected arc by a downward-curved quadratic in image coordinates. This works for small swings viewed side-on. The oscillation alone does not identify both gravity and pendulum length, or both spring stiffness and mass.

A frequency scan covers roughly 0.6 to 64 cycles per training segment, limited by sample count. Joint nonlinear fitting refines the frequency, damping, phase, amplitude and centre. Record several cycles with many samples per cycle to avoid aliasing and poorly constrained damping.

## Validation and limitations

A robust iteratively reweighted least-squares fit limits the influence of isolated tracking errors. Nonlinear fits use damped local steps. Automatic model selection ranks valid fits using `n log(MSE) + k log(n)` on the training segment. Here `n` counts training points and `k` counts fitted parameters. The ranking clips the upper 5% of residuals by trimming that tail and floors MSE at 10⁻⁸ px². It is a heuristic. A short arc may fit multiple physical systems, and the lowest score cannot establish the true cause of motion.

Displayed RMSE includes **all** supplied points in each split, including outliers. It equals the square root of the mean squared two-dimensional pixel distance. It does not penalize missing detections. Compare sample counts alongside the error.

Approximate intervals use a normal approximation, the local weighted Jacobian and residual variance. Intervals may be absent for singular fits or parameters at constraints. They assume a correctly specified model with roughly independent errors and fixed calibration. They do not cover systematic errors in camera geometry, ground location, clock, tracking, model selection, or parameter overrides. Narrow intervals can coexist with inaccurate predictions.

## Reproducible checks

Run `node --test tests/physics.test.js` from the repository root. The tests include an independently stepped impact simulator, irregular sampling, outliers, changed future observations, both oscillators and the zero- and unit-restitution limits. These are controlled synthetic checks. Validate a camera setup separately against measurements before relying on its results.
