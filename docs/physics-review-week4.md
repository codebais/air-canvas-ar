# Physics & Geometry Review, Profiling & Limits (Week 4)

## 1. Visual Offset & Timing Fixes Applied
1. **Polygon stroke overhang offset (`frontend/src/stagePhysics.ts`)**:
   - Previously, `renderPhysicsBodies` stroked `'polygon'` shapes with `lineWidth = brushWidth` centered directly on the Matter.js vertex perimeter, pushing up to `brushWidth / 2` pixels **outside** the physics collider (making thick triangles/boxes appear to sink into the floor/walls).
   - Fixed by clipping (`ctx.clip()`) the interior border stroke to the polygon path so the visual boundary aligns flush with the Matter.js collision hull while preserving interior fill and brush width cues.
2. **Continuous falling smoothness on sequential spawn (`frontend/src/useStagePhysics.ts`)**:
   - Previously, spawning a new stroke or test ball called `world.resetTiming()` unconditionally, discarding the active accumulator and pausing already-falling objects for one frame.
   - Now `resetTiming()` only runs when transitioning from `0` dynamic bodies to `> 0`.

## 2. Recorded System Budgets & Limits
| Resource | Limit Constant | Default Value | Purpose |
| :--- | :--- | :--- | :--- |
| Simplification input | `MAX_SIMPLIFY_INPUT_POINTS` | `1000` vertices | Bounds worst-case $O(n^2)$ naive RDP work |
| Convex polygon vertices | `MAX_POLYGON_VERTICES` | `64` vertices | Avoids heavy polygon hulls; falls back to compound |
| Minimum polygon area | `MIN_POLYGON_AREA_PX2` | `100` px² | Rejects flat slivers before `Bodies.fromVertices` |
| Segments per compound stroke | `MAX_SEGMENTS_PER_COMPOUND` | `64` segments | Keeps single strokes `<= 129` sub-parts |
| Active dynamic bodies | `DEFAULT_MAX_DYNAMIC_BODIES` | `30` bodies | FIFO eviction bounds memory and broadphase cost |
| Total dynamic parts | `DEFAULT_MAX_WORLD_PARTS` | `400` parts | Prevents stacked scribbles from stalling frame budget |
| Physics step & delta cap | `FIXED_TIMESTEP_MS` / `MAX_FRAME_DELTA_MS` | `16.67` ms / `50` ms | Fixed step; caps tab-resume spikes (`<= 4` substeps) |

## 3. Simple vs Complex Profiling Results
Measured locally on macOS via Vite SSR against `frontend/src/stagePhysics.ts` on a `960x540` logical stage (conversion + 120 simulated frames at `17` ms increments):

| Fixture | Body Kind | Raw -> Simplified Vertices | Physics Sub-Parts | Spawn Time | 120-Frame Sim Time | Mean Step Cost |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Closed triangle (`simple_triangle`) | `polygon` | `4` -> `3` | `1` | `0.628 ms` | `1.647 ms` | `0.0137 ms/frame` |
| 40-point L-bend (`medium_40pt_L`) | `compound` | `40` -> `3` | `5` (`2` rects + `3` caps) | `1.085 ms` | `1.679 ms` | `0.0140 ms/frame` |
| 600-point wave (`complex_600pt_wave`) | `compound` | `600` -> `78` (`64` seg cap) | `129` (`64` rects + `65` caps) | `4.219 ms` | `3.669 ms` | `0.0306 ms/frame` |

**Takeaway:** Simplification + segment capping keeps even a 600-vertex wave under `4.3 ms` to spawn and `~0.031 ms` per physics frame, leaving plenty of headroom alongside the `~17.6 ms` hand / `~9–11 ms` pose MediaPipe frame budget recorded in Week 2.

## 4. Week 4 Verification & Manual Acceptance Checklist
Automated suites covering Week 4: `physicsSandbox.test.ts`, `stagePhysics.test.ts`, `strokePhysicsBody.test.ts`, `pathSimplifier.test.ts`, `closedShapePhysics.test.ts`, `releaseToPhysics.test.ts`, and `physicsLifecycleRegression.test.ts`.

Manual browser checklist in Chrome (`http://localhost:5173`):
- [ ] Draw open lines, L-shapes, triangles, and concave loops via pinch; confirm each spawns at its drawn position on release without a duplicate static stroke remaining underneath.
- [ ] Confirm thick closed shapes stop cleanly with edges flush on the bottom floor (`no overhang sinking`) and open L-shapes tumble as one rigid object.
- [ ] Drop multiple balls/strokes until `dynamicBodyCount` approaches `30` / `400` parts; verify smooth frame rate and FIFO cleanup of oldest shapes.
- [ ] Click `clear artwork` and restart drawing repeatedly; confirm `Stage physics: idle`, zero leftover shapes, and clean webcam Start/Stop teardown.
