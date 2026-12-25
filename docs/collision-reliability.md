# Body & Hand Collision Reliability

## Collision Filtering & Separation of Concerns

- All body/hand tracking proxies (`pose-head-proxy`, `pose-*` upper-body segments, and `hand-palm-proxy`) share `PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER` (`0x0008`), `group: -1` (`BODY_COLLIDER_GROUP`), and mask `STROKE | TEST_BALL`.
- Because Matter.js ignores collisions between bodies with the same negative `group` AND checks `category & mask`, body proxies **never collide with each other** or with static stage boundaries (`BOUNDARY`), avoiding proxy-proxy jitter or solver lockups when arms/head/hand overlap.
- Tracking proxies are managed outside `trackedBodies`, keeping artwork strokes and test balls separate from tracking colliders in `getRenderBodies()` and `clearDynamicBodies()`.

## Activation Rules, Smoothing, and Stale Removal

- **Confidence hysteresis** (`colliderActivation.ts`): Hand colliders activate at `confidence >= 0.55` (or `null`) and stay eligible while `confidence >= 0.38`.
- **Grace window (`120 ms`)**: Brief single-frame landmark dropouts keep existing smoothed colliders active with zero velocity so resting shapes do not immediately drop through.
- **EMA smoothing & deadband**: Exponential blending (`0.65`) and small sub-pixel/angle deadbands (`1.0 px`, `0.012 rad` upstream; `0.6 px`, `0.008 rad` in physics) suppress webcam tremor on stationary rests.
- **Stale removal**: Stopping camera tracking (`clearTrackingColliders`) clears proxies immediately without erasing artwork/balls, and `stagePhysics` automatically evicts unrefreshed live tracking proxies after `250 ms` (`staleProxyTimeoutMs`).

## Solver Iterations & Tunneling Limitations

- Engine solver iterations are configured to `positionIterations: 8` and `velocityIterations: 6` for steadier resting contact against moving proxies.
- Per-substep proxy motion is capped at `10 px` / `0.18 rad`, and jumps larger than `140 px` snap with zero velocity.
- **Known limitation (fast-motion tunneling)**: Matter.js uses discrete `16.67 ms` collision steps without continuous swept collision detection (CCD). A slow catch or medium swipe reliably deflects shapes, whereas a small dynamic object or narrow forearm (`10–18 px` thick) moving faster than its own thickness within a single discrete step can tunnel past thin shapes.
