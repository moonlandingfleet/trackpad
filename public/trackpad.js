let webSocket = null;
let statusDot = null;
let trackpad = null;
let settingsButton = null;
let micButton = null;
let dictationBox = null;
let copyButton = null;

let recognition = null;
let isListening = false;

// Audio/VAD variables
let audioContext = null, analyser = null, microphone = null, animationId = null;
let silenceStartTime = null, silenceTimeout = 3000, volumeThreshold = 10, dataArray = null;

let lastTouchX = 0;
let lastTouchY = 0;
let touchStartTime = 0;
let isTap = false;
let isScrolling = false;
let lastTouchCount = 0;

let sensitivity = 'normal';
let isScrollEnabled = true;
let isReverseScroll = false;
let isSpanish = false;
let isAutoHideBar = true;

const sensitivitySpeeds = {
  sensitive: 2.0,
  normal: 1.25,
  precision: 0.35
};

function handleTouchStart(e) {
  if (!e.target.closest('#trackpad') || e.target.closest('button') || e.target.closest('textarea') || e.target.closest('#settings-panel')) {
    return;
  }

  lastTouchCount = e.touches.length;

  if (e.touches.length === 1) {
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;
    touchStartTime = Date.now();
    isTap = true;
    isScrolling = false;
  } else if (e.touches.length === 2 && isScrollEnabled) {
    lastTouchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    touchStartTime = Date.now();
    isTap = true;
    isScrolling = false;
  }
}

function handleTouchMove(e) {
  if (!e.target.closest('#trackpad') || e.target.closest('button') || e.target.closest('textarea') || e.target.closest('#settings-panel')) {
    return;
  }

  e.preventDefault();

  if (e.touches.length === 1 && !isScrolling) {
    const dx = e.touches[0].clientX - lastTouchX;
    const dy = e.touches[0].clientY - lastTouchY;
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;

    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) isTap = false;
      const speed = sensitivitySpeeds[sensitivity] || sensitivitySpeeds.normal;
      if (webSocket && webSocket.readyState === WebSocket.OPEN) {
        webSocket.send(JSON.stringify({
          type: 'move',
          dx: Math.round(dx * speed),
          dy: Math.round(dy * speed)
        }));
      }
    }
  } else if ((e.touches.length === 2 && isScrollEnabled) || (e.touches.length === 1 && isScrolling)) {
    const currentY = e.touches.length === 2 ?
      (e.touches[0].clientY + e.touches[1].clientY) / 2 :
      e.touches[0].clientY;
    const dy = currentY - lastTouchY;
    lastTouchY = currentY;

    if (Math.abs(dy) > 1.5 && webSocket && webSocket.readyState === WebSocket.OPEN) {
      const scrollDy = isReverseScroll ? -Math.round(dy) : Math.round(dy);
      webSocket.send(JSON.stringify({ type: 'scroll', dy: scrollDy }));
    }
  }
}

function handleTouchEnd(e) {
  if (lastTouchCount === 2 && isTap && Date.now() - touchStartTime < 250 && webSocket && webSocket.readyState === WebSocket.OPEN) {
    webSocket.send(JSON.stringify({ type: 'click', button: 'right' }));
    isTap = false;
    isScrolling = false;
    lastTouchCount = 0;
    return;
  }

  if (isTap && Date.now() - touchStartTime < 250 && webSocket && webSocket.readyState === WebSocket.OPEN) {
    webSocket.send(JSON.stringify({ type: 'click', button: 'left' }));
  }
  isTap = false;
  isScrolling = false;
  lastTouchCount = 0;
}

function updateBottomBarVisibility() {
  const bottomBar = document.getElementById('bottom-bar');
  if (!bottomBar) return;

  if (isAutoHideBar) {
    const hasText = dictationBox && dictationBox.value.trim().length > 0;
    if (hasText || isListening) {
      bottomBar.classList.remove('hidden');
    } else {
      bottomBar.classList.add('hidden');
    }
  } else {
    bottomBar.classList.remove('hidden');
  }
}

async function startAudioCapture() {
  try {
    microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') await audioContext.resume();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(audioContext.destination);
    dataArray = new Uint8Array(analyser.frequencyBinCount);
    animateAudio();
  } catch (e) { console.warn('[AUDIO]', e.message); }
}

function animateAudio() {
  if (!isListening) return;
  animationId = requestAnimationFrame(animateAudio);
  if (!analyser || !dataArray) return;
  analyser.getByteFrequencyData(dataArray);
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
  const vol = sum / dataArray.length;
  if (bottomBar) bottomBar.style.border = `${(1 + vol/255*3).toFixed(1)}px solid rgba(255,255,255,${(0.3+vol/255*0.7).toFixed(2)})`;
  if (vol < volumeThreshold) {
    if (!silenceStartTime) silenceStartTime = Date.now();
    else if (Date.now() - silenceStartTime > silenceTimeout) {
      silenceStartTime = null;
      if (isListening) { isListening = false; recognition.stop(); }
    }
  } else silenceStartTime = null;
}

