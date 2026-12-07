# Camera Lifecycle & Geometry Notes (Week 1)

## 1. Camera State Machine
Implemented in `frontend/src/cameraState.ts` using `cameraReducer`:

- `idle` → `requesting` (`REQUEST_START`)
- `requesting` → `live` (`STREAM_READY`)
- `requesting` → `error` (`REQUEST_FAILED` — permission denied, missing device, busy device, security/API unavailable)
- `live` → `error` (`TRACK_ENDED` — camera unplugged or permission revoked mid-stream)
- `error` → `requesting` (`RETRY_START` — explicit retry button)
- Any state → `idle` (`STOP` — stops tracks and clears stream)

## 2. Why Refs Own Media Resources
In `frontend/src/App.tsx`, `streamRef`, `requestIdRef`, `isMountedRef`, and `cleanupTrackListenersRef` use `useRef` instead of `useState`:

- `MediaStream` and listener cleanups are external browser resources, not UI display data, so updating them should not trigger extra React renders.
- `useEffect` unmount cleanup always reads the latest `streamRef.current` without stale-closure bugs.
- `requestIdRef` assigns an incrementing ID to each `getUserMedia()` call so a late/cancelled promise stops its own tracks (`track.stop()`) instead of leaking hardware access.

## 3. Video Preview & Canvas Overlay Geometry
- `.camera-stage` keeps a `16:9` container (`aspect-ratio: 16 / 9`, `max-height: 70vh`).
- Only `.camera-video` uses `object-fit: contain` and `transform: scaleX(-1)` (selfie mirror).
- `.camera-overlay` (`<canvas>`) stays unflipped in CSS (`pointer-events: none`) and maps normalized `(0..1)` coordinates through `mapNormalizedPointToStage()` in `frontend/src/videoGeometry.ts` (including letterbox/pillarbox offsets and mirroring) so coordinates are never double-mirrored or stretched.
- On resize (`ResizeObserver`), canvas backing size scales by `window.devicePixelRatio` and resets transforms with `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`.

## 4. Verified Browser Observations
- **Browser / OS**: Chrome on macOS
- **Observed Webcam Resolution**:  (`Video Size:`  `640 x 480`)
- [x] Start / Stop repeated 3 times: camera indicator turns off cleanly each time, no leaked stream.
- [x] Permission denied → Retry: shows permission error message (`NotAllowedError`), `retry camera` recovers when allowed.
- [x] Stop clicked before allowing permission: old request ignored cleanly, camera indicator turns off.
- [x] Window resized with corner dots enabled: dots stay glued to video corners, no double mirroring or stretching.
- [x] DevTools Console checked: expected `Camera error:` log on denied test, zero unexpected errors during normal use.