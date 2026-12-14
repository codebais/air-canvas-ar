# Gesture & Drawing Rules

## 1. Pinch Hysteresis Thresholds
Implemented in `frontend/src/pinchGesture.ts`:

- **Normalized pinch ratio**: `distance(thumbTip [4], indexTip [8]) / distance(wrist [0], middleMcp [9])`.
- **Start threshold**: `<= 0.35` transitions from `open` or `lost` to `pinching` (`start`).
- **Release threshold**: `>= 0.50` transitions from `pinching` to `open` (`release`).
- Values in `[0.35, 0.50)` keep the current state so landmark jitter does not split one stroke into fragments.

## 2. Tracking-Loss & Interruption Rule
Implemented in `frontend/src/pinchDrawingController.ts` and `frontend/src/App.tsx`:

- **Policy**: **Finalize on interruption** (rather than discarding valid points already drawn).
- If hand tracking drops (`null` hand or degenerate palm scale) while `pinching`, `nextPinchState` emits `lost` and `createPinchDrawingController` immediately finalizes the active stroke up to the last valid point (or discards it if it has `0` points).
- When the hand reappears—even if still pinched at a different position—the controller starts a **new** stroke (`start`), preventing accidental straight line joins across tracking gaps.
- Stopping the camera, disconnecting the webcam, or disabling `"Enable pinch drawing"` calls `interrupt()` to finalize any in-progress stroke and reset the gesture phase to `open`.
