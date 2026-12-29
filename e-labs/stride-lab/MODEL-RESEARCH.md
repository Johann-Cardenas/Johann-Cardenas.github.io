# Movement model evaluation — v1.5

26 degrees of freedom per frame, solved over the whole clip, plus a camera plane
found from limb lengths. Decisions: D70 and D71 in `DECISIONS.md`. Benchmark:
`npm run benchmark:model`, against `test/spatial-runner.mjs`, a runner built in
three dimensions, seen in perspective, that shares no code with the model.

This revises the v1.2 note below, which held that more freedom could not be
validated with the synthetic runner of the time. That runner was flat, and it was
right for it. The new one turns, so the error of a flat model can be measured: it
is there without any noise, and larger than the noise error of an ordinary clip.

| Question | Tried | Kept |
| --- | --- | --- |
| Freedom frame by frame | Not enough in one picture; turn and hip error look alike | One solve for the clip |
| Noise per landmark, each on its own | A point on a flexible joint always looks accurate, was trusted more, and took over the fit | Half of each estimate is shared by all points |
| Toe bend, 5 to 11° of usual range | 5° costs the knee, 11° lets the foot follow noise | 9° |
| Following angles from frame to frame | A heel and toe that trade places added a full turn (footR ranged 676° on the filmed demo) | Angles about their own middle |
| Tighter arms and wrists for a body that does not turn | No effect on its 0.7° elbow cost | Cost stated |

Held-out landmarks on the filmed demo (one landmark hidden for a sixth of a second
at a time; distance from where the model put it, % of leg length, median / 90th
percentile). There is no motion capture for this clip; this asks only whether the
model predicts what it was not shown.

| Hidden | v1.4 | v1.5 |
| --- | --- | --- |
| Knee, left | 10.2 / 16.5 | 5.6 / 11.5 |
| Knee, right | 9.4 / 17.1 | 5.7 / 16.1 |
| Ankle, left | 5.3 / 21.1 | 4.5 / 10.8 |
| Ankle, right | 6.8 / 19.9 | 5.5 / 12.0 |
| Heel, left | 5.9 / 26.7 | 6.2 / 11.5 |
| Toe, left | 9.7 / 31.8 | 6.9 / 15.1 |
| Elbow, left | 9.1 / 20.9 | 6.2 / 13.5 |
| Hip, left | 4.1 / 8.4 | 2.8 / 5.2 |
| Shoulder, left | 6.8 / 11.9 | 3.6 / 5.8 |

Median misfit of the landmarks it was shown: 5.4% before, 3.8% now. Still above 3%, so
the model-based values of this clip stay at low confidence.

Limits: still a side view. Turn and list rest on average hip and shoulder widths,
which scale their size and touch no other angle. Legs leaving the plane are not
modeled, because they cannot be seen. Validation needs synchronized video and
motion capture of real runners.

# Movement model evaluation — v1.2 (replaced in v1.5)

The selected extension is an adaptive temporal trajectory layer over the existing
14-DOF rigid-body inverse-kinematics fit. v1.3 adds bounded solver steps,
per-frame observation-fit constraints and missing-ancestor measurement masks;
see `ENGINE-AUDIT.md`. This is a local implementation, not an
implementation of any of the learned models below. The app interface is unchanged.

## Alternatives considered

