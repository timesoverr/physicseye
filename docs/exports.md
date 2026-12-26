# Exporting an experiment

Use HTML for a report, CSV to review individual observations, JSON to archive the run, or Python to check the equations independently. All four exports record the **fitted model**. Moving a simulation control leaves these forecasts and their validation scores unchanged.

Exports contain no video frames, filenames or filesystem paths. They can still reveal the motion of a subject, the duration of a recording and properties of the scene. Review the data before sharing.

## Printable HTML

Open the report locally in a browser. It contains its own SVG chart, requires no scripts or web fonts and includes A4 print styles. To save a PDF, use the browser’s print command and disable browser-added headers and footers to keep the local file path out of the PDF.

The upper plot shows the horizontal position for a pendulum and the vertical position for the other models. Image y increases downward. The dashed curve shows the fitted model at each observation time. The lower plot shows **two-dimensional** position error in pixels. The orange region begins at the fitted time cutoff. Lines between points are visual guides. For dense recordings the chart retains extrema in groups of consecutive samples. Scores use every exported observation.

Parameter intervals approximate local fit uncertainty. Scale errors, camera motion, perspective and assumptions about the motion can affect accuracy even when these intervals are narrow. A missing interval is displayed as a dash.

## CSV and JSON

The first three CSV columns can be imported again. Set the scale, contact line, model and time cutoff again when using CSV. Keep the JSON if you need those settings later.

| CSV field | Interpretation |
| --- | --- |
| `t` | Observation time in seconds |
| `x`, `y` | Measured coordinates in pixels, right and down from the image origin |
| `confidence` | Optional tracking score, blank when unavailable |
| `split` | `train` includes the cutoff timestamp. `test` contains later samples |
| `predicted_x`, `predicted_y` | Model position at `t` in pixels |
| `residual_x`, `residual_y` | Measured position minus predicted position in pixels |
| `error_px` | Euclidean length of the residual vector |

JSON uses the schema identifier `physicseye.run.v1`. It includes these same columns in `points`, the requested model, calibration and split in `options`, the selected model and parameters in `fit`, and scores by split in `metrics`. Missing values use `null`. See [the model equations](physics.md) for the physical assumptions.

For each split, `rmse_px = sqrt(mean(error_px²))`. Every recorded point contributes equally, including any points downweighted during fitting. Counts refer to observations. A tracker that loses its target may omit frames, so these scores describe only the retained samples. An empty holdout has a null score.

## Python replay

Run the exported file with Python 3.8 or newer. For example, if you saved the file as `replay.py`, run

```sh
python replay.py
```

The script embeds the measurements, initial state, fitted parameters and reference predictions. It evaluates the equations with the Python standard library, prints scores for both splits and raises an error if the recomputed positions differ from the browser by more than `0.00001` pixels. This checks numerical agreement. To evaluate model accuracy, use the holdout score and inspect the residuals.

When Matplotlib is already installed, `python replay.py --plot` also draws the observed and predicted coordinates. The `# %%` sections can be run as cells in compatible editors. For a separate what-if calculation on a calibrated bounce, try `predict(1.2, {"g": 1.62, "e": 0.65})` after running the data and equations cells. The original fit stays intact.

Python replays the existing fit. To reproduce parameter estimation itself, use the JavaScript solver with the recorded observations and options.

```js
import { readFileSync } from 'node:fs'
import { fitMotion } from './src/physics.js'

const run = JSON.parse(readFileSync('run.json', 'utf8'))
const fit = fitMotion(run.points, run.options)
console.log(fit.model, fit.params, fit.testRMSE)
```