function cleanupAudio() {
  if (microphone) { microphone.getTracks().forEach(t => t.stop()); microphone = null; }
  if (audioContext) { audioContext.close(); audioContext = null; }
  if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
  if (bottomBar) bottomBar.style.border = '';
  silenceStartTime = null;
}

function initVoice() {
  try {
    const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
    if (!SR) { alert('Speech recognition only works in Chrome or Edge!'); return; }

    recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = isSpanish ? 'es-ES' : 'en-US';

    recognition.onstart = () => {
      if (micButton) micButton.classList.add('listening');
      if (bottomBar) bottomBar.classList.add('recording');
      silenceStartTime = null;
    };

    recognition.onresult = (event) => {
      let text = '';
      for (let i = 0; i < event.results.length; i++) text += event.results[i][0].transcript;
      if (dictationBox && text.trim()) { dictationBox.value += text + ' '; updateBottomBarVisibility(); }
    };

    recognition.onend = () => {
      if (micButton) micButton.classList.remove('listening');
      if (bottomBar) bottomBar.classList.remove('recording');
      cleanupAudio();
      updateBottomBarVisibility();
      if (isListening) setTimeout(() => { try { recognition.start(); } catch(e) { isListening = false; } }, 100);
    };

  } catch (e) { alert('Speech init error: ' + e.message); }
}

function toggleRecording() {
  if (!recognition) return;
  if (isListening) {
    isListening = false;
    recognition.stop();
  } else {
    isListening = true;
    recognition.lang = isSpanish ? 'es-ES' : 'en-US';
    recognition.start();
    startAudioCapture().catch(() => {});
  }
}

function connect() {
  webSocket = new WebSocket(`ws://${window.location.host}`);

  webSocket.onopen = () => {
    console.log('[WS] Connected');
    if (statusDot) statusDot.classList.add('connected');
  };

  webSocket.onclose = () => {
    console.log('[WS] Disconnected');
    if (statusDot) statusDot.classList.remove('connected');
    setTimeout(connect, 2000);
  };

  webSocket.onerror = (e) => {
    console.error('[WS] Error:', e);
  };
}

function copyToPC() {
  const text = dictationBox ? dictationBox.value.trim() : '';
  if (!text) return;

  navigator.clipboard.writeText(text).then(() => {
    console.log('[COPY] Copied');
  }).catch(e => {
    console.error('[COPY] Error:', e);
  });

  if (webSocket && webSocket.readyState === WebSocket.OPEN) {
    webSocket.send(JSON.stringify({ type: 'clipboard', action: 'inject', content: text }));
  }
}

function toggleSettings() {
  const panel = document.getElementById('settings-panel');
  if (panel) {
    const computedStyle = window.getComputedStyle(panel);
    const isHidden = computedStyle.display === 'none';
    panel.style.display = isHidden ? 'block' : 'none';
  }
}

let lastQuoteDate = '';

async function loadQuote() {
  try {
    const res = await fetch('/points.json');
    const quotes = await res.json();
    const q = quotes[Math.floor(Math.random() * quotes.length)];
    const el = document.getElementById('quote-display');
    if (el) el.textContent = `"${q.text}"`;
    lastQuoteDate = new Date().toDateString();
  } catch (e) {
    console.error('[QUOTE] Error:', e);
  }
}

function checkQuoteRefresh() {
  const now = new Date();
  if (now.getHours() === 3 && lastQuoteDate !== now.toDateString()) {
    loadQuote();
  }
}

function saveSettings() {
  localStorage.setItem('trackpad_scroll', isScrollEnabled);
  localStorage.setItem('trackpad_reverse_scroll', isReverseScroll);
  localStorage.setItem('trackpad_sensitivity', sensitivity);
  localStorage.setItem('trackpad_spanish', isSpanish);
  localStorage.setItem('trackpad_autohide_bar', isAutoHideBar);
  localStorage.setItem('trackpad_silence_timeout', (silenceTimeout / 1000).toFixed(1));
}

function loadSettings() {
  isScrollEnabled = localStorage.getItem('trackpad_scroll') !== 'false';
  isReverseScroll = localStorage.getItem('trackpad_reverse_scroll') === 'true';
  sensitivity = localStorage.getItem('trackpad_sensitivity') || 'normal';
  isSpanish = localStorage.getItem('trackpad_spanish') === 'true';
  isAutoHideBar = localStorage.getItem('trackpad_autohide_bar') !== 'false';
  const saved = parseFloat(localStorage.getItem('trackpad_silence_timeout'));
  silenceTimeout = saved ? saved * 1000 : 3000;
}

