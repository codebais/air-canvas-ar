# Stage Physics World, Coordinates & Resize Policy (Day 23)

## 1. Stage-Aligned Coordinate System
Implemented in `frontend/src/stagePhysics.ts` and `frontend/src/overlayRenderer.ts`:

- **World units**: `1` Matter.js world unit = `1` logical CSS pixel of `.camera-stage` (`0..stageSize.width`, `0..stageSize.height`).
- **Rendering alignment**: `prepareCanvas2D` sets `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` on `.camera-overlay`, so `renderPhysicsBodies` draws Matter body coordinates (`body.x`, `body.y`, `body.angle`) directly on top of `mapNormalizedPointToStage` video overlays with zero secondary projection drift.

## 2. Single Loop, Fixed Timestep & Tab-Resume Cap
- **Single loop invariant**: While live webcam + MediaPipe tracking runs, `useHandTracking`'s single `requestAnimationFrame` drives both video inference and `stepPhysicsAt(nowMs)`. When the camera is stopped/idle, `useStagePhysics` runs one standby loop only while dynamic bodies exist (`isExternalLoopActive === false`). Neither path ever runs duplicate `Matter.Engine.update` loops simultaneously.
- **Fixed timestep**: Steps Matter.js at `FIXED_TIMESTEP_MS = 1000 / 60` ms via an accumulator.
- **Frame delta cap**: `computeFixedTimestepSteps` caps any raw frame gap above `MAX_FRAME_DELTA_MS = 50` ms (such as returning after switching browser tabs) and caps substeps per frame at `MAX_SUBSTEPS_PER_FRAME = 4`.

## 3. Static Stage Boundaries
Each stage world mounts four static containment rectangles (`STAGE_BOUNDARY_THICKNESS = 48` px, inner edge visible by `STAGE_BOUNDARY_INSET = 6` px along bottom/left/right, ceiling flush at `y = 0`):

- `stage-wall-floor`: catches falling bodies at `y = stageHeight - 6` without letting fast drops tunnel through.
- `stage-wall-left` / `stage-wall-right`: keep horizontal bounces contained between `x = 6` and `x = stageWidth - 6`.
- `stage-wall-ceiling`: prevents high-restitution rebounds from escaping above `y = 0`.

## 4. Resize Policy (`rebuild-and-reset`)
- **Policy constant**: `STAGE_RESIZE_POLICY = 'rebuild-and-reset'` (`frontend/src/stagePhysics.ts` and `frontend/src/useStagePhysics.ts`).
- When `ResizeObserver` reports a changed `stageSize` (`width` or `height` differs from current world dimensions):
  1. The previous `Matter.Engine` and `Composite` are cleared/disposed (`trackedBodies.clear()`, `Composite.clear`, `Engine.clear`).
  2. A fresh world is constructed with boundaries sized to the new `stageSize`.
  3. Any old dynamic bodies and timing accumulators are reset cleanly, avoiding trapped/tunneled bodies inside shrunk walls, and the overlay redraws immediately.
- Calling resize with identical dimensions is a safe no-op that preserves active balls.
