// Popup settings script

// const apiKeyInput = document.getElementById('api-key-input');  // AI feature disabled
// const saveBtn = document.getElementById('save-btn');            // AI feature disabled
// const apiStatusDot = document.getElementById('api-status-dot');// AI feature disabled
// const apiStatusText = document.getElementById('api-status-text');// AI feature disabled
const shortcutDisplay = document.getElementById('shortcut-display');
const changeShortcutBtn = document.getElementById('change-shortcut');

// Detect platform for shortcut display
const isMac = navigator.platform.toUpperCase().includes('MAC');

function renderShortcutKeys() {
  const keys = isMac
    ? ['⌘', 'Shift', 'Space']
    : ['Ctrl', 'Shift', 'Space'];

  shortcutDisplay.innerHTML = '';
  keys.forEach(key => {
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    shortcutDisplay.appendChild(kbd);
  });
}

// AI feature disabled — API key load/save commented out
// function setApiStatus(hasKey) { ... }
// chrome.storage.sync.get([...], ...) — disabled
// saveBtn.addEventListener(...) — disabled
// apiKeyInput.addEventListener(...) — disabled

// Change shortcut
changeShortcutBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// Init
renderShortcutKeys();
