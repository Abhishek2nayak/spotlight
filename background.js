// Background service worker for Spotlight extension

// Track which tabs have the content script injected
const injectedTabs = new Set();

// Listen for the toggle-spotlight command
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-spotlight') {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab) return;

    // Skip chrome:// pages and other restricted pages
    if (!activeTab.url || activeTab.url.startsWith('chrome://') || activeTab.url.startsWith('chrome-extension://') || activeTab.url.startsWith('about:')) {
      console.log('Spotlight: Cannot inject into restricted page:', activeTab.url);
      return;
    }

    try {
      // Inject content script if not already injected
      if (!injectedTabs.has(activeTab.id)) {
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ['content.js']
        });
        injectedTabs.add(activeTab.id);
        // Wait for the content script message channel to be ready
        await new Promise(r => setTimeout(r, 100));
      }

      // Send toggle message, with one retry if the channel isn't ready yet
      try {
        await chrome.tabs.sendMessage(activeTab.id, { type: 'TOGGLE_SPOTLIGHT' });
      } catch (_) {
        await new Promise(r => setTimeout(r, 150));
        await chrome.tabs.sendMessage(activeTab.id, { type: 'TOGGLE_SPOTLIGHT' });
      }
    } catch (err) {
      console.error('Spotlight: Failed to inject or message content script:', err);
      injectedTabs.delete(activeTab.id);
    }
  }
});

// Clean up when a tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  injectedTabs.delete(tabId);
});

// Clean up when tab navigates (content script is gone)
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    injectedTabs.delete(tabId);
  }
});

// Flatten bookmarks tree recursively
function flattenBookmarks(nodes, result = []) {
  for (const node of nodes) {
    if (node.url) {
      result.push({
        id: node.id,
        title: node.title || node.url,
        url: node.url
      });
    }
    if (node.children) {
      flattenBookmarks(node.children, result);
    }
  }
  return result;
}

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'GET_TABS': {
      chrome.tabs.query({}).then((tabs) => {
        const tabData = tabs
          .filter(tab => tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('about:'))
          .map(tab => ({
            id: tab.id,
            windowId: tab.windowId,
            title: tab.title || tab.url,
            url: tab.url,
            favIconUrl: tab.favIconUrl || ''
          }));
        sendResponse({ tabs: tabData });
      }).catch(err => {
        console.error('Spotlight: GET_TABS error:', err);
        sendResponse({ tabs: [], error: err.message });
      });
      return true; // async response
    }

    case 'GET_BOOKMARKS': {
      chrome.bookmarks.getTree().then((tree) => {
        const bookmarks = flattenBookmarks(tree);
        sendResponse({ bookmarks });
      }).catch(err => {
        console.error('Spotlight: GET_BOOKMARKS error:', err);
        sendResponse({ bookmarks: [], error: err.message });
      });
      return true;
    }

    case 'SWITCH_TAB': {
      const { tabId, windowId } = message;
      chrome.tabs.update(tabId, { active: true }).then(() => {
        return chrome.windows.update(windowId, { focused: true });
      }).then(() => {
        sendResponse({ success: true });
      }).catch(err => {
        console.error('Spotlight: SWITCH_TAB error:', err);
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }

    case 'OPEN_URL': {
      const { url } = message;
      chrome.tabs.create({ url }).then((tab) => {
        sendResponse({ success: true, tabId: tab.id });
      }).catch(err => {
        console.error('Spotlight: OPEN_URL error:', err);
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }

    case 'GET_API_KEY': {
      chrome.storage.sync.get(['anthropicApiKey']).then((data) => {
        sendResponse({ apiKey: data.anthropicApiKey || '' });
      }).catch(err => {
        console.error('Spotlight: GET_API_KEY error:', err);
        sendResponse({ apiKey: '', error: err.message });
      });
      return true;
    }

    case 'SAVE_API_KEY': {
      chrome.storage.sync.set({ anthropicApiKey: message.apiKey }).then(() => {
        sendResponse({ success: true });
      }).catch(err => {
        console.error('Spotlight: SAVE_API_KEY error:', err);
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }

    case 'GET_RECENT_SEARCHES': {
      chrome.storage.local.get(['recentSearches']).then((data) => {
        sendResponse({ recentSearches: data.recentSearches || [] });
      }).catch(err => {
        sendResponse({ recentSearches: [] });
      });
      return true;
    }

    case 'SAVE_RECENT_SEARCH': {
      chrome.storage.local.get(['recentSearches']).then((data) => {
        let searches = data.recentSearches || [];
        // Remove duplicate if exists
        searches = searches.filter(s => s !== message.query);
        // Add to front
        searches.unshift(message.query);
        // Keep only last 5
        searches = searches.slice(0, 5);
        return chrome.storage.local.set({ recentSearches: searches });
      }).then(() => {
        sendResponse({ success: true });
      }).catch(err => {
        sendResponse({ success: false });
      });
      return true;
    }

    default:
      break;
  }
});