function initElements() {
  statusDot = document.getElementById('status-dot');
  trackpad = document.getElementById('trackpad');
  settingsButton = document.getElementById('settingsBtn');
  micButton = document.getElementById('pttBtn');
  dictationBox = document.getElementById('dictationBox');
  bottomBar = document.getElementById('bottom-bar');
  copyButton = document.getElementById('copyBtn');
  clearButton = document.getElementById('clearBtn');
  silenceTimeoutSlider = document.getElementById('silence-timeout');
  silenceValueDisplay = document.getElementById('silence-value');
}

function attachEventListeners() {
  if (trackpad) {
    trackpad.addEventListener('touchstart', handleTouchStart, { passive: false });
    trackpad.addEventListener('touchmove', handleTouchMove, { passive: false });
    trackpad.addEventListener('touchend', handleTouchEnd, { passive: false });
  }

  if (micButton) {
    micButton.addEventListener('click', toggleRecording);
  }

  if (copyButton) {
    copyButton.addEventListener('click', copyToPC);
  }

  if (clearButton) {
    clearButton.addEventListener('click', () => {
      if (dictationBox) { dictationBox.value = ''; updateBottomBarVisibility(); }
    });
  }

  if (settingsButton) {
    settingsButton.addEventListener('click', toggleSettings);
  }

  const scrollToggle = document.getElementById('scroll-toggle');
  if (scrollToggle) {
    scrollToggle.checked = isScrollEnabled;
    scrollToggle.addEventListener('change', (e) => {
      isScrollEnabled = e.target.checked;
      saveSettings();
    });
  }

  const reverseScrollToggle = document.getElementById('reverse-scroll-toggle');
  if (reverseScrollToggle) {
    reverseScrollToggle.checked = isReverseScroll;
    reverseScrollToggle.addEventListener('change', (e) => {
      isReverseScroll = e.target.checked;
      saveSettings();
    });
  }

  const spanishToggle = document.getElementById('spanish-toggle');
  if (spanishToggle) {
    spanishToggle.checked = isSpanish;
    spanishToggle.addEventListener('change', (e) => {
      isSpanish = e.target.checked;
      saveSettings();
    });
  }

  const autohideBarToggle = document.getElementById('autohide-bar-toggle');
  if (autohideBarToggle) {
    autohideBarToggle.checked = isAutoHideBar;
    autohideBarToggle.addEventListener('change', (e) => {
      isAutoHideBar = e.target.checked;
      saveSettings();
      updateBottomBarVisibility();
    });
  }

  if (silenceTimeoutSlider && silenceValueDisplay) {
    silenceTimeoutSlider.value = silenceTimeout / 1000;
    silenceValueDisplay.textContent = (silenceTimeout / 1000).toFixed(1) + 's';
    silenceTimeoutSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      silenceTimeout = val * 1000;
      silenceValueDisplay.textContent = val.toFixed(1) + 's';
    });
    silenceTimeoutSlider.addEventListener('change', saveSettings);
  }

  const sensitivitySensitive = document.getElementById('sensitivity-sensitive');
  const sensitivityNormal = document.getElementById('sensitivity-normal');
  const sensitivityPrecision = document.getElementById('sensitivity-precision');

  if (sensitivity === 'sensitive' && sensitivitySensitive) sensitivitySensitive.checked = true;
  if (sensitivity === 'normal' && sensitivityNormal) sensitivityNormal.checked = true;
  if (sensitivity === 'precision' && sensitivityPrecision) sensitivityPrecision.checked = true;

  const sensitivityRadios = [sensitivitySensitive, sensitivityNormal, sensitivityPrecision];
  sensitivityRadios.forEach(radio => {
    if (radio) {
      radio.addEventListener('change', (e) => {
        sensitivity = e.target.value;
        saveSettings();
      });
    }
  });

  if (dictationBox) {
    dictationBox.addEventListener('input', () => {
      updateBottomBarVisibility();
    });
  }

  document.addEventListener('click', (e) => {
    const panel = document.getElementById('settings-panel');
    if (panel && panel.style.display === 'block') {
      if (!panel.contains(e.target) && e.target !== settingsButton && !e.target.closest('#settingsBtn')) {
        panel.style.display = 'none';
      }
    }
  });
}

function init() {
  console.log('[APP] STARTING');
  initElements();
  loadSettings();
  attachEventListeners();
  initVoice();
  loadQuote();
  connect();
  updateBottomBarVisibility();
  setInterval(checkQuoteRefresh, 60000);
  console.log('[APP] ✓ READY');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
