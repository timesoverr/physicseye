# A reproducible ball-tracking experiment

This fixture starts with a known trajectory, draws a textured calibration wall and a shaded orange ball, then compresses the frames to VP9 in a WebM container. The clip is entirely synthetic. It contains no recorded footage, personal files or audio.

## Run it locally

From the repository root, with Node.js and FFmpeg on your path, run the following command. FFmpeg needs the `libvpx-vp9` encoder.

```sh
node scripts/sample.mjs --verify
```

This command regenerates and replaces `dist/marker.webm` and `dist/marker-truth.csv`. Omit `--verify` to generate only. No package installation hook runs the script. It requires no network connection.

## Use the clip

1. Load `marker.webm` as a local video. At the first frame the orange ball is near the upper left. Its center is **(105, 142) px** and its radius is **17 px**.
2. Use the full clip at **30 samples/s**. Each 1 m span between labeled ruler ticks covers **140 px**. The distance between the 1 m and 3 m marks is 280 px.
3. Select the bounce model. Place the center-contact line at **y = 439 px**. The painted floor starts at y = 456 px. A ball touching the floor has its center one radius above it.
4. Set the training cutoff to **2.15 s** if the control permits. This gives 65 training samples and 43 held-out samples on the reference clock. Two collisions occur during training. The next three fall in the test interval.
5. Compare the fitted gravity and restitution against the table below. Use the CSV to inspect the true center at each sample time. Fitting the CSV alone skips the entire video processing step.

| Quantity | Reference |
| --- | ---: |
| Source | 960 × 540, 108 frames at 30 Hz |
| Initial horizontal velocity | +200 px/s |
| Initial vertical velocity, image y downward | −190 px/s |
| Radius | 17 px |
| Scale | 140 px/m |
| Gravity | 9.81 m/s² |
| Normal coefficient of restitution | 0.74 |
| First two impact times | 0.81039 s, 1.80501 s |
| Next three impact times | 2.54103 s, 3.08569 s, 3.48873 s |

The analytic model has constant horizontal velocity, constant gravity, instantaneous impacts and no drag. The ball rebounds between sampled frames. Even an ideal tracker will generally observe a maximum y smaller than 439 px. The floor geometry provides a better calibration reference than that maximum.

## What the check measures

The verifier streams the compressed clip through FFmpeg and processes decoded pixels in display order. It initializes the tracker with only the first click and radius. The fit uses measured coordinates from the training interval, the known scale and the contact line. Reference coordinates are used separately to check centroid error.

One reference run using FFmpeg 9.0.2 on Windows yielded these values.

| Metric | Measured | Acceptance limit |
| --- | ---: | ---: |
| Observed frames | 108 / 108 | All |
| Centroid RMSE over the full clip | 0.154 px | Below 1 px |
| Largest centroid error | 0.324 px | Below 2 px |
| Estimated gravity | 9.8110 m/s² | Absolute error below 0.1 m/s² |
| Estimated restitution | 0.74009 | Absolute error below 0.01 |
| Held-out model RMSE against tracked centers | 0.164 px | Below 4 px |

Encoding and decoding vary across FFmpeg builds. The trajectory uses exact sample times `i/30` for frames 0 through 107. WebM uses integer milliseconds here, so the generator rounds presentation timestamps down by less than 1 ms. Some tools show 3.599 s for the nominal 3.6 s clip. Browser seeking and color conversion can produce different measurements from sequential FFmpeg decoding. A real camera also adds perspective, exposure, timing and measurement uncertainties absent from this fixture. See the [tracking guide](tracking.md) before interpreting video measurements.
