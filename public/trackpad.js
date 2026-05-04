let webSocket = null;
let statusDot = null;
let trackpad = null;
let settingsButton = null;
let micButton = null;
let dictationBox = null;
let copyButton = null;

let recognition = null;
let isListening = false;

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

function initVoice() {
  try {
    const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
    if (!SR) {
      console.error('[VOICE] No SpeechRecognition - use Chrome/Edge!');
      alert('Speech recognition only works in Chrome or Edge!');
      return;
    }

    recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = isSpanish ? 'es-ES' : 'en-US';
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      console.log('[VOICE] ✓ STARTED');
      if (micButton) micButton.classList.add('listening');
      const bottomBar = document.getElementById('bottom-bar');
      if (bottomBar) bottomBar.classList.add('recording');
      updateBottomBarVisibility();
    };

    recognition.onresult = (event) => {
      console.log('[VOICE] ✓✓✓ RESULT EVENT FIRED ✓✓✓');
      let text = '';
      
      for (let i = 0; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          text += event.results[i][0].transcript;
        }
      }
      
      console.log('[VOICE] TRANSCRIBED TEXT:', text);
      
      if (dictationBox && text.trim()) {
        const existingText = dictationBox.value.trim();
        dictationBox.value = existingText ? (existingText + ' ' + text.trim()) : text.trim();
        updateBottomBarVisibility();
      }
    };

    recognition.onerror = (event) => {
      console.error('[VOICE] ❌ ERROR:', event.error);
      alert('Speech error: ' + event.error);
    };

    recognition.onend = () => {
      console.log('[VOICE] ✓ ENDED');
      isListening = false;
      if (micButton) micButton.classList.remove('listening');
      const bottomBar = document.getElementById('bottom-bar');
      if (bottomBar) bottomBar.classList.remove('recording');
      updateBottomBarVisibility();
    };

    console.log('[VOICE] ✓ INITIALIZED SUCCESSFULLY');
  } catch (error) {
    console.error('[VOICE] ❌ INIT ERROR:', error);
    alert('Speech recognition init error: ' + error.message);
  }
}

function toggleRecording() {
  if (!recognition) {
    alert('Speech recognition not available');
    return;
  }

  if (isListening) {
    isListening = false;
    recognition.stop();
    console.log('[VOICE] STOP CLICKED');
  } else {
    try {
      console.log('[VOICE] START CLICKED');
      recognition.lang = isSpanish ? 'es-ES' : 'en-US';
      recognition.start();
      isListening = true;
      console.log('[VOICE] ✓ STARTED');
    } catch (e) {
      console.error('[VOICE] ❌ START ERROR:', e);
      alert('Error: ' + e.message);
    }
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
}

function loadSettings() {
  isScrollEnabled = localStorage.getItem('trackpad_scroll') !== 'false';
  isReverseScroll = localStorage.getItem('trackpad_reverse_scroll') === 'true';
  sensitivity = localStorage.getItem('trackpad_sensitivity') || 'normal';
  isSpanish = localStorage.getItem('trackpad_spanish') === 'true';
  isAutoHideBar = localStorage.getItem('trackpad_autohide_bar') !== 'false';
}

function initElements() {
  statusDot = document.getElementById('status-dot');
  trackpad = document.getElementById('trackpad');
  settingsButton = document.getElementById('settingsBtn');
  micButton = document.getElementById('pttBtn');
  dictationBox = document.getElementById('dictationBox');
  copyButton = document.getElementById('copyBtn');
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
