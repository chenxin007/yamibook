<p align="center"><img width="200" alt="yamiBook logo" src="images/logo@2x.png"></p>

<h1 align="center">yamiBook</h1>

<p align="center">A Chrome MV3 bookmark launcher — hotkey invocation, fuzzy search, grid cards, drag-and-drop organization, private bookmarks, and dead-link scanning. Finding a bookmark has never been faster.</p>

<p align="center">
<a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
<img alt="MV3" src="https://img.shields.io/badge/Manifest-V3-orange.svg">
<img alt="Vite + React + TS" src="https://img.shields.io/badge/Stack-Vite%20%2B%20React%20%2B%20TS-blueviolet.svg">
</p>

---

## Why (The Pain Points)

The built-in bookmark manager has always felt "primitive":

- **Can't find anything once you have too many bookmarks**: the bookmark bar is squeezed at the top of the tab strip, folders unfold level by level, and hunting for one bookmark takes longer than just re-searching the web.
- **No keyboard-first workflow**: the native bookmark manager has no full-keyboard navigation, which is a dealbreaker for productivity users.
- **Bookmarks only ever accumulate**: you've saved hundreds of links, many long dead, yet there's no way to check them in bulk.
- **Hard to organize, hard to share**: moving a bookmark between folders means a long right-click dance; sharing a set of links with friends means copying them one by one.
- **Same old icons**: many sites have no favicon, so bookmark lists are filled with default placeholders that all look alike.
- **No place for privacy**: some bookmarks (internal work systems, personal sites) you'd rather not sync to a cloud account — something Chrome's native bookmarks simply can't do.

yamiBook was built to solve exactly these problems: **a fully keyboard-driven bookmark launcher that floats over any webpage**.

## Features

- **Hotkey invocation**: press `Alt+E` to bring up a translucent overlay + draggable, resizable floating window over the current page; press it again to close (shortcuts are customizable in Chrome, and can be set to work globally).
- **Fuzzy search**: the search bar runs Fuse.js across all bookmarks (case-insensitive, ignores protocol / `www.`), giving instant results as you type.
- **Folder tabs**: the top tab bar groups bookmarks by folder (first tab is "All"), and tabs can be reordered by drag-and-drop.
- **Full keyboard navigation**: `↑↓` / `Q W` to move the selection, `Enter` to open, `Esc` to close — no mouse required.
- **Grid cards**: enlarged favicons + titles in a responsive grid, hover highlight, one click to open.
- **Drag-and-drop organization**:
  - Drag a card onto a folder tab → move the bookmark into that folder;
  - Drag cards over each other → reorder bookmarks within the folder (custom order is persisted);
  - Drag tabs (including "All") → reorder the folders.
- **Bookmark editing**: the "⋯" button on each card → rename, edit URL, or upload a local image as a custom icon (overrides the site favicon; can be reset to default).
- **Private bookmarks**: a fully independent local bookmark system (stored in `chrome.storage.local`) that **never syncs to any cloud account**, with optional password protection — locked until you unlock it.
- **Share / Import**: right-click a folder (or "All") to export a JSON payload (`[{ url, title }]`) straight to the clipboard, and import it back into any folder on another machine.
- **Dead-link scan**: right-click a folder to check every bookmark's site for reachability in bulk, tagging each one as "Available / Dead"; for available sites missing an icon, it automatically fetches the site's `/favicon.ico`.
- **Remembers your habits**: recalls the last-viewed folder and window size; the window always re-centers when invoked.
- **Dark / light themes**: one-click switch, fully themed UI.
- **China-friendly**: icons are fetched directly from each site's own `/favicon.ico` — no dependency on any overseas service.

## Shortcuts

| Action | Shortcut |
| --- | --- |
| Toggle bookmark view | `Alt+E` |
| Previous bookmark | `Q` |
| Next bookmark | `W` |
| Previous bookmark set (folder) | `Alt+Q` |
| Next bookmark set (folder) | `Alt+W` |
| Switch browser bookmarks / private bookmarks | `Alt+R` |

