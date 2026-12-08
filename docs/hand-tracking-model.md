# Hand Landmark Model Source & License

## Package & Pinned Assets
- **Package**: `@mediapipe/tasks-vision` pinned to exact version `1.3.0` in `frontend/package.json` (installed with `--save-exact`).
- **WASM Runtime Path**: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm` (version-matched to the installed npm package; if offline hosting is needed later, matching `.wasm` files also exist inside `node_modules/@mediapipe/tasks-vision/wasm`).
- **Pre-trained Model Asset**: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`
- **Running Mode**: `VIDEO` (`numHands: 1`, `delegate: 'GPU'`).

## Source & License
- **Provider**: Google MediaPipe (`mediapipe.dev` / Google AI Edge).
- **License**: **Apache License 2.0** (both the `@mediapipe/tasks-vision` library/WASM runtime and the `hand_landmarker.task` model bundle).

## Privacy & Scope
- All inference runs locally inside the user's browser via WebAssembly/WebGL.
- No custom ML training is performed, and no webcam frames are sent to any backend server.