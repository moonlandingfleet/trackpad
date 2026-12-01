# Trackpad — agent handbook

This file is the fastest safe starting point for AI agents working in this repo.

Read `docs/PROTOCOL.md` before changing any gesture, protocol message, or Windows input behavior.

## What this project is

A tablet browser UI that acts as a wireless trackpad/keyboard for a Windows PC.

- Browser client: `public/`
- Node/Express + WebSocket bridge: `server.js`
- Windows input injector: `MouseController.cs` (separate C# process, JSON lines over stdin)
- Voice: browser capture → WebSocket → Whisper API via `whisper_transcribe.py`; optional AI refinement via `refine_text.py`.

The PC runs the server; the tablet opens `http://<pc-ip>:3000` (or the URL shown by `start.bat`). ADB reverse is supported for USB.

## Run / verify

- Node: `npm start`
- Windows injector: build `MouseController.cs` with dotnet; `start.bat` handles the normal launch path.
- No automated test suite yet. Minimum verification after changes:
  - `node --check` each modified `.js` file
  - `dotnet build` for C# changes
  - manual tablet/PC spin test (gestures, click, hold-select, scroll, pinch zoom)

## Gesture reservation table

| Gesture | Meaning |
| --- | --- |
| 1 finger, move | Cursor move |
| 1 finger, short tap | Left click |
| 1 finger, press ~250ms then drag | Hold text selection (left down/move/up) |
| 2 fingers, move | Scroll (vertical or horizontal, axis-locked) |
| 2 fingers, tap | Right click |
| 2 fingers, pinch out | Ctrl+wheel zoom out (only where the target app supports it) |
| 2 fingers, pinch in | Ctrl+wheel zoom in |

No finger trails, no touch heatmap, no per-finger glow. A small status dot cue indicates selecting.

## Hard invariants

1. Every `mousedown` must eventually be matched by a `mouseup`. Cancel on second finger, touchcancel, window blur, WebSocket close, or server disconnect.
2. Two-finger gestures never become a left click.
3. Pinch zoom is independent of the scroll and reverse-scroll toggles: pinch out always zooms out, pinch in always zooms in. Scroll/pan is suppressed while a pinch step fires.
4. Client emits whole zoom steps only; fractional accumulation lives in `TouchHandler`.
5. Unknown WebSocket JSON messages are forwarded generically to MouseController by `server.js`; new message types usually need no server allowlist.
6. Script cache query strings in `public/index.html` and `sw.js` cache name must be bumped together when shipping client changes.

## File map

- `public/config.js` — thresholds, sensitivity, storage keys.
- `public/TouchHandler.js` — gesture state machine; emits high-level callbacks.
- `public/trackpad.js` — app wiring; callbacks → WebSocket messages.
- `public/UIManager.js` / `UIStateManager.js` / `SettingsManager.js` — UI, dictation state, persisted settings.
- `server.js` — HTTP, WebSocket, process supervision, AI/voice handlers.
- `MouseController.cs` — Windows `mouse_event`/`keybd_event` injection.
- `docs/PROTOCOL.md` — canonical message schema and settings reference.

## Style

- Keep changes surgical; do not reintroduce finger visuals.
- Prefer fractional accumulators over rounding for slow movement/zoom.
- Do not commit, push, or open PRs unless explicitly asked.