| Approach | Useful property | Decision for this app |
| --- | --- | --- |
| [OpenSim-style weighted IK](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090047) | Explicit marker and coordinate errors with a subject-specific skeleton | Retain the current planar geometric fit as the baseline |
| [KinePose temporal IK](https://arxiv.org/abs/2207.12841) | Optimizes pose and temporal terms in a biomechanically constrained chain | Supports exploring temporal constraints; a full sequence optimizer is a future alternative, not what ships here |
| [MediaPipe world landmarks](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) | Already exposes image and 3D world landmarks | Retain as pose-source information; inferred depth does not establish calibrated biomechanical accuracy |
| [VideoPose3D](https://github.com/facebookresearch/VideoPose3D) | Learned temporal convolutions lift 2D trajectories to 3D | Requires landmark mapping, browser inference packaging and running-specific evaluation before integration |
| [MHFormer](https://github.com/Vegetebird/MHFormer) | Multiple hypotheses and temporal attention address 3D pose ambiguity | Promising research candidate; requires weights, deployment work and a running validation dataset |

The last column is an engineering assessment, not a comparative accuracy claim.
No neural model weights were downloaded or evaluated in this change. Adding
degrees of freedom to a single side-view recording would add depth assumptions
that the present synthetic 2D oracle cannot validate.

## What ships

Each generalized-coordinate trajectory is fitted in centered local cubic windows
with three Cauchy reweighting passes. Angles are unwrapped before fitting.
Windows use actual timestamps, require at least seven observations, leave
boundaries unchanged and never cross missing samples or timestamp discontinuities.
The forward-kinematics reconstruction retains rigid lengths. Velocities and
mechanical work are recomputed from the resulting trajectories. Per-landmark and
overall residuals are recomputed after reconstruction.

Automatic selection requires at least 100 fps and an original median IK residual
of 0.4–3% of leg length. Radius is 30 ms below 1.5% residual and 45 ms above it.
These are engineering thresholds chosen on synthetic examples, not physiological
constants. Clean fits bypass the layer. Fits above 3% retain the poor-fit behavior.
`fitKinematicModel(cond, { temporal: false })` provides the reproducible baseline;
`temporal: true` forces the candidate at supported frame rates for experiments.

## Paired benchmark

Run `npm run benchmark:model`. Sixty clips: five deterministic seeds, three frame
rates, four noise levels; two knees per clip. Each clip lasts four seconds and
cadence varies with seed. Reference: direct knee angles from the conditioned,
noise-free rigid synthetic runner. This reference includes the conditioning
pipeline and does not validate camera, pose-estimator or real-world errors.

| fps | Landmark noise / leg length | Framewise knee RMS (°) | Adaptive knee RMS (°) |
| --- | --- | --- | --- |
| 60 | 0% | 0.198 | 0.198 |
| 60 | 1% | 1.271 | 1.271 |
| 60 | 2% | 2.514 | 2.514 |
| 60 | 4% | 5.132 | 5.132 |
| 120 | 0% | 0.188 | 0.188 |
| 120 | 1% | 0.848 | 0.827 |
| 120 | 2% | 1.725 | 1.682 |
| 120 | 4% | 3.386 | 3.087 |
| 240 | 0% | 0.189 | 0.189 |
| 240 | 1% | 0.637 | 0.637 |
| 240 | 2% | 1.258 | 1.213 |
| 240 | 4% | 2.479 | 2.255 |

An initial fixed 60 ms radius was rejected: on three 120 fps examples it added
about 1.30° RMS difference to clean knee trajectories despite helping at 4% noise.
The adaptive model therefore bypasses clean fits and uses shorter windows.
In the initial v1.2 run on this machine, the additional processing for noisy four-second clips was about
40–190 ms at 120–240 fps; this excludes video decoding and pose inference. The
additional v1.3 safeguards add computation; use the benchmark's current runtime
output rather than interpreting this original timing as a v1.3 performance claim.

Limits: this is offline temporal smoothing, not a 3D model, force estimator or
trained gait prior. Synthetic knee error improvements do not establish improved
event timing, all-joint accuracy or mechanical-work accuracy on real runners.
The next meaningful validation needs synchronized video and reference motion
capture, including occlusions, fast cadence changes and varied camera angles.

# Pose source evaluation — v1.4

Measured on the filmed demo (480x848, 30 fps, oblique, far leg often hidden) with
BlazePose heavy on a Quadro P1000. "Jumps" are knee and ankle points that leave
and return within a tenth of a second, over five seconds (604 points). There is no
motion-capture reference for this clip: these numbers measure consistency, and the
frames where the methods differ were checked by eye.

| Input to the engine | Jumps | Withheld |
| --- | --- | --- |
| One look per frame | 40 | 0% |
| Two looks, second mirrored, fused | 0 | 5-7% |
| Up to four looks, fused (ships) | 0 | 4% |

A runner 35% of a 1080p frame tall was lost in 69 of 76 frames by the full view,
and in 25 of 76 by a crop from the original pixels (median error 2.2% of leg
length, 4.4% when the crop came from the 640 px picture).

Averaging four looks with independent noise halves it (synthetic, in the suite). The
real gain is smaller, since looks at one frame share part of their error.

RTMPose Halpe-26 stays an adapter only: its published weights are 21-186 MB
archives without cross-origin access, so a browser cannot load them.
