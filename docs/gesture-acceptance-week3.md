# Gesture Drawing Verification & Known Limitations (Week 3)

## 1. Consolidated Regression & Fixture Coverage
Automated Vitest coverage across pure geometry, gesture math, smoothing, brush freezing, and stroke lifecycle:

- **Shared fixture regression pipeline**: `frontend/src/gestureRegression.test.ts` (uses `vitest` `test.extend` fixtures for deterministic stage/video sizing, controller state, and session cleanup)
- **Coordinate & canvas geometry**: `frontend/src/videoGeometry.test.ts`
- **Pinch ratio & hysteresis**: `frontend/src/pinchGesture.test.ts`
- **Rolling-window smoother & min spacing**: `frontend/src/pointSmoother.test.ts`
- **Stroke model invariants & clear resets**: `frontend/src/strokeModel.test.ts`
- **Canvas2D stroke renderer**: `frontend/src/strokeRenderer.test.ts`
- **Brush freezing & bounds**: `frontend/src/brushSettings.test.ts`
- **Pinch lifecycle & interruption**: `frontend/src/pinchDrawingController.test.ts`

## 2. Edge Case Caught & Fixed During Week 3 Review
- **Stray dots when clearing while still pinched**:
  - Previously, clicking `clear artwork` (or toggling `Enable pinch drawing` back on) immediately reset `phase` to `'open'`. If the user's hand remained pinched in view of the camera on the next animation frame, `nextPinchState` triggered `'start'` right away and scribbled a stray stroke on the cleared canvas.
  - Added `ResetControllerOptions` (`{ waitForOpen: true }`) in `frontend/src/pinchDrawingController.ts` and wired it from `handleClearArtwork` and `handleTogglePinchDrawing` in `frontend/src/App.tsx`. The controller stays idle until the user opens their hand or moves it out of frame.

## 3. Manual Gesture Acceptance & Demo Checklist
Run locally in Chrome on macOS (`http://localhost:5173`) and record a short screen capture once verified:

- [ ] Draw 3+ separate pinch strokes with clear gaps between lifts (no accidental connecting lines).
- [ ] Switch preset colors, pick a custom hex color, and adjust brush size before and between strokes; verify earlier strokes keep their original frozen color and width.
- [ ] Compare `Smoothing window = 1` (raw jitter) vs `4` (balanced) vs `10` (smoother with visible lag).
- [ ] Hold a pinch while clicking `clear artwork`; confirm the canvas clears without drawing a stray dot until opening and re-pinching.
- [ ] Operate all brush, slider, toggle, and clear controls using only the keyboard (`Tab`, Arrow keys, `Enter` / `Space`) and verify focus does not get lost on clear.
- [ ] Click `stop camera` mid-pinch and then `start camera`; verify active stroke finalizes cleanly, no leaked webcam stream remains, and new strokes work normally.
- [ ] Save a short local screen-recording clip of the Week 3 demo outside git (or in a scratch folder excluded from commits).

## 4. Known Limitations (End of Week 3)
1. **Static 2D strokes only (no physics simulation yet)**: Drawn strokes remain fixed on the artwork canvas; gravity, rigid bodies, and body-collider bounces arrive in Week 4+.
2. **Single active hand (`DEFAULT_HAND_INDEX = 0`)**: Simultaneous two-handed drawing is not supported yet.
3. **Sideways palm foreshortening**: Pinch ratio divides thumb-index distance by `distance(wrist [0], middleMcp [9])`; rotating the palm edge-on to the camera shrinks apparent hand scale and can reduce pinch stability or drop below `MIN_HAND_SCALE`.
4. **In-memory artwork only**: Refreshing or closing the browser tab clears strokes; persistence is out of scope for Week 3.
5. **Clear-all only (no per-stroke undo/eraser yet)**: Clearing removes all completed and active strokes together.
6. **Smoothing lag trade-off**: Larger sliding-window sizes (`> 6`) smooth camera jitter well but trail noticeably behind fast hand movements.
7. **Mobile LAN HTTP camera restriction**: Same Week 2 limitation applies—iOS Safari blocks `navigator.mediaDevices.getUserMedia` on non-HTTPS LAN origins.
