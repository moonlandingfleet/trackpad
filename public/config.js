/**
 * Trackpad Configuration
 * Centralized constants, thresholds, and settings.
 * No logic here — just configuration values.
 */

const CONFIG = {
  // Touch thresholds (pixels / ms)
  TOUCH: {
    MOVE_MIN: 0.1,           // Minimum movement to register
    TAP_MAX_DISTANCE: 1,      // Max movement to still count as tap
    TAP_MAX_DURATION: 250,    // Max touch duration for tap (ms)
    SCROLL_MIN: 0.5,          // Minimum scroll movement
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
    sensitivity: 'normal',
    spanish: false,
    autoHideBar: true,
  },

  // LocalStorage keys
  STORAGE_KEYS: {
    SCROLL: 'trackpad_scroll',
    REVERSE_SCROLL: 'trackpad_reverse_scroll',
    SENSITIVITY: 'trackpad_sensitivity',
    SPANISH: 'trackpad_spanish',
    AUTO_HIDE_BAR: 'trackpad_autohide_bar',
  },

  // WebSocket
  WS: {
    RECONNECT_DELAY: 2000,   // Reconnect delay (ms)
  },

  // Voice recognition
  VOICE: {
    LANG_EN: 'en-US',
    LANG_ES: 'es-ES',
    CONTINUOUS: true,
    INTERIM_RESULTS: true,
    MAX_ALTERNATIVES: 1,
    SILENCE_TIMEOUT: 3000,
    VOLUME_THRESHOLD: 10,
  },

  // Quotes
  QUOTE: {
    REFRESH_HOUR: 3,         // Hour to refresh quotes (3am)
    CHECK_INTERVAL: 60000,   // How often to check (ms)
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
