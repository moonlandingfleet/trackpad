/**
 * Trackpad Configuration
 * Centralized constants, thresholds, and settings.
 * No logic here — just configuration values.
 */

const CONFIG = {
 // Touch thresholds (pixels / ms)
 TOUCH: {
 MOVE_MIN: 0.1, // Minimum movement to register
 TAP_MAX_DISTANCE: 1, // Max movement to still count as tap
 TAP_MAX_DURATION: 250, // Max touch duration for tap (ms)
 SCROLL_MIN: 0.5, // Minimum scroll movement
 PINCH_MIN: 1, // Ignore sub-pixel pinch jitter
 ZOOM_SENSITIVITY: 0.02, // Zoom steps per pixel of finger separation (fractional steps accumulate)
 HOLD_SELECT_MS: 250, // One-finger hold before left button goes down
 HOLD_SELECT_MOVE_TOLERANCE: 8, // Movement allowed before a hold is treated as cursor movement
 },

 // Mouse sensitivity multipliers.
 // These are END-TO-END cursor speeds (finger px → cursor px): the former
 // hidden ×2.5 in MouseController (MASTER_SPEED) is folded in here so this
 // is the single place to tune the feel. MouseController now applies ×1.
 SENSITIVITY: {
 sensitive: 5.0,
 normal: 3.125,
 precision: 0.875,
 },

 // Default settings
 DEFAULTS: {
 scrollEnabled: true,
 reverseScroll: false,
 horizontalScrollEnabled: true,
 pinchZoomEnabled: true,
 sensitivity: 'normal',
 autoHideBar: true,
 },

 // LocalStorage keys
 STORAGE_KEYS: {
 SCROLL: 'trackpad_scroll',
 REVERSE_SCROLL: 'trackpad_reverse_scroll',
 HORIZONTAL_SCROLL: 'trackpad_horizontal_scroll',
 PINCH_ZOOM: 'trackpad_pinch_zoom',
 SENSITIVITY: 'trackpad_sensitivity',
 AUTO_HIDE_BAR: 'trackpad_autohide_bar',
 },

 // WebSocket
 WS: {
 RECONNECT_DELAY: 2000, // Reconnect delay (ms)
 },

 // Voice recognition (used by WhisperEngine)
 VOICE: {
 SILENCE_TIMEOUT: 15000,
 VOLUME_THRESHOLD: 10,
 MAX_DURATION_MS: 180000,
 },

 // Quotes
 QUOTE: {
 REFRESH_HOUR: 3, // Hour to refresh quotes (3am)
 CHECK_INTERVAL: 60000, // How often to check (ms)
 },

 // Speech recognition console prefix
 LOG: {
 VOICE_PREFIX: '[VOICE]',
 WS_PREFIX: '[WS]',
 APP_PREFIX: '[APP]',
 COPY_PREFIX: '[COPY]',
 QUOTE_PREFIX: '[QUOTE]',
 },
};

// Debug flag — set to false in production
window.TRACKPAD_DEBUG = true;
