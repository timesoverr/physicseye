# PhysicsEye

**Can the first part of a video predict the rest?** Track one object, fit a motion model and test it on the frames you kept aside. Everything runs in your browser.

[**Open the lab**](https://timesoverr.github.io/physicseye/) · [Download the offline HTML](https://github.com/timesoverr/physicseye/releases/latest/download/PhysicsEye.html) · [简体中文](README.zh-CN.md) · [Real recording and benchmark](docs/validation.md) · [Continuous integration](https://github.com/timesoverr/physicseye/actions)

![A ball in the lab. The fit uses the first 2.45 seconds. The dashed amber curve forecasts the remaining bounces.](docs/lab.png)

## A one-minute experiment

1. Open **Bouncing ball** at the top left and choose **Video benchmark** in the release build. Watch the browser track an actual encoded, synthetic video from a single marked position.
2. Look for a fit near **9.81 m/s²** and **0.740** restitution. The first 65 samples estimate the parameters. The next 43 check the prediction. Click an amber impact time to jump to the next predicted collision.
3. Move the fit boundary earlier. Watch what happens when the model has never seen a bounce. Choose **Error** to see where its forecast starts to drift.
4. In **3D sandbox**, select **Mars**, drag to rotate and compare the new flight with the observed path. The sandbox displays a physical plane in perspective. It assumes the depth of the motion is fixed.
5. Export a printable report or a Python reproduction. The original fitted parameters remain intact while you explore alternate gravity or damping.

![The Mars gravity scenario with the measured path preserved for comparison](docs/sandbox.png)

## Bring your own data

- **Video** — Record a short, fixed side view. Use a distinct, round marker against a contrasting background. Set the sample rate to match the constant frame rate. Choose the start and end, click the marker center in the first frame and set its radius in pixels. Click **Track motion**. Browser codec support determines which videos will open.
- **Scale** — Enter pixels per metre or measure a known length between two points in the plane of motion. Leave it blank to stay in pixel units. A bounce also needs the **center of the ball at contact**. If the surface is at y = 456 px and the radius is 17 px, use 439 px.
- **CSV** — Drop 12 to 10,000 ordered rows with the header `t,x,y`. Use seconds and image pixels, with right and down positive. The first three columns of an exported CSV can be reimported. The calibration must be supplied again.
- **Controls** — The arrow keys step through samples. Space plays and pauses when the workspace has focus. Scrub the timeline or drag on the chart. The language switch supports English and Simplified Chinese.

## What the numbers mean

| Model | Estimates | Watch out for |
|---|---|---|
| Projectile | Gravity and launch velocity | End the clip before the first impact |
| Bouncing ball | Gravity, restitution and launch velocity | Include a clear rebound and calibrate the contact line |
| Pendulum | Period, damping and horizontal amplitude | A small-angle model approximates the arc |
| Damped spring | Period, damping and vertical amplitude | Film several cycles of vertical motion |

Auto mode compares candidates on the fit window. Holdout RMSE is the square root of the mean squared **2D pixel distance** between each later measurement and its prediction. It includes tracking error. Scale, contact-line and timing errors can exceed the local uncertainty intervals.

Our synthetic video had subpixel prediction error. On a real educational recording, one multi-bounce run missed a frame and reached **17.42 px** holdout RMSE. [Read the full procedure and failure modes](docs/validation.md).

## Build from source

Use Node.js 22 or 24 with npm. The browser app has no runtime package or CDN dependencies.

```sh
npm ci
npm test
npm run build
```

Open `dist/PhysicsEye.html` directly. This lightweight build includes four generated scenes. To include the compressed video benchmark, install FFmpeg with libvpx-vp9 and use the release build command below. Browser tests use Edge on Windows or Playwright Chromium on Linux.

```sh
node build.mjs --sample
# On Linux, install the browser for tests
npx playwright-core install --with-deps chromium --only-shell
npm run test:browser
```

The built app works from disk. There is no account, upload endpoint, telemetry or model download. The only persisted preference is the selected interface language. Opening a hosted page contacts its host. For offline work use the HTML download. Review exported coordinates before sharing.

[Motion model and JS API](docs/physics.md) · [Tracker](docs/tracking.md) · [Sample generator](docs/sample.md) · [Export schema](docs/exports.md)

Contributions are welcome. A small synthetic clip, an expected trajectory and a test that exposes a tracking or modeling failure make an excellent issue or pull request. Please leave personal recordings out of public reports.

MIT licensed.
