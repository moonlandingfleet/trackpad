# WebSocket / input protocol

Canonical reference for agents. The browser is the client; `server.js` is the relay; `MouseController.cs` is the Windows sink.

## Transport

- Browser ↔ server: WebSocket at `ws://<host>` on the server's HTTP port (default 3000).
- Server → MouseController: one JSON object per line on stdin.
- All messages are JSON objects with a `type` string. `WebSocketClient.send()` appends `_t` (client timestamp) for latency measurement; it is not semantic.

## Client → server → mouse

Unknown types are forwarded verbatim by `server.js`, so the sink ultimately decides support.

| Type | Fields | Effect |
| --- | --- | --- |
| `move` | `dx`, `dy` (fractional px) | Fractional cursor movement; MouseController accumulates to whole pixels. |
| `click` | `button`: `left` \| `right` | Full down+up click (no middle button support). |
| `mousedown` | `button`: `left` | Starts text selection. Idempotent; duplicate downs are ignored. |
| `mouseup` | `button`: `left` | Ends text selection. Always safe to send. |
| `scroll` | `dy` (int), `control?` (bool) | Wheel delta. `control: true` means Ctrl+wheel zoom. |
| `hscroll` | `dx` (int) | Horizontal wheel delta. |
| `clipboard` | `action: "inject"`, `content` | Sets Windows clipboard, then sends Ctrl+V. |
| `key` | `keys: string[]` | Hotkey combo via `KeyboardController.SendCombo`. |
| `text` | `text` | Types literal text. |
| `voice` | `intent`, `text` | Dictation or voice command fallback. |
| `system` | `command` | VoiceCommandRegistry system command. |
| `command` | `target` | Safe-launch check then app launch. |
| `log` / `client_error` | diagnostic fields | Remote logging / ErrorReporter. |

## Client → server (handled centrally)

| Type | Fields | Notes |
| --- | --- | --- |
| `whisper_transcribe` | `audio` (base64) or binary frame, `language?` | Runs Whisper; responds `whisper_result`. |
| `ai_refine` | `text` | Runs refinement; responds `ai_refine_result`. |

`whisper_transcribe` is also accepted as a binary frame with a language header; see `_parseBinaryAudioFrame` in `server.js`.

## Server → client

| Type | Fields | UI action |
| --- | --- | --- |
| `whisper_result` | `text?`, `error?` | Appends text to dictation or surfaces error. |
| `ai_refine_result` | `text?`, `error?`, `fallback?: "raw"` | Replaces dictation text; successful refine offers an Undo toast action. |

## Gesture → message mapping

Implemented in `public/TouchHandler.js`, wired in `public/trackpad.js`.

1. One finger, movement above `MOVE_MIN`: `move` with sensitivity applied.
2. One finger, tap within `TAP_MAX_DURATION` and small travel: `click left`.
3. One finger held `HOLD_SELECT_MS` without exceeding `HOLD_SELECT_MOVE_TOLERANCE`: `mousedown left`; further one-finger movement sends `move` with 1:1 px (no sensitivity multiplier); release sends `mouseup left`.
4. Two fingers, movement: axis-locked `scroll` or `hscroll`. `scrollEnabled` gates pan only.
5. Two-finger pinch: negative fractional separation delta × `ZOOM_SENSITIVITY`, accumulated locally; whole steps become `scroll` with `control: true`. Pinch out = zoom out, pinch in = zoom in, always. Independent of `scrollEnabled` and `reverseScroll`. Suppresses pan for that event.
6. Two-finger tap: `click right`.

Cancellation always releases any held left button: second finger, touchcancel, window blur, WebSocket close, or server-side socket close.

## Settings (localStorage)

Keys are in `CONFIG.STORAGE_KEYS`:

- `trackpad_scroll`
- `trackpad_reverse_scroll`
- `trackpad_horizontal_scroll`
- `trackpad_pinch_zoom`
- `trackpad_sensitivity` (`sensitive` | `normal` | `precision`)
- `trackpad_autohide_bar`

Sensitivity multipliers are end-to-end (`public/config.js`); MouseController uses `MASTER_SPEED = 1.0`.

## Cache busting

`public/index.html` uses `?v=` on every script. `public/sw.js` has a `CACHE` name. When client files change, bump both to the same revision (currently `v41`) and update `TouchHandler.BUILD` plus the readiness log.
