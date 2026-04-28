# Spotlight — Tab & Bookmark Manager

A macOS Spotlight-inspired command palette Chrome extension that lets you instantly search and switch tabs, open bookmarks, and ask AI questions — all without touching the mouse.

![Spotlight Screenshot](screenshot.png)

---

## What It Does

- **Tab Search** — Instantly search all open tabs across all windows by title or URL
- **Bookmark Search** — Search your entire bookmarks library
- **Keyboard Navigation** — Arrow keys to navigate, Enter to open, Escape to close
- **AI Mode** — Type `?` followed by your question to ask Claude AI directly from your browser
- **Recent Searches** — Shows your last 5 searches when the palette opens

---

## Installation

Since this extension is not on the Chrome Web Store, you'll load it as an unpacked extension:

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable **Developer mode** (toggle in the top-right corner)
4. Click **"Load unpacked"**
5. Select the `spotlight-extension/` folder
6. The Spotlight icon will appear in your toolbar

---

## Setting Your API Key (for AI mode)

1. Click the Spotlight icon in the toolbar to open the settings popup
2. Paste your Anthropic API key in the **"Anthropic API Key"** field
3. Click **Save**

Get an API key at [console.anthropic.com/account/keys](https://console.anthropic.com/account/keys).

> **Note:** Your API key is stored locally in Chrome's sync storage and never sent anywhere except directly to Anthropic's API.

---

## Keyboard Shortcuts

| Action | Mac | Windows / Linux |
|---|---|---|
| Open / Close Spotlight | `Cmd+Shift+Space` | `Ctrl+Shift+Space` |
| Navigate results | `↑` / `↓` | `↑` / `↓` |
| Open selected item | `Enter` | `Enter` |
| Close Spotlight | `Escape` | `Escape` |
| Next item | `Tab` | `Tab` |
| Previous item | `Shift+Tab` | `Shift+Tab` |

To change the shortcut, click **"Change shortcut →"** in the settings popup, or go to `chrome://extensions/shortcuts`.

---

## How AI Mode Works

Prefix your query with `?` or `ai:` to enter AI mode:

```
? What is the capital of France?
? Summarize what a service worker does
ai: How do I center a div in CSS?
```

- The query is sent to **Claude Sonnet** (`claude-sonnet-4-20250514`) via the Anthropic API
- Answers are concise (2–3 sentences), tailored for quick browser-context queries
- There is an 800ms debounce before the API call fires, so it waits for you to stop typing
- Requires an Anthropic API key (see above)

---

## Features

- Shadow DOM isolation — the overlay won't conflict with any website's styles
- Works on all `http://` and `https://` pages
- Gracefully skips restricted `chrome://` pages
- Frosted glass design adapts to light and dark mode
- Favicons fetched via Google's favicon service
- Recent searches stored locally (last 5 queries)

---

## Project Structure

```
spotlight-extension/
├── manifest.json         # Extension manifest (MV3)
├── background.js         # Service worker: commands, messaging, storage
├── content.js            # Injected into pages; hosts Shadow DOM overlay
├── popup/
│   ├── popup.html        # Settings popup
│   └── popup.js          # API key management, shortcut display
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## Privacy

- No data is collected or transmitted to any third party
- Tab and bookmark data never leaves your browser
- AI queries go directly from your browser to Anthropic's API using your own key
- Recent searches are stored only in your browser's local storage
# spotlight
