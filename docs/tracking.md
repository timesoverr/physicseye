# Tracking a marker in a video

PhysicsEye measures one visible, compact marker with a distinctive color or brightness. It runs in the browser using a video element and a temporary canvas. No video, frame or patch leaves the browser through the tracker.

## Record a usable clip

1. Keep the camera fixed, perpendicular to the plane of motion. Disable digital stabilization or cropping that moves the scene. A wide shot helps keep the entire marker in frame.
2. Choose a bright ball against a plain, contrasting background. A colored sticker works on a moving object. Keep a clear gap between the marker color and other objects in view, especially at the floor. A small, round, sharply focused marker is easier to measure than an object with a changing silhouette.
3. Place a ruler in the same plane as the trajectory. Perspective and out-of-plane motion change the conversion from pixels to meters. Without a known length, the result is in image units.
4. Use a short, constant-frame-rate clip at normal playback speed. For a fast bounce use strong lighting and a short exposure. Slow-motion exports can change the apparent time scale and therefore the measured acceleration.
5. Click near the center of the visible marker on the first sampled frame. Estimate its **radius**, in original video pixels, from center to edge. Use at least 2 px and preferably 6 px or more. If the marker is partially hidden at the start, trim the clip.
6. Inspect the trajectory and individual frames before interpreting a fit. If the track leaves the ball, try a closer radius estimate, a more distinctive marker or a higher sampling rate up to the source frame rate.

## How positions are measured

- The first patch provides a reference color. Candidate colors receive support from similar colors near the click and a penalty for matching the surrounding ring. The distance metric is less sensitive to brightness changes for strongly colored markers.
- Each sample uses a local search window. A running velocity estimate predicts the next position. A decaying peak speed keeps enough space on both sides for sudden reversals, including impacts between frames.
- The tracker connects similar pixels across thin seams, tests component size, density and shape, then ranks possible matches by motion, area and color consistency. Short bridges between components contribute no pixels to the centroid. High-scoring matches gradually update the reference, with a bias toward the initial color.
- When the clicked marker merges with a support or only a thin component is found, the tracker can select a color-contrast fallback. It compares the central color to its surroundings and looks for the strongest local contrast in that direction. A velocity-dependent window allows for motion blur. The reported position is then the center of the matching patch, which may be offset from the physical center, especially during a fast impact.
- In component mode the output is the mean of accepted pixel centers, mapped back to native image coordinates. The origin is at the top left, with positive x toward the right and positive y downward. A fractional position is a centroid estimate. Large regions may be downsampled internally and a fractional value does not imply subpixel accuracy.

A component touching the search boundary is rejected because a partial centroid would be biased. During a short gap, a predicted position helps locate the next observation. The output omits missed observations. A break longer than the greater of five sample intervals and roughly 0.45 s stops analysis with an error. Two similar markers crossing paths can still cause an identity switch. The tracker cannot infer motion behind an obstruction or compensate for a moving camera.

## Timing and confidence

The tracker requests times `start + i / fps` in seconds, including the start and excluding the end. The timestamp describes the requested playback position. Browser seeking can yield repeated or adjacent source frames, especially for variable frame rates or sparse keyframes. Oversampling does not add evidence. For precise timing, independently decode presentation timestamps and import measured `t,x,y` records as CSV. This matters if the physical time differs from playback time.

The `confidence` field is a heuristic match score from 0 to 1. Higher scores indicate better agreement with the appearance and motion model within the selected mode. Patch contrast scores and component scores are not directly comparable. It is neither a calibrated probability nor a positional error bound. For manual checks, examine samples immediately before and after reversals, low-scoring samples and the first sample after each gap.

## JavaScript interface

```js
import { trackVideo } from './src/tracker.js'

const controller = new AbortController()
const samples = await trackVideo(video, {
  x: 140, y: 96, radius: 14,
  start: 0, end: Math.min(video.duration, 4), fps: 30,
  signal: controller.signal,
  onProgress({ progress, t, point }) {
    // A missed observation produces a null point for this progress event.
    if (point) console.log(t, point.x, point.y, point.confidence)
  }
})
```

Use a loaded, browser-decodable local video. The call pauses it and leaves it on the last sampled frame. Keep the video element dedicated to this operation until the returned promise settles. Call `controller.abort()` to cancel. The signal is checked during each seek and between samples. A seek timeout, decoding failure, invalid initial selection, fewer than three accepted observations or more than 20,000 requested samples rejects the operation. Model fitting may require a longer usable trajectory.

Run `node --test tests/tracker.test.js` to check the tracker against synthetic raster sequences and mocked media events. These tests exercise the algorithm and seek lifecycle. They do not measure browser codec performance or real-world camera accuracy.
