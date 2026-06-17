# Sling Ring — Browser AR Portal

A browser-based version of the Doctor Strange-style hand-gesture portal effect. Runs entirely client-side — no backend, no install, just open a webpage and allow camera access.

## What's included
- `index.html` — page structure + styling
- `portal.js` — hand tracking (MediaPipe Tasks Vision, loaded from CDN) + all gesture logic + canvas rendering

## Gestures
- **Open palm** — summon the ring, sized by distance from camera
- **Two open palms** — independent rings; bring hands close together to fuse into a bigger super-portal
- **Quick sideways swipe** — cycle through 4 color themes (Ember / Glacier / Crimson / Emerald)
- **Point with index finger and hold** — charges a bolt, fires automatically when full
- **Make a fist, then open suddenly** — releases a bursting shockwave (bigger burst if held longer first)

## Run locally (to test before deploying)
You can't just double-click `index.html` — camera access requires a real server (even a local one), due to browser security rules. From this folder, run:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome or Safari and click **Begin**.

## Deploy for free — GitHub Pages

1. Push these files to a GitHub repository
2. On GitHub: go to the repo → **Settings** → **Pages** → under "Build and deployment", set Source to **Deploy from a branch**, branch `main`, folder `/ (root)` → Save
3. Wait ~1 minute, then your site is live at:
   `https://YOUR_USERNAME.github.io/sling-ring-portal/`

## Notes
- Works best in **Chrome** or **Safari** on desktop; mobile browsers may be slower since the hand-tracking model runs on-device
- Requires HTTPS (or localhost) for camera access — GitHub Pages serves over HTTPS automatically
- Nothing is uploaded anywhere — video stays in your browser tab, hand tracking runs locally via WebAssembly/WebGL