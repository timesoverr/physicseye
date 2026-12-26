# What has been tested

Two different questions matter. Can a tracker follow a ball in compressed video? Can a fitted motion law predict later frames? A small error on one question does not settle the other.

## Controlled video

Use the experiment menu in the [release build](https://timesoverr.github.io/physicseye/) and choose **Video benchmark**. The embedded VP9 clip is rendered from known equations with a fixed camera. The clip contains 108 frames at 30 Hz. The browser decodes the video and locates the marker from pixels. Only the initial selection and calibration are supplied. The first 65 observations up to 2.15 s fit the model. The last 43 score its forecast.

| Measurement | Reference | Edge, browser seeks | FFmpeg, sequential decode |
|---|---:|---:|---:|
| Accepted positions | 108 | 108 | 108 |
| Gravity (m/s²) | 9.810 | 9.813 | 9.811 |
| Normal restitution | 0.740 | 0.740 | 0.740 |
| Forecast RMSE against tracked held-out points (px) | — | 0.070 | 0.164 |

These are runs on one Windows machine. Both measurement and prediction are unusually easy in this fixture. The generator and fit share a physical assumption, motion with a constant acceleration and an instantaneous collision law. FFmpeg and the browser can round pixel colors differently. See the [generator and thresholds](sample.md).

## A real recording

We checked Loo Kang Wee's [Tracker Video Analysis: Bouncing Ball](https://www.compadre.org/Portal/items/detail.cfm?ID=11705), 2012, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). [StapsUp](https://stapsup.fr/terrain/experiences/rebond) provides the unmodified clip and a CSV export of the manual Tracker measurements. Their [provenance record](https://stapsup.fr/pedagogie/experiences/rebond/provenance.json) specifies a scale of 161.14298662488878 px/m and 25 frames/s. The clip and annotations are not bundled. Results below are computed with PhysicsEye.

### First flight

1. Download the [video](https://stapsup.fr/pedagogie/experiences/rebond/rebond-loo-kang-wee.mp4) and [annotations](https://stapsup.fr/pedagogie/experiences/rebond/positions-rebond.csv) from StapsUp.
2. Open the video locally. Use Projectile, the scale above, start 0, end 0.64 s exclusive, 25 samples/s and a marker radius of 8 px. Click the red ball near (264, 129) in the 720 × 576 image.
3. Track, then enter **0.40 s** as the fit boundary. This uses frames 0–10 for estimation and frames 11–15 for prediction. Export JSON.
4. To compare with the manual positions, run the local script below with your two downloads.

```sh
node scripts/compare.mjs positions-rebond.csv PhysicsEye-projectile.json
```

| Position source | Train / held out | Estimated g (m/s²) | Held-out RMSE (px) |
|---|---:|---:|---:|
| Published manual points | 11 / 5 | 10.344 | 4.20 |
| Edge tracking, one run | 11 / 5 | 10.099 | 4.88 |

The tracked centers differed from the manually annotated centers by 5.60 px RMS over these 16 samples. Each row's forecast error uses **its own** observations. The manual annotations are useful comparisons, with their own measurement error. This short interval includes the release of the ball from a hand, so even a clean track departs from ideal free flight.

### Stress test across contacts

On the same clip, we used all 2.8 s, 25 Hz, a manually estimated center-contact y of 465 px, a 1.80 s cutoff and the bouncing-ball model. In one Edge run the tracker retained 69 of 70 samples. It used 45 for fitting and 24 for evaluation. The forecast RMSE was **17.42 px** and the maximum held-out error was **29.90 px**. The difference between the retained track and manual positions was 6.34 px RMS. Results moved with the seed location and missed detections. Some selections did not produce a valid bounce fit.

These are engineering checks, not a blind independent benchmark. We used this scene to improve marker detection around the hand. A small moving ball, compression blur, uncertain floor calibration and changing rebound conditions are all challenges. Use a fresh, independently calibrated recording to assess an application. For more detail see [model assumptions](physics.md) and [tracking limits](tracking.md).
