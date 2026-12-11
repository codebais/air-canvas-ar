# Tracking Performance & Device Verification (Week 2)

## 1. Test Matrix

| Device / Browser | Origin | Status | Observed Performance |
| :--- | :--- | :--- | :--- |
| Mac (`macOS`, desktop browser) | `http://localhost:5173` | Verified | **48–60 FPS**, Hand `~17.6 ms`, Pose `~9–11 ms` |
| iPhone 16 (`iOS Safari`) | LAN HTTP (`http://<mac-ip>:5173`) | Blocked by browser security policy | Camera API unavailable over non-HTTPS LAN HTTP |
| iPhone 16 (`iOS Safari`) | Trusted HTTPS / hosted preview | Not tested yet | Skipped during Week 2 review due to local HTTPS setup overhead |

## 2. Reproducible Limitation: Mobile Camera over LAN HTTP
- **Why `localhost` works on Mac while LAN HTTP fails on iPhone**: Browsers treat `http://localhost` as a secure context, so `navigator.mediaDevices.getUserMedia` works directly on the same Mac.
- When accessing the Vite dev server from an iPhone over Wi-Fi (`http://<mac-ip>:5173`), iOS Safari treats plain HTTP on a LAN IP as an **insecure context**, so `navigator.mediaDevices` is unavailable and the app surfaces `CAMERA_UNAVAILABLE_MESSAGE`.
- **Workaround when mobile testing is needed**: Serve the app behind a trusted HTTPS URL (such as a hosted Vercel/Cloudflare preview or an HTTPS tunnel to port `5173`).

## 3. Verified Mac Observations
- [x] Live video preview displays with steady `16:9` aspect ratio and selfie mirroring (`Video Size: 640 x 480` observed on macOS).
- [x] Hand index tip (`8`), thumb tip (`4`), head reference (`0`), shoulders (`11`/`12`), elbows (`13`/`14`), and wrists (`15`/`16`) follow movement smoothly.
- [x] Stopping the camera cancels the `requestAnimationFrame` loop, resets tracking readout to `Frames: idle`, and removes stale overlay dots.
- [x] Bounded performance sampling logs summary metrics without logging every frame or raw landmarks.
- [ ] iPhone 16 Safari live tracking over trusted HTTPS (pending hosted preview / HTTPS tunnel).
