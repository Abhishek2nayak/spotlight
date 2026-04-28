// Content script for Spotlight extension
// Uses Shadow DOM to prevent style conflicts with host page

(function () {
  'use strict';

  if (window.__spotlightInitialized) return;
  window.__spotlightInitialized = true;

  let shadowHost = null;
  let shadowRoot = null;
  let isVisible = false;

  // ─── Shadow DOM setup ────────────────────────────────────────────────────

  function ensureOverlay() {
    if (shadowHost) return;

    shadowHost = document.createElement('div');
    shadowHost.id = 'spotlight-shadow-host';
    shadowHost.style.cssText = [
      'position:fixed', 'top:0', 'left:0',
      'width:0', 'height:0',
      'z-index:2147483647',
      'pointer-events:none'
    ].join(';');

    shadowRoot = shadowHost.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = SPOTLIGHT_CSS;
    shadowRoot.appendChild(style);

    const overlay = document.createElement('div');
    overlay.id = 'spotlight-overlay';
    overlay.innerHTML = SPOTLIGHT_HTML;
    shadowRoot.appendChild(overlay);

    document.body.appendChild(shadowHost);
    initLogic();
  }

  function showOverlay() {
    ensureOverlay();
    shadowHost.style.pointerEvents = 'auto';
    isVisible = true;

    const overlay = shadowRoot.getElementById('spotlight-overlay');
    overlay.style.display = 'flex';

    // Double rAF to trigger CSS transition
    requestAnimationFrame(() => requestAnimationFrame(() => {
      overlay.classList.add('spotlight-visible');
    }));

    onOpen();
  }

  function hideOverlay() {
    if (!isVisible) return;
    const overlay = shadowRoot.getElementById('spotlight-overlay');
    overlay.classList.remove('spotlight-visible');
    overlay.classList.add('spotlight-hiding');
    isVisible = false;

    setTimeout(() => {
      overlay.style.display = 'none';
      overlay.classList.remove('spotlight-hiding');
      shadowHost.style.pointerEvents = 'none';
    }, 200);
  }

  // ─── Message listener ─────────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'TOGGLE_SPOTLIGHT') {
      isVisible ? hideOverlay() : showOverlay();
      sendResponse({ success: true });
    }
  });

  // ─── Messaging helpers ────────────────────────────────────────────────────

  function sendMsg(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
        else resolve(response || {});
      });
    });
  }

  // ─── State ────────────────────────────────────────────────────────────────

  let allTabs = [];
  let allBookmarks = [];
  let recentSearches = [];
  // let apiKey = '';  // AI feature disabled
  let selectedIndex = -1;
  let navigableItems = []; // { el, data, type }
  let searchTimer = null;
  // let aiDebounceTimer = null;  // AI feature disabled
  // let aiAbortController = null;  // AI feature disabled

  // ─── On palette open ──────────────────────────────────────────────────────

  async function onOpen() {
    const input = shadowRoot.getElementById('spotlight-input');
    input.value = '';

    // Fetch fresh data every open
    try {
      const [tabsRes, bookmarksRes, recentRes] = await Promise.all([
        sendMsg({ type: 'GET_TABS' }),
        sendMsg({ type: 'GET_BOOKMARKS' }),
        sendMsg({ type: 'GET_RECENT_SEARCHES' }),
        // sendMsg({ type: 'GET_API_KEY' })  // AI feature disabled
      ]);
      allTabs = tabsRes.tabs || [];
      allBookmarks = bookmarksRes.bookmarks || [];
      recentSearches = recentRes.recentSearches || [];
      // apiKey = keyRes.apiKey || '';  // AI feature disabled
    } catch (e) {
      console.warn('Spotlight: data fetch error', e);
    }

    renderResults('');
    input.focus();
  }

  // ─── Search ───────────────────────────────────────────────────────────────

  function score(text, q) {
    if (!text) return -1;
    const t = text.toLowerCase();
    if (t === q) return 3;
    if (t.startsWith(q)) return 2;
    if (t.includes(q)) return 1;
    return -1;
  }

  function filterAndSort(items, q) {
    return items
      .map(item => ({ item, s: Math.max(score(item.title, q), score(item.url, q)) }))
      .filter(({ s }) => s >= 0)
      .sort((a, b) => b.s - a.s)
      .map(({ item }) => item);
  }

  // ─── Rendering ────────────────────────────────────────────────────────────

  function getFaviconUrl(url, favIconUrl) {
    if (favIconUrl && favIconUrl.startsWith('http')) return favIconUrl;
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    } catch { return ''; }
  }

  function makeFavicon(url, favIconUrl) {
    const src = getFaviconUrl(url, favIconUrl);
    if (!src) return makeFaviconPlaceholder();
    const img = document.createElement('img');
    img.className = 'sp-favicon';
    img.src = src;
    img.onerror = () => img.replaceWith(makeFaviconPlaceholder());
    return img;
  }

  function makeFaviconPlaceholder() {
    const d = document.createElement('div');
    d.className = 'sp-favicon sp-favicon-ph';
    return d;
  }

  function makeResultItem(data, type, index) {
    const el = document.createElement('div');
    el.className = 'sp-item';
    el.dataset.index = index;

    el.appendChild(makeFavicon(data.url, data.favIconUrl || ''));

    const text = document.createElement('div');
    text.className = 'sp-item-text';
    text.innerHTML = `
      <div class="sp-item-title">${escHtml(data.title || data.url)}</div>
      <div class="sp-item-url">${escHtml(data.url)}</div>
    `;
    el.appendChild(text);

    if (type === 'tab') {
      const badge = document.createElement('span');
      badge.className = 'sp-badge';
      badge.textContent = 'TAB';
      el.appendChild(badge);
    }

    el.addEventListener('click', () => activate(data, type));
    el.addEventListener('mouseenter', () => setSelected(index));
    return el;
  }

  function makeWebSearchItem(query, index) {
    const item = document.createElement('div');
    item.className = 'sp-item sp-web-search';
    item.dataset.index = index;

    // Google "G" favicon
    const icon = document.createElement('img');
    icon.className = 'sp-favicon';
    icon.src = 'https://www.google.com/s2/favicons?domain=google.com&sz=32';
    icon.onerror = () => icon.replaceWith(makeFaviconPlaceholder());
    item.appendChild(icon);

    const text = document.createElement('div');
    text.className = 'sp-item-text';
    text.innerHTML = `
      <div class="sp-item-title">Search Google for "<strong>${escHtml(query)}</strong>"</div>
      <div class="sp-item-url">google.com/search?q=${escHtml(query)}</div>
    `;
    item.appendChild(text);

    const badge = document.createElement('span');
    badge.className = 'sp-badge sp-badge-web';
    badge.textContent = 'WEB';
    item.appendChild(badge);

    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    item.addEventListener('click', () => activate({ url }, 'web'));
    item.addEventListener('mouseenter', () => setSelected(index));
    return item;
  }

  function renderResults(query) {
    // cancelAI();  // AI feature disabled

    const q = query.trim().toLowerCase();
    // const isAI = query.trim().startsWith('?') || query.trim().startsWith('ai:');  // AI feature disabled
    const results = shadowRoot.getElementById('spotlight-results');
    // const existingAI = shadowRoot.getElementById('sp-ai-section');  // AI feature disabled
    // if (existingAI) existingAI.remove();  // AI feature disabled

    results.innerHTML = '';
    navigableItems = [];
    selectedIndex = -1;

    // ── AI mode ──
    // if (isAI) {
    //   const aiQuery = query.trim().replace(/^(\?|ai:)\s*/, '');
    //   if (aiQuery) renderAISection(aiQuery);
    //   return;
    // }

    // ── Empty: show all open tabs + recent searches ──
    if (!q) {
      if (allTabs.length > 0) {
        results.appendChild(el('div', 'sp-section-header', 'OPEN TABS'));
        allTabs.forEach(tab => {
          const itemEl = makeResultItem(tab, 'tab', navigableItems.length);
          results.appendChild(itemEl);
          navigableItems.push({ el: itemEl, data: tab, type: 'tab' });
        });
      }

      if (recentSearches.length > 0) {
        results.appendChild(el('div', 'sp-section-header', 'RECENT SEARCHES'));
        recentSearches.forEach(s => {
          const item = el('div', 'sp-recent-item', escHtml(s));
          item.addEventListener('click', () => {
            shadowRoot.getElementById('spotlight-input').value = s;
            renderResults(s);
          });
          results.appendChild(item);
        });
      }

      if (!allTabs.length && !recentSearches.length) {
        results.appendChild(el('div', 'sp-empty', 'Start typing to search tabs, bookmarks, or the web'));
      }

      if (navigableItems.length > 0) setSelected(0);
      return;
    }

    // ── Filtered search ──
    const tabs = filterAndSort(allTabs, q).slice(0, 5);
    const bookmarks = filterAndSort(allBookmarks, q).slice(0, 5);
    let idx = 0;

    if (tabs.length) {
      results.appendChild(el('div', 'sp-section-header', 'TABS'));
      tabs.forEach(tab => {
        const itemEl = makeResultItem(tab, 'tab', idx);
        results.appendChild(itemEl);
        navigableItems.push({ el: itemEl, data: tab, type: 'tab' });
        idx++;
      });
    }

    if (bookmarks.length) {
      results.appendChild(el('div', 'sp-section-header', 'BOOKMARKS'));
      bookmarks.forEach(bm => {
        const itemEl = makeResultItem(bm, 'bookmark', idx);
        results.appendChild(itemEl);
        navigableItems.push({ el: itemEl, data: bm, type: 'bookmark' });
        idx++;
      });
    }

    // "Search Google" fallback — always shown at the bottom when there's a query
    const searchItem = makeWebSearchItem(query.trim(), idx);
    if (!tabs.length && !bookmarks.length) {
      results.appendChild(searchItem);
    } else {
      results.appendChild(el('div', 'sp-section-header', 'WEB'));
      results.appendChild(searchItem);
    }
    navigableItems.push({
      el: searchItem,
      data: { url: `https://www.google.com/search?q=${encodeURIComponent(query.trim())}` },
      type: 'web'
    });

    // Result count
    const parts = [];
    if (tabs.length) parts.push(`${tabs.length} tab${tabs.length !== 1 ? 's' : ''}`);
    if (bookmarks.length) parts.push(`${bookmarks.length} bookmark${bookmarks.length !== 1 ? 's' : ''}`);
    if (parts.length) {
      const count = el('div', 'sp-count', parts.join(' · '));
      results.prepend(count);
    }

    if (navigableItems.length > 0) setSelected(0);
  }

  // ─── AI section ───────────────────────────────────────────────────────────

  // function renderAISection(query) {
  //   const panel = shadowRoot.getElementById('spotlight-panel');
  //   const section = document.createElement('div');
  //   section.id = 'sp-ai-section';
  //   section.className = 'sp-ai-section';
  //   section.innerHTML = `
  //     <div class="sp-ai-label"><span class="sp-spinner"></span> AI ANSWER</div>
  //     <div class="sp-ai-answer">Asking Claude…</div>
  //   `;
  //   panel.appendChild(section);

  //   if (!apiKey) {
  //     section.querySelector('.sp-ai-answer').textContent = '';
  //     const w = el('div', 'sp-ai-warn', 'No API key set. Click the extension icon to add your Anthropic API key.');
  //     section.appendChild(w);
  //     section.querySelector('.sp-spinner').style.display = 'none';
  //     return;
  //   }

  //   if (aiDebounceTimer) clearTimeout(aiDebounceTimer);
  //   aiDebounceTimer = setTimeout(() => callClaude(query, section), 800);
  // }

  // function cancelAI() {
  //   if (aiDebounceTimer) { clearTimeout(aiDebounceTimer); aiDebounceTimer = null; }
  //   if (aiAbortController) { aiAbortController.abort(); aiAbortController = null; }
  // }

  // async function callClaude(query, section) {
  //   aiAbortController = new AbortController();
  //   const answerEl = section.querySelector('.sp-ai-answer');
  //   const spinnerEl = section.querySelector('.sp-spinner');

  //   try {
  //     const res = await fetch('https://api.anthropic.com/v1/messages', {
  //       method: 'POST',
  //       signal: aiAbortController.signal,
  //       headers: {
  //         'Content-Type': 'application/json',
  //         'x-api-key': apiKey,
  //         'anthropic-version': '2023-06-01',
  //         'anthropic-dangerous-direct-browser-access': 'true'
  //       },
  //       body: JSON.stringify({
  //         model: 'claude-sonnet-4-20250514',
  //         max_tokens: 500,
  //         system: 'You are a helpful assistant embedded in a browser tab manager. Answer concisely in 2-3 sentences. The user may ask about their tabs, the web, or anything else.',
  //         messages: [{ role: 'user', content: query }]
  //       })
  //     });

  //     if (!res.ok) {
  //       const errData = await res.json().catch(() => ({}));
  //       throw new Error(errData.error?.message || `API error ${res.status}`);
  //     }

  //     const data = await res.json();
  //     const text = data.content?.[0]?.text || 'No response received.';
  //     if (spinnerEl) spinnerEl.style.display = 'none';
  //     answerEl.textContent = text;
  //   } catch (err) {
  //     if (err.name === 'AbortError') return;
  //     if (spinnerEl) spinnerEl.style.display = 'none';
  //     answerEl.textContent = '';
  //     section.appendChild(el('div', 'sp-ai-warn', `Error: ${err.message}`));
  //   }
  // }

  // ─── Keyboard navigation ──────────────────────────────────────────────────

  function setSelected(index) {
    if (!navigableItems.length) return;
    if (index < 0) index = navigableItems.length - 1;
    if (index >= navigableItems.length) index = 0;

    if (selectedIndex >= 0 && navigableItems[selectedIndex]) {
      navigableItems[selectedIndex].el.classList.remove('selected');
    }
    selectedIndex = index;
    navigableItems[index].el.classList.add('selected');
    navigableItems[index].el.scrollIntoView({ block: 'nearest' });
  }

  async function activate(data, type) {
    const q = shadowRoot.getElementById('spotlight-input').value.trim();
    if (q && !q.startsWith('?') && !q.startsWith('ai:')) {
      sendMsg({ type: 'SAVE_RECENT_SEARCH', query: q }).catch(() => {});
    }
    if (type === 'tab') {
      await sendMsg({ type: 'SWITCH_TAB', tabId: data.id, windowId: data.windowId }).catch(() => {});
    } else {
      await sendMsg({ type: 'OPEN_URL', url: data.url }).catch(() => {});
    }
    // 'web' falls through to OPEN_URL above
    hideOverlay();
  }

  // ─── Logic init (runs once after shadow DOM is ready) ────────────────────

  function initLogic() {
    const input = shadowRoot.getElementById('spotlight-input');
    const overlay = shadowRoot.getElementById('spotlight-overlay');
    const panel = shadowRoot.getElementById('spotlight-panel');
    const dismissBtn = shadowRoot.getElementById('spotlight-dismiss');

    input.addEventListener('input', () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderResults(input.value), 80);
    });

    // Block keyboard events from bubbling OUT of the shadow DOM to the host page.
    // Attached on the overlay (top of shadow tree) so events bubble up from the
    // input → our keydown handler runs first → then stopped here before reaching
    // Zoho Mail / Gmail / etc. global listeners.
    const blockHostKeys = (e) => e.stopPropagation();
    overlay.addEventListener('keydown',  blockHostKeys);
    overlay.addEventListener('keyup',    blockHostKeys);
    overlay.addEventListener('keypress', blockHostKeys);

    input.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowDown': e.preventDefault(); setSelected(selectedIndex + 1); break;
        case 'ArrowUp':   e.preventDefault(); setSelected(selectedIndex - 1); break;
        case 'Tab':       e.preventDefault(); setSelected(e.shiftKey ? selectedIndex - 1 : selectedIndex + 1); break;
        case 'Enter':
          e.preventDefault();
          if (selectedIndex >= 0 && navigableItems[selectedIndex]) {
            const { data, type } = navigableItems[selectedIndex];
            activate(data, type);
          }
          break;
        case 'Escape': e.preventDefault(); hideOverlay(); break;
      }
    });

    dismissBtn.addEventListener('click', hideOverlay);

    // Click outside panel closes overlay
    overlay.addEventListener('click', (e) => { if (e.target === overlay) hideOverlay(); });
    panel.addEventListener('click', (e) => e.stopPropagation());
  }

  // ─── Tiny DOM helpers ─────────────────────────────────────────────────────

  function el(tag, className, html) {
    const e = document.createElement(tag);
    e.className = className;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ─── HTML template ────────────────────────────────────────────────────────

  const SPOTLIGHT_HTML = `
    <div id="spotlight-panel">
      <div class="sp-input-row">
        <svg class="sp-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <input id="spotlight-input" type="text"
          placeholder="Search tabs and bookmarks..."
          autocomplete="off" spellcheck="false" />
        <button id="spotlight-dismiss" aria-label="Close">✕</button>
      </div>
      <div id="spotlight-results"></div>
    </div>
  `;

  // ─── CSS ──────────────────────────────────────────────────────────────────

  const SPOTLIGHT_CSS = `
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    #spotlight-overlay {
      display: none;
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0,0,0,0.35);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      justify-content: center;
      align-items: flex-start;
      padding-top: 15vh;
      z-index: 2147483647;
      opacity: 0;
      transition: opacity 180ms ease;
    }
    #spotlight-overlay.spotlight-visible  { opacity: 1; }
    #spotlight-overlay.spotlight-hiding   { opacity: 0; }

    #spotlight-panel {
      width: 620px;
      max-height: 480px;
      background: rgba(255,255,255,0.88);
      backdrop-filter: blur(24px) saturate(180%);
      -webkit-backdrop-filter: blur(24px) saturate(180%);
      border-radius: 14px;
      border: 1px solid rgba(255,255,255,0.6);
      box-shadow: 0 32px 64px rgba(0,0,0,0.3), 0 0 0 0.5px rgba(0,0,0,0.1);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: translateY(-12px) scale(0.97);
      opacity: 0;
      transition: transform 200ms ease-out, opacity 200ms ease-out;
    }
    #spotlight-overlay.spotlight-visible #spotlight-panel {
      transform: translateY(0) scale(1);
      opacity: 1;
    }
    #spotlight-overlay.spotlight-hiding #spotlight-panel {
      transform: translateY(-12px) scale(0.97);
      opacity: 0;
    }

    @media (prefers-color-scheme: dark) {
      #spotlight-panel {
        background: rgba(30,30,32,0.92);
        border-color: rgba(255,255,255,0.12);
      }
    }

    /* Input row */
    .sp-input-row {
      display: flex;
      align-items: center;
      padding: 0 16px;
      gap: 10px;
      border-bottom: 1px solid rgba(0,0,0,0.08);
      flex-shrink: 0;
    }
    @media (prefers-color-scheme: dark) {
      .sp-input-row { border-bottom-color: rgba(255,255,255,0.09); }
    }

    .sp-search-icon {
      flex-shrink: 0;
      width: 18px; height: 18px;
      color: rgba(0,0,0,0.35);
    }
    @media (prefers-color-scheme: dark) { .sp-search-icon { color: rgba(255,255,255,0.3); } }

    #spotlight-input {
      flex: 1;
      border: none;
      background: transparent;
      outline: none;
      font-size: 18px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: rgba(0,0,0,0.87);
      padding: 16px 0;
      caret-color: rgb(0,102,255);
    }
    #spotlight-input::placeholder { color: rgba(0,0,0,0.32); font-size: 16px; }
    @media (prefers-color-scheme: dark) {
      #spotlight-input { color: rgba(255,255,255,0.9); }
      #spotlight-input::placeholder { color: rgba(255,255,255,0.28); }
    }

    #spotlight-dismiss {
      flex-shrink: 0;
      background: none;
      border: none;
      cursor: pointer;
      padding: 0;
      color: rgba(0,0,0,0.38);
      font-size: 16px;
      width: 26px; height: 26px;
      border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      transition: background 120ms;
    }
    #spotlight-dismiss:hover { background: rgba(0,0,0,0.06); }
    @media (prefers-color-scheme: dark) {
      #spotlight-dismiss { color: rgba(255,255,255,0.38); }
      #spotlight-dismiss:hover { background: rgba(255,255,255,0.08); }
    }

    /* Results list */
    #spotlight-results {
      overflow-y: auto;
      max-height: 380px;
      padding: 6px 8px 8px;
    }
    #spotlight-results::-webkit-scrollbar { width: 6px; }
    #spotlight-results::-webkit-scrollbar-track { background: transparent; }
    #spotlight-results::-webkit-scrollbar-thumb {
      background: rgba(0,0,0,0.14);
      border-radius: 3px;
    }
    @media (prefers-color-scheme: dark) {
      #spotlight-results::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.14); }
    }

    .sp-section-header {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(0,0,0,0.38);
      padding: 8px 8px 4px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    @media (prefers-color-scheme: dark) { .sp-section-header { color: rgba(255,255,255,0.35); } }

    .sp-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 8px;
      height: 44px;
      border-radius: 8px;
      cursor: pointer;
      transition: background 80ms;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    .sp-item:hover    { background: rgba(0,82,204,0.10); }
    .sp-item.selected { background: rgb(0,102,255) !important; }
    .sp-item.selected .sp-item-title { color: #fff !important; }
    .sp-item.selected .sp-item-url   { color: rgba(255,255,255,0.65) !important; }
    .sp-item.selected .sp-badge      { background: rgba(255,255,255,0.2); color: #fff; }

    .sp-favicon {
      width: 16px; height: 16px;
      flex-shrink: 0;
      border-radius: 3px;
      object-fit: contain;
    }
    .sp-favicon-ph {
      background: rgba(0,0,0,0.08);
    }
    @media (prefers-color-scheme: dark) { .sp-favicon-ph { background: rgba(255,255,255,0.08); } }

    .sp-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .sp-item-title {
      font-size: 14px; font-weight: 500;
      color: rgba(0,0,0,0.87);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .sp-item-url {
      font-size: 11px;
      color: rgba(0,0,0,0.38);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    @media (prefers-color-scheme: dark) {
      .sp-item-title { color: rgba(255,255,255,0.9); }
      .sp-item-url   { color: rgba(255,255,255,0.35); }
    }

    .sp-badge {
      font-size: 9px;
      font-weight: 600;
      letter-spacing: 0.05em;
      background: rgba(0,102,255,0.1);
      color: rgb(0,102,255);
      padding: 2px 5px;
      border-radius: 4px;
      flex-shrink: 0;
    }

    .sp-count {
      font-size: 11px;
      color: rgba(0,0,0,0.32);
      padding: 4px 8px 2px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    @media (prefers-color-scheme: dark) { .sp-count { color: rgba(255,255,255,0.3); } }

    .sp-empty {
      text-align: center;
      padding: 28px 16px;
      color: rgba(0,0,0,0.32);
      font-size: 14px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    @media (prefers-color-scheme: dark) { .sp-empty { color: rgba(255,255,255,0.3); } }

    /* Recent searches */
    .sp-recent-item {
      display: flex;
      align-items: center;
      padding: 0 8px;
      height: 36px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 13px;
      color: rgba(0,0,0,0.6);
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      transition: background 80ms;
    }
    .sp-recent-item:hover { background: rgba(0,82,204,0.08); }
    @media (prefers-color-scheme: dark) {
      .sp-recent-item { color: rgba(255,255,255,0.5); }
    }

    /* AI section */
    #sp-ai-section {
      background: rgba(0,82,204,0.06);
      border-top: 1px solid rgba(0,0,0,0.06);
      border-left: 3px solid rgb(0,102,255);
      padding: 14px 16px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      flex-shrink: 0;
      max-height: 200px;
      overflow-y: auto;
    }
    @media (prefers-color-scheme: dark) {
      #sp-ai-section {
        background: rgba(0,82,204,0.12);
        border-top-color: rgba(255,255,255,0.07);
      }
    }

    .sp-ai-label {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgb(0,102,255);
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      gap: 7px;
    }

    .sp-ai-answer {
      font-size: 13px;
      line-height: 1.65;
      color: rgba(0,0,0,0.8);
      white-space: pre-wrap;
      word-break: break-word;
    }
    @media (prefers-color-scheme: dark) { .sp-ai-answer { color: rgba(255,255,255,0.85); } }

    .sp-ai-warn {
      font-size: 12px;
      color: rgb(200,50,50);
      margin-top: 4px;
    }

    /* Web search badge */
    .sp-badge-web {
      background: rgba(234,67,53,0.1);
      color: rgb(234,67,53);
    }
    .sp-item.selected .sp-badge-web {
      background: rgba(255,255,255,0.2);
      color: #fff;
    }

    /* Spinner */
    .sp-spinner {
      display: inline-block;
      width: 12px; height: 12px;
      border: 2px solid rgba(0,102,255,0.25);
      border-top-color: rgb(0,102,255);
      border-radius: 50%;
      animation: sp-spin 0.7s linear infinite;
    }
    @keyframes sp-spin { to { transform: rotate(360deg); } }
  `;

})();
