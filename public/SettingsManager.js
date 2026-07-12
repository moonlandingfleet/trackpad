class SettingsManager {
 constructor() {
 this.settings = {
 isScrollEnabled: CONFIG.DEFAULTS.scrollEnabled,
 isReverseScroll: CONFIG.DEFAULTS.reverseScroll,
 isHorizontalScrollEnabled: CONFIG.DEFAULTS.horizontalScrollEnabled,
 isPinchZoomEnabled: CONFIG.DEFAULTS.pinchZoomEnabled,
 sensitivity: CONFIG.DEFAULTS.sensitivity,
 isSpanish: CONFIG.DEFAULTS.spanish,
 isAutoHideBar: CONFIG.DEFAULTS.autoHideBar,
 };
 this._loadSettings();
 }

 _loadSettings() {
 this.settings.isScrollEnabled = localStorage.getItem(CONFIG.STORAGE_KEYS.SCROLL) !== 'false';
 this.settings.isReverseScroll = localStorage.getItem(CONFIG.STORAGE_KEYS.REVERSE_SCROLL) === 'true';
 this.settings.isHorizontalScrollEnabled = localStorage.getItem(CONFIG.STORAGE_KEYS.HORIZONTAL_SCROLL) !== 'false';
 this.settings.isPinchZoomEnabled = localStorage.getItem(CONFIG.STORAGE_KEYS.PINCH_ZOOM) !== 'false';
 this.settings.sensitivity = localStorage.getItem(CONFIG.STORAGE_KEYS.SENSITIVITY) || CONFIG.DEFAULTS.sensitivity;
 this.settings.isSpanish = localStorage.getItem(CONFIG.STORAGE_KEYS.SPANISH) === 'true';
 this.settings.isAutoHideBar = localStorage.getItem(CONFIG.STORAGE_KEYS.AUTO_HIDE_BAR) !== 'false';
 }

 _saveSettings() {
 localStorage.setItem(CONFIG.STORAGE_KEYS.SCROLL, this.settings.isScrollEnabled);
 localStorage.setItem(CONFIG.STORAGE_KEYS.REVERSE_SCROLL, this.settings.isReverseScroll);
 localStorage.setItem(CONFIG.STORAGE_KEYS.HORIZONTAL_SCROLL, this.settings.isHorizontalScrollEnabled);
 localStorage.setItem(CONFIG.STORAGE_KEYS.PINCH_ZOOM, this.settings.isPinchZoomEnabled);
 localStorage.setItem(CONFIG.STORAGE_KEYS.SENSITIVITY, this.settings.sensitivity);
 localStorage.setItem(CONFIG.STORAGE_KEYS.SPANISH, this.settings.isSpanish);
 localStorage.setItem(CONFIG.STORAGE_KEYS.AUTO_HIDE_BAR, this.settings.isAutoHideBar);
 }

 applySettingsToUI(elements) {
 if (elements.scrollToggle) elements.scrollToggle.checked = this.settings.isScrollEnabled;
 if (elements.reverseScrollToggle) elements.reverseScrollToggle.checked = this.settings.isReverseScroll;
 if (elements.horizontalScrollToggle) elements.horizontalScrollToggle.checked = this.settings.isHorizontalScrollEnabled;
 if (elements.pinchZoomToggle) elements.pinchZoomToggle.checked = this.settings.isPinchZoomEnabled;
 if (elements.spanishToggle) elements.spanishToggle.checked = this.settings.isSpanish;
 if (elements.autohideBarToggle) elements.autohideBarToggle.checked = this.settings.isAutoHideBar;

 const radios = [
 { el: elements.sensitivitySensitive, val: 'sensitive' },
 { el: elements.sensitivityNormal, val: 'normal' },
 { el: elements.sensitivityPrecision, val: 'precision' },
 ];
 radios.forEach(({ el, val }) => {
 if (el) el.checked = (this.settings.sensitivity === val);
 });
 }

 bindToggle(element, settingKey, onSettingChange) {
 if (!element) return;
 element.addEventListener('change', (e) => {
 this.settings[settingKey] = e.target.checked;
 this._saveSettings();
 if (onSettingChange) onSettingChange(settingKey, e.target.checked);
 });
 }

 bindRadios(radios, onSettingChange) {
 radios.forEach((radio) => {
 if (radio) {
 radio.addEventListener('change', (e) => {
 if (e.target.checked) {
 this.settings.sensitivity = e.target.value;
 this._saveSettings();
 if (onSettingChange) onSettingChange('sensitivity', e.target.value);
 }
 });
 }
 });
 }

 getSettings() {
 return { ...this.settings };
 }
}

// Expose to global scope
if (typeof window !== 'undefined') {
 window.SettingsManager = SettingsManager;
}