All shortcuts can be customized at `chrome://extensions/shortcuts`, and can be set to the "Global" scope (invocable even when Chrome isn't focused). The search box is auto-focused when the view opens — just start typing.

## Screenshots

<p align="center">
  <img width="100%" src="images/screenshots/自定义快捷键.png" alt="Customizable shortcuts">
  <br><em>Shortcuts can be customized under Extensions → Keyboard shortcuts and support the global scope; the setup shown here is what I find most natural</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/快捷键唤醒.png" alt="Invoke the bookmark view with a hotkey">
  <br><em>Press <kbd>Alt+E</kbd> on any page to invoke the floating window · supports light/dark theme switching</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/快速搜索.png" alt="Quick fuzzy search">
  <br><em>Type to instantly fuzzy-search all bookmarks</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持拖拉调整位置和分夹分类也支持移动或者复制的私人书签.png" alt="Drag to reorder and re-categorize">
  <br><em>Drag cards to reorder, drop onto a folder tab to move, and copy to browser or private bookmarks</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持私人书签设置密码且独立于浏览器书签.png" alt="Private bookmarks with password">
  <br><em>Set up a private bookmark space independent of browser bookmarks; switch quickly with <kbd>Alt+R</kbd>, supports password protection</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持按文件夹分享导入或者失效扫描.png" alt="Per-folder share, import and dead-link scan">
  <br><em>Right-click a folder for quick share / import / dead-link scan / bulk delete</em>
</p>

## Installation

### Option 1: Install the .crx offline package (simplest, recommended for most users)

1. Download the [`yamiBook_V2.0.crx`](./yamiBook_V2.0.crx) file from the repository root.
2. Open Chrome (or any Chromium-based browser like Edge) and go to `chrome://extensions/`.
3. Enable "Developer mode" in the top-right corner.
4. Drag and drop the downloaded `yamiBook_V2.0.crx` file onto the extensions page — Chrome will show an install confirmation prompt.
5. Click "Add extension" to complete the installation.
6. Open any regular webpage and press `Alt+E` to invoke the bookmark view.

> Notes:
> - Protected pages such as `chrome://` and the Chrome Web Store cannot be injected into, so the shortcut won't work there (a Chrome security restriction that no extension can bypass).
> - Some enterprise / school-managed Chrome builds may block non-Store extensions; if installation is blocked, use "Option 2" (load unpacked) instead.

### Option 2: Load unpacked extension (for developers / latest code)

1. `git clone` this repository, then run `npm install && npm run build` — the output goes to `dist/`.
2. Open Chrome (or any Chromium-based browser like Edge) and go to `chrome://extensions/`.
3. Enable "Developer mode" in the top-right corner.
4. Click "Load unpacked" and select the **`dist/`** directory of this project.
5. Open any regular webpage and press `Alt+E` to invoke the bookmark view.

> Note: protected pages such as `chrome://` and the Chrome Web Store cannot be injected into, so the shortcut won't work there (a Chrome security restriction that no extension can bypass).

### Option 3: Chrome Web Store

This project is not on the store yet. If you'd like a store version, leave a comment in [Issues](https://github.com/) and I'll consider publishing it based on feedback.

## Usage Tips

- Once the view is open, just start typing to search across all bookmarks; press `Enter` to open the selected bookmark (in a new tab).
- Right-click any folder tab for: Share / Import / Dead-link scan / Delete folder.
- Right-click a card (the "⋯" button) for: Edit / Copy to browser or private bookmarks / Delete.
- When using "Private bookmarks" for the first time, set a password in the settings; each subsequent visit requires unlocking.

## Privacy

- Browser bookmarks: only read locally from Chrome's native bookmark data — **nothing is uploaded to any server**.
- Private bookmarks: stored entirely in the browser's local storage (`chrome.storage.local`), never written to Chrome bookmarks and never synced to the cloud; the password is verified locally and cannot be recovered if lost — keep it safe.
- Dead-link scan: probes bookmark URLs directly from your machine and only records available/dead results; no data is collected.

## Tech Stack

| Dependency | Version | Purpose |
| --- | --- | --- |
| React / react-dom | ^18.3.1 | UI framework |
| fuse.js | ^7.0.0 | Fuzzy search |
| Vite | ^5.4.0 | Build tooling |
| TypeScript | ^5.5.4 | Type checking |
| @types/chrome | ^0.0.268 | Chrome API types |

## Project Structure

```
yamibook/
├── manifest.json          # Extension manifest (copied to dist on build)
├── scripts/build.mjs      # Build script (Vite JS API, outputs dist)
├── src/
│   ├── types.ts           # Global type definitions
│   ├── background/index.ts   # Service worker: bookmarks API / open / storage / injection
│   ├── content/
│   │   ├── index.tsx      # Content script entry: Shadow DOM + React mount
│   │   ├── App.tsx        # Main UI (search / tabs / grid / drag / keyboard / dead-link scan)
│   │   ├── EditModal.tsx  # Bookmark edit dialog
│   │   ├── ImportModal.tsx# JSON import dialog
│   │   ├── PasswordModal.tsx # Private-bookmark password dialog
│   │   └── styles.css     # All styles (inlined into content.js at build time)
│   └── lib/               # bridge / messaging / bookmarks / favicon / icon
├── icons/                 # Extension icons
├── _locales/              # i18n messages
├── dist/                  # Build output (load this directory)
└── yamiBook_V2.0.crx      # Packaged offline installer (drag onto the extensions page to install)
```

## Development

```bash
npm install     # Install dependencies
npm run build   # Build to dist/
npm run typecheck  # Type checking
```

Architecture: the UI is injected on demand into the current page by the content script (styles isolated via Shadow DOM); all bookmark reads/writes go through a message protocol forwarded to the service worker, wrapped in `src/lib/bridge.ts` and `src/lib/messaging.ts`. For more implementation details, see [PROJECT.md](./PROJECT.md).

## Permissions

- `bookmarks`: read / update Chrome bookmarks.
- `commands`: register keyboard shortcuts.
- `activeTab` + `scripting`: on-demand content-script injection to stay lightweight (no code loaded on every page).
- `favicon`: display website favicons.
- `storage`: persist custom icons, ordering, private bookmarks, scan results, and other local data.

## Acknowledgements

This project is a fork of [yami-launcher / yamiBook](https://github.com/mguellsegarra/yami-launcher) by [Marc Güell Segarra](https://github.com/mguellsegarra). It keeps the original fuzzy-search capability, rewrites the architecture with Vite + React + TypeScript, and adds grid cards, folder tabs, drag-and-drop organization, private bookmarks, share/import, dead-link scanning, and many other features. The original project is MIT-licensed, and this project is likewise open-sourced under the [MIT](./LICENSE) license.

## License

[MIT](./LICENSE)

---

If you find this project useful, please consider starring it, filing an issue, or submitting a pull request.
