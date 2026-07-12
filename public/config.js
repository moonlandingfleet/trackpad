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
 PINCH_MIN: 5, // Minimum pinch distance change to register zoom
 ZOOM_SENSITIVITY: 0.005, // Zoom sensitivity multiplier
 },

 // Mouse sensitivity multipliers
 SENSITIVITY: {
 sensitive: 2.0,
 normal: 1.25,
 precision: 0.35,
 },

 // Default settings
 DEFAULTS: {
 scrollEnabled: true,
 reverseScroll: false,
 horizontalScrollEnabled: true,
 pinchZoomEnabled: true,
 sensitivity: 'normal',
 spanish: false,
 autoHideBar: true,
 },

 // LocalStorage keys
 STORAGE_KEYS: {
 SCROLL: 'trackpad_scroll',
 REVERSE_SCROLL: 'trackpad_reverse_scroll',
 HORIZONTAL_SCROLL: 'trackpad_horizontal_scroll',
 PINCH_ZOOM: 'trackpad_pinch_zoom',
 SENSITIVITY: 'trackpad_sensitivity',
 SPANISH: 'trackpad_spanish',
 AUTO_HIDE_BAR: 'trackpad_autohide_bar',
 },

 // WebSocket
 WS: {
 RECONNECT_DELAY: 2000, // Reconnect delay (ms)
 },

 // Voice recognition (used by WhisperEngine)
 VOICE: {
 LANG_EN: 'en-US',
 LANG_ES: 'es-ES',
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
