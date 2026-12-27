# Mobile Workspace & Responsive Verification

## Verified Responsive & Accessibility Design

- **Editorial Cream + Soft Glass palette** (`frontend/src/index.css`, `frontend/src/App.css`):
  - High-contrast text (`#1F231E` text and `#4B4E47` muted copy on `#F7F6F1` cream / translucent `#FFFFFB` glass) maintains clear readability (`>= 4.5:1`).
  - Explicit `:focus-visible` outline (`3px solid #1D4ED8`, `2px` offset) remains visible across buttons, checkboxes, color swatches, `<details>` summary, and sliders.
- **Mobile Portrait (`<= 900px`)**:
  - Single-column layout puts **Camera Preview (`order: -1`) first** above scrollable controls so the stage is visible immediately without vertical scrolling.
  - Uses `100dvh` height and `viewport-fit=cover` safe-area insets to avoid iPhone Safari address bar or notch clipping.
  - Buttons, checkboxes, and touch brush swatches meet `>= 44px` hit targets (`@media (pointer: coarse)`).
  - Lower-priority debug overlays and manual stroke test buttons live inside a collapsible `<details>` disclosure to keep essential camera, pause/reset, undo, and brush controls accessible.
- **Mobile Landscape (`<= 960px` wide & `<= 540px` tall)**:
  - Switches to a side-by-side layout with a compact scrollable control rail (`250–310px`) and `max-height: calc(100dvh - 104px)` on `.camera-stage` so video and canvas fit cleanly onscreen.
- **Reduced Motion & Keyboard Alternatives**:
  - `@media (prefers-reduced-motion: reduce)` disables UI transitions/animations when requested by macOS or iOS.
  - Non-conflicting keyboard shortcuts (`K` camera, `P` pause/resume physics, `R` reset simulation, `B` drop stage ball, `U` or `Ctrl/Cmd+Z` undo stroke) operate all key stage actions while ignoring form inputs and native browser reload (`Cmd/Ctrl+R`).
  - Focus shifts safely to an active control (`drop stage ball`) whenever `undo physics stroke`, `reset simulation`, or `clear artwork` disables itself after a keyboard activation.

## Recorded Mobile & Browser Limitations

1. **HTTPS requirement on iPhone / LAN**: iOS Safari blocks `getUserMedia` webcam access over plain HTTP (`http://<mac-ip>:5173`). Mobile camera checks require `localhost` (on Mac) or a trusted HTTPS origin/tunnel on iPhone.
2. **Real-device throughput**: Running both MediaPipe Hand Landmarker and Pose Landmarker simultaneously alongside Matter.js increases CPU/battery load on smaller mobile devices; pausing simulation freezes physics updates cleanly and stops the fallback loop.
3. **Browser resize & orientation change**: Changing the camera stage container dimensions intentionally triggers `rebuild-and-reset` (`stagePhysics.ts`) to prevent stale boundaries from trapping objects, which clears active dynamic bodies when rotating cleanly between narrow and wide stage sizes.
