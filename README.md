# Kinetone — a cross-device progressive web app
<div align = "center">
   <img src = "./icons/favicon-64.png" alt = "Locally Logo" width="120" />
</div>

**Created by Parmeshwar Kumar Mahto · [Alan835217 on GitHub](https://github.com/Alan835217)**

A Patatap-style audiovisual instrument that runs as a real application on
desktops, laptops, phones, tablets, TVs and consoles — from one codebase, with
no app store, no framework and no backend.

Two visual worlds share one instrument: **Grid** (sharp, editorial geometry) and
**Flux** (fluid, glowing, organic). Press `Shift+M` to swap them mid-performance.

---
## Screenshots
---
![](./screenshots/desktop.png)
---
![](./screenshots/mobile.png)
---
## Run it

```bash
python3 -m http.server 8000 --bind 0.0.0.0
# → http://localhost:8000
```

Deploy by uploading these files to any static host (GitHub Pages, Netlify,
Cloudflare Pages, S3, nginx):

```
index.html            the whole app — inline CSS + JS, no network calls
manifest.webmanifest  install metadata
sw.js                 offline app shell (version-stamped per build)
icons/                192 / 512 / maskable / apple-touch / favicons
screenshots/          install-dialog previews
```

**HTTPS is required for install + offline.** Everything else works over plain
http and even from `file://` — `index.html` alone is still a complete, working
instrument. The PWA files are progressive enhancement, never a dependency.

---

## Visualize your own audio

Click **♫ Visualize audio** (on phones, first open **☰ Controls**), choose an audio file, then press play in the player. Bass, midrange and treble changes drive visual events in real time using spectral onset detection; sensitivity adjusts how frequently they respond. Faster note attacks can trigger visuals more frequently, while slower passages trigger fewer events. Switch Grid / Flux or change palettes while listening. Hide the controls with × without stopping playback, or choose **Exit mode** to stop the clip and restore instrument sounds.

Files stay on the device and are not uploaded. Supported formats depend on the browser and device. While a clip is selected, the instrument output is muted, loops and demo are stopped, and loop playback/recording is unavailable. Visual reactions follow spectral changes in the whole mix; they do not isolate a singer and are not guaranteed to match every syllable or beat. Playback must be started by the user. Reducing visual sensitivity or enabling reduced motion can make the experience gentler.

---

## What makes it work everywhere

**Installable, offline-first**
- Web app manifest with `any` + `maskable` icons, standalone display,
  window-controls-overlay support, and app shortcuts (Grid / Flux / Demo).
- Service worker: cache-first shell, network-first navigation, offline fallback,
  old caches purged on activate, cache version stamped from a content hash.
- In-app **App & devices** panel (`Shift+A`) with a real install button on
  Chrome/Edge/Android, and correct "Share → Add to Home Screen" instructions
  on iOS, where the web platform offers no install prompt.

**Layout that adapts, not just shrinks**
- `100dvh` + `visualViewport` handling so mobile browser chrome, rotation and
  on-screen keyboards don't break the canvas.
- `env(safe-area-inset-*)` on every edge — notches, home indicators, rounded corners.
- Breakpoints for small phones (320px), phones in landscape (controls open in a scrollable side panel), tablets, laptops, and TVs / ultrawide (≥1900px scales
  type and controls up and keeps overscan-safe margins).
- `pointer: coarse` → 44px+ targets; `hover: none` → no sticky hover states.
- Foldable dock sections on phones: Keyboard / World / Loop collapse independently.
- `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast`,
  and an `@supports` fallback for browsers without `backdrop-filter`.

**Input-agnostic**
- Keyboard (uses `event.code`, so non-Latin layouts still play), multi-touch with
  several fingers, mouse, and pen pressure mapped to velocity.
- **Gamepad**: face buttons and bumpers play voices, left stick positions the
  shapes, Start/Select change palette, sticks-click swaps world.
- **Web MIDI**: note-on with velocity, mod wheel → Space, CC7 → volume,
  program change → palette. Permission requested only when you press the button.
- Haptics on supported phones, screen wake lock while performing.

**Audio that survives platform quirks**
- iOS/Safari unlock inside a real gesture, silent-buffer priming, and recovery
  from `interrupted` state (calls, Siri, backgrounding).
- A visible "Sound is blocked — tap to enable" affordance whenever a browser
  refuses to start the AudioContext, instead of failing silently.
- Loop export has two paths: `MediaRecorder` (webm/mp4) where available, and an
  **OfflineAudioContext render → WAV** fallback for Safari/WebKit and webviews
  that have no MediaRecorder at all.

**It behaves like an app**
- Settings persist in `localStorage` (gracefully degrades to session-only when
  storage is blocked, e.g. private mode or a sandboxed iframe).
- **Loop library**: name and save loops on the device, load, delete, export and
  import as JSON.
- Share uses the native share sheet on mobile, clipboard on desktop, and the
  address bar as a last resort. Deep links restore world, palette, scale, BPM,
  trails, volume and space.
- Fullscreen with an honest zen-mode fallback on iPhone Safari.
- Adaptive quality plus a manual High / Auto / Lean switch for weak devices.
- Focus trapping in dialogs, ARIA labelling, and keyboard access throughout.

---

## Verified, not assumed

Tested in this repo with Playwright across **three real browser engines**:

| Engine | Version | Boot | Audio | Loop | Offline | Export |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium | 159 | ✅ | running | ✅ | ✅ | webm |
| Firefox | 159 | ✅ | blocked-banner shown correctly | ✅ | ✅ | webm |
| WebKit (Safari engine) | 27.2 | ✅ | running | ✅ | ✅ | **WAV fallback** |

Zero console errors or page errors in all three.

A named device matrix also passes **11/11**, playing a note the way each device
actually would (tap on touch, keypress on desktop) and asserting: no horizontal
overflow, canvas exactly matches the viewport, dock fully reachable, the side panel or desktop dock reachable, a live shape rendered, offline cache ready, and
44px minimum touch targets on every touch profile:

iPhone SE · iPhone 15 Pro (WebKit) · Pixel 8 · phone in landscape ·
foldable unfolded · iPad portrait (WebKit) · iPad landscape (WebKit) ·
MacBook Air · Windows laptop · desktop monitor · 4K TV / kiosk. Offline reload verified with the network disabled —
the app boots and still plays. The WebKit WAV bounce was decoded and confirmed
to contain real audio (2ch, 44.1kHz, RMS 600).

Re-run them:

```bash
npm i && npx playwright install chromium firefox webkit
python3 build.py
node test.mjs           # screenshots + fps + console errors
node functional.mjs     # loop, undo, export, share, deep-link, shortcuts
node pwa-test.mjs       # manifest, service worker, offline, library, device matrix
node cross-browser.mjs  # chromium + firefox + webkit
node export-test.mjs    # audio export on all three engines
node device-matrix.mjs  # 11 named device profiles, touch + desktop
node visualizer-test.mjs # generated WAV, reactive visuals and synth mute
node pace-drawer-test.mjs # synthetic slow/fast onsets and mobile side panel
node mobile-drawer-test.mjs # small phone, landscape and WebKit drawer
```

---

## Controls

| Key | Action |
| --- | --- |
| `A`–`Z` | play a voice + shape |
| `Space` / `1`–`6` | cycle / jump to a palette |
| `Shift+M` | swap Grid / Flux |
| `Shift+R` / `Shift+P` | record-overdub / play-stop |
| `Shift+U` / `Shift+C` | undo take / clear loop |
| `Shift+T` | trails |
| `Shift+D` | demo player |
| `Shift+H` / `Shift+F` | zen / fullscreen |
| `Shift+S` | save PNG |
| `Shift+A` | app & devices panel |
| `Esc` | close dialog → leave zen → clear stage |
| `?` | how to play |

Shortcuts use `Shift` so plain letters are never stolen from the instrument.

---

## Files

```
index.html            built, self-contained app
manifest.webmanifest  sw.js  icons/  screenshots/   PWA shell
src/index.html        markup template
src/styles.css        both worlds + every device breakpoint
src/audio.js          voices, scales, FX, MediaRecorder + offline WAV bounce
src/visuals.js        grid + flux renderers, adaptive quality
src/loop.js           transport, quantize, overdub takes
src/device.js         install, service worker, storage, gamepad, MIDI, platform
src/app.js            wiring, palettes, shortcuts, library, persistence
build.py              bundles src/ → index.html and stamps the PWA shell
make_icons.py         generates the icon set with Pillow
make_screenshots.mjs  regenerates install screenshots
public/               source of the PWA shell files (copied on build)
v1-kinetone/          the original single-world build, kept for reference
```

Edit anything in `src/` or `public/`, then:

```bash
python3 build.py
```

A console handle is exposed for tinkering: `Kinetone.setMode('flux')`,
`Kinetone.trigger('Q')`, `Kinetone.renderer`, `Kinetone.looper`,
`Kinetone.sound`, `Kinetone.device`.

---

## Privacy

Nothing is uploaded. Audio is synthesised locally, loops and settings live in
this device's storage, and exports are generated in the tab. The share link
carries only your settings.

## Not built yet

Web MIDI output, mic-reactive mode, a custom palette editor, video capture of a
performance, per-key voice remapping, swing on the quantizer, cloud sync.
