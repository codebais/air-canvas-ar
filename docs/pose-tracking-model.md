# Pose Landmark Model Source & License

## Package & Pinned Assets
- **Package**: `@mediapipe/tasks-vision` pinned to exact version `1.3.0` in `frontend/package.json`.
- **WASM Runtime Path**: Shared with Hand Landmarker (`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm`).
- **Pre-trained Model Asset**: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`
- **Running Mode**: `VIDEO` (`numPoses: 1`, `delegate: 'GPU'`, `outputSegmentationMasks: false`).

## Source & License
- **Provider**: Google MediaPipe (`mediapipe.dev` / Google AI Edge).
- **License**: **Apache License 2.0** (both `@mediapipe/tasks-vision` and `pose_landmarker_lite.task`).

## Scope & Privacy
- Tracks **one selected person** (`numPoses: 1`) and focuses on upper-body landmarks only (head reference, shoulders, elbows, wrists; torso/lower body out of scope).
- Runs 100% locally in the browser; no training and no server-side video processing.
