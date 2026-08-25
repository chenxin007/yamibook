# yamiBook 项目说明书（中文）

> 本文档面向「后续在其它电脑上继续开发此项目」的开发者 / AI。阅读本文档即可快速理解项目结构、核心实现与调试方式，无需重新逆向源码。

## 1. 项目概述

yamiBook 是一个 Chrome Manifest V3（MV3）扩展，技术栈为 **Vite + React + TypeScript**。

核心能力：

- 通过全局快捷键（默认 `Alt+E`）唤起一个**独立、可拖拽、可缩放**的弹窗窗口。
- 窗口以**半透明黑色遮罩**覆盖当前网页，主体以**网格卡片**形式展示书签。
- 顶部提供**搜索栏**（模糊搜索全部书签）与 **Tab 栏**（按书签文件夹分类）。
- 支持**编辑书签**：修改名称、自定义替换图标（上传本地图片覆盖网站 favicon）。
- 支持 `ESC` 关闭窗口，再次按快捷键也可关闭（toggle）。

本项目基于开源项目 [yami-launcher](https://github.com/mguellsegarra/yami-launcher) 二次开发，原项目为纯 JS（content.js / background.js / styles.css / fuse.min.js），本版本已整体迁移到 Vite + React + TS。

## 2. 技术栈与关键依赖

| 依赖 | 版本 | 作用 |
| --- | --- | --- |
| React / react-dom | ^18.3.1 | UI 框架 |
| fuse.js | ^7.0.0 | 模糊搜索 |
| vite | ^5.4.0 | 构建 |
| @vitejs/plugin-react | ^4.3.1 | JSX 转换 |
| typescript | ^5.5.4 | 类型检查 |
| @types/chrome | ^0.0.268 | Chrome API 类型 |

## 3. 目录结构

```
yamibook/
├── manifest.json          # 扩展清单（构建时复制到 dist）
├── package.json
├── tsconfig.json
├── scripts/
│   └── build.mjs          # 构建脚本（Vite JS API，输出 dist）
├── src/
│   ├── types.ts           # 全局类型定义
│   ├── vite-env.d.ts      # Vite 客户端类型 + *.css?inline 声明
│   ├── background/
│   │   └── index.ts       # Service Worker：书签 API / 打开 / 存储 / 注入
│   ├── content/
│   │   ├── index.tsx      # Content Script 入口：Shadow DOM + 挂载 React
│   │   ├── App.tsx        # 主界面组件（搜索 / Tab / 网格 / 拖拽 / 键盘）
│   │   ├── EditModal.tsx  # 书签编辑弹窗
│   │   └── styles.css     # 全部样式（构建时内联进 content.js）
│   └── lib/
│       ├── bridge.ts      # chrome 消息与 React 之间的桥接
│       ├── messaging.ts   # chrome.runtime.sendMessage 的 Promise 封装
│       ├── bookmarks.ts   # 书签树解析（文件夹 / 扁平化）
│       ├── favicon.ts     # favicon URL 生成
│       └── icon.ts        # 本地图片 → 压缩 PNG dataURL
├── icons/                 # 扩展图标（构建时复制到 dist）
├── _locales/              # 国际化文案（构建时复制到 dist）
└── dist/                  # 构建产物（加载此目录到 Chrome）
    ├── manifest.json
    ├── background.js
    ├── content.js
    ├── icons/
    └── _locales/
```

## 4. 架构与运行机制

### 4.1 为什么不是 Chrome 的固定尺寸 popup？

需求要求「独立的可调整大小弹窗 + 半透明黑色遮罩」。Chrome 的 action popup 是固定尺寸、且无法覆盖整个网页。因此本项目沿用了原项目思路：**由 content script 把 UI 注入到当前网页**，用一个 `position: fixed; inset: 0` 的遮罩覆盖视口，内部是一个可拖拽 / 可缩放的窗口。

### 4.2 唤起流程（on-demand 注入）

1. 用户按快捷键 `Alt+E`（或点击工具栏图标）。
2. 若走快捷键，Chrome 触发 `chrome.commands.onCommand`（命令名 `toggle-launcher`）；若点击工具栏图标，触发 `chrome.action.onClicked`。两条路径最终都调用 `toggleLauncher()`。
3. `background/index.ts` 的 `toggleLauncher()`：
   - 先向当前 tab 发送 `ping`，判断 content script 是否已注入。
   - 若未注入，调用 `chrome.scripting.executeScript({ files: ['content.js'] })` 注入。
   - 注入后发送 `{ action: 'toggle' }`。
4. content script 中的 React 应用收到 `toggle`，切换窗口显示 / 隐藏。

> 之所以用 on-demand 注入而不是在 manifest 里声明 `content_scripts`，是为了**不在每个页面都加载 React**，保持轻量（与原项目一致）。因此保留了 `scripting` / `activeTab` 权限。

### 4.3 Shadow DOM 隔离

`content/index.tsx` 创建一个宿主 `<div id="yamibook-root">`，用 `attachShadow({ mode: 'open' })` 建 Shadow DOM，把样式字符串与 React 挂载点放进 Shadow DOM。这样：

- 页面 CSS 不会污染扩展 UI；
- 扩展样式不会泄漏到页面。

样式通过 `import styles from './styles.css?inline'` 以内联字符串打进 `content.js`，因此 content script 是**单文件自包含**的，无需额外注入 CSS。

### 4.4 消息协议（content ⇄ background）

content script 无法直接使用 `chrome.bookmarks`（该 API 在 content script 中不可用），因此书签读写全部通过 background 完成。

| 方向 | action | 载荷 | 响应 |
| --- | --- | --- | --- |
| content → bg | `getBookmarkData` | - | `{ folders, allBookmarks, iconOverrides }` |
| content → bg | `openBookmark` | `{ url }` | `{ ok }`（新标签页打开） |
| content → bg | `saveBookmark` | `{ id, title?, iconDataUrl? }` | `{ ok }` |
| bg → content | `ping` | - | `{ pong: true }`（探测是否已注入） |
| bg → content | `toggle` | - | `{ ok }`（切换显示） |

`chrome.runtime.sendMessage` 的 Promise 封装见 `src/lib/messaging.ts`。

## 5. 核心功能实现说明

### 5.1 书签数据解析（src/lib/bookmarks.ts）

`parseBookmarkTree(rootNodes)` 遍历 `chrome.bookmarks.getTree()` 返回的树，产出：

- `folders`：**拥有直接子书签**的文件夹列表（作为 Tab；空文件夹不生成 Tab）。
- `allBookmarks`：全部书签的扁平列表（用于全局搜索），每个条目带 `folderId` / `folderTitle`。

### 5.2 顶部搜索栏（模糊搜索）

- `App.tsx` 用 `fuse.js` 建立索引，`keys: ['title', 'url']`、`threshold: 0.4`（沿用原项目参数）。
- 搜索前对 URL 做归一化：去掉 `http(s)://`、`www.`、末尾斜杠。
- **搜索时忽略 Tab 筛选，检索全部书签**：`displayBookmarks = query ? searchResults : 当前Tab书签`。

### 5.3 Tab 栏（书签文件夹分类）

- 第一个 Tab 固定为「全部」。
- 其余 Tab 来自 `folders`，点击切换 `activeTabId`，主体只渲染该文件夹的**直接子书签**。

### 5.4 网格布局（CSS Grid）

- `styles.css` 中 `.grid` 使用 `grid-template-columns: repeat(auto-fill, minmax(112px, 1fr))`，自适应列数。
- 每个卡片：放大 favicon + 书名，hover 高亮，点击在新标签页打开。

### 5.5 拖拽移动 & 缩放

- **移动**：标题栏 `.titlebar` 监听 `pointerdown`，用 `window` 上的 `pointermove` / `pointerup` 更新窗口 `x/y`。
- **缩放**：右下角 `.resize-handle` 监听 `pointerdown`，更新 `width/height`（限制最小尺寸 360×240）。
- **书签拖拽分类**：书签卡片可直接拖到顶部文件夹 Tab 上，松手后移动到该文件夹（调用 `moveBookmark`）；拖到另一张卡片上则调整同文件夹内顺序。拖拽书签悬停 Tab 时会高亮提示（`.tab.drag-over`）。
- 窗口状态 `rect` 默认「居中、约占浏览器 60%」，见 `App.tsx` 的 `defaultRect()`。

### 5.6 键盘导航（保留原能力）

`App.tsx` 在 `visible` 时挂全局 `keydown`：

- `↑ / ↓`：在结果网格中上下循环移动选中项。
- `Q / W`：上一个 / 下一个书签（等价于 `↑ / ↓`；输入框聚焦时不响应，避免干扰搜索输入）。
- `Enter`：打开选中书签（新标签页）。
- `Escape`：关闭窗口。
- `Alt+Q / Alt+W`：上一个 / 下一个 Tab（通过 Chrome `commands` 注册，后台 `onCommand` 转发到 content script）。
- 编辑弹窗打开时，键盘事件交给弹窗处理（`App.tsx` 里 `if (editing) return`）。

### 5.7 书签编辑（改名 + 自定义图标）

编辑入口是卡片右上角的 `⋯` 按钮（hover 显示），点击打开 `EditModal`：

- **改名称**：`chrome.bookmarks.update(id, { title })` 写回浏览器原生书签。
- **自定义图标**：上传本地图片 → `fileToIconDataUrl()` 压缩为 64×64 PNG dataURL → 存入 `chrome.storage.local`。
- **恢复默认**：删除该图标覆盖，回退到网站 favicon。
- 图标覆盖以 `iconOverrides`（`{ bookmarkId: dataURL }`）存于 `chrome.storage.local` 的 `iconOverrides` 键下。

### 5.8 Tab 右键：分享 / 导入 / 失效扫描 / 删除

右键点击任意 Tab（含「全部」）弹出菜单：

- **分享**：按文件夹或全部书签生成 JSON（`[{ url, title }]`）并复制到剪贴板，方便分享给他人。
- **导入**：弹出 `ImportModal`，粘贴分享的 JSON 后导入到目标文件夹（右键「全部」则导入到根目录）。
- **失效扫描**：并发探测该文件夹（或全部）内所有书签站点是否可达（`fetch` + `no-cors` + 8s 超时，并发 6），
  为每个书签打上「可用 / 失效」标签（显示在备注下方），并把结果持久化到 `chrome.storage.local`
  （浏览器 `linkStatus` / 私人 `privateLinkStatus`）。扫描左下角有进度与结果提示。
  对「可用」且无自定义图标的站点，尝试拉取站点根目录 `/favicon.ico`（同主机去重）作为图标，
  存于 `scanIcons` / `privateScanIcons`；图标优先级：自定义图标 > 扫描图标 > Chrome favicon。
- **删除**：仅文件夹显示，删除该文件夹及其下所有书签。
- 浏览器书签与私人书签两种来源都支持；导入复用后台 `importBookmarks` 分支（按 `source` 路由）。

> 说明：`no-cors` 模式下无法读取 HTTP 状态码，只能区分「连通 / 网络失败」，因此对根路径返回 404 但可连通的站点会判为「可用」。

## 6. 权限说明

`manifest.json` 中的权限：

- `bookmarks`、`favicon`：**原有权限**，用于读取 / 更新书签、显示网站 favicon。
- `commands`：注册全局快捷键。
- `activeTab`、`scripting`：**原有权限**，用于 on-demand 注入 content script。
- `storage`：**新增权限**，用于持久化「自定义书签图标」。Chrome 书签本身没有自定义图标字段，因此必须用 `chrome.storage.local` 保存图标覆盖数据。

## 7. 构建与调试步骤

### 7.1 安装依赖

```bash
npm install
```

### 7.2 构建

```bash
npm run build
```

产物输出到 `dist/`，包含 `manifest.json`、`background.js`、`content.js`、`icons/`、`_locales/`。

### 7.3 在 Chrome 中加载调试

1. 打开 `chrome://extensions/`。
2. 右上角开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本项目的 **`dist/`** 目录。
4. 打开任意普通网页（http/https），按 `Alt+E` 唤起窗口。

> 注意：`chrome://` 页面、Chrome 应用商店等受保护页面无法注入 content script，快捷键在这些页面无效（Chrome 限制，无法绕过）。

### 7.4 调试技巧

- **background**：`chrome://extensions/` → 点击扩展卡片上的「service worker」链接，打开 DevTools 查看日志。
- **content script**：唤起窗口后，在页面上打开 DevTools，可在控制台看到 content script 的 `console.warn`。
- 修改代码后需重新 `npm run build`，再到 `chrome://extensions/` 点击扩展的「刷新」按钮。

### 7.5 常见问题

- **快捷键没反应**：确认扩展已加载 `dist/`，且当前页面是普通网页（非 chrome://）。
- **改为全局快捷键后不生效**：`manifest.json` 的 4 个命令已声明 `"global": true`（全局作用域）。注意 Chrome 限制：全局命令的 `suggested_key` 仅接受 `Ctrl+Shift+[0-9]`，因此切换为全局后需到 `chrome://extensions/shortcuts` 手动重新指派快捷键（选择「全局」作用域）。全局快捷键还可能与其他软件的快捷键冲突。
- **改了快捷键**：可在 `chrome://extensions/shortcuts` 自定义。
- **图标不显示**：确认 manifest 保留了 `favicon` 权限与 `web_accessible_resources` 中的 `_favicon/*`。

## 8. 后续开发指引

若要继续开发，建议遵循以下约定：

1. **新增 UI**：在 `src/content/` 下加组件，样式写入 `styles.css`（会自动内联进 content.js）。
2. **新增书签操作**：在 `background/index.ts` 的 `onMessage` 中新增 action 分支，并在 `src/lib/messaging.ts` 或组件里调用。
3. **新增消息类型**：同步更新本文档第 4.4 节的协议表。
4. **类型**：公共类型放 `src/types.ts`。
5. **构建产物**：永远加载 `dist/` 目录，不要加载项目根目录。

## 9. 与原项目的差异总结

| 方面 | 原项目 | 本版本 |
| --- | --- | --- |
| 技术栈 | 纯 JS + 手动注入 | Vite + React + TS |
| UI | 纵向列表 | 网格卡片 + 可拖拽缩放窗口 + 半透明遮罩 |
| Tab 分类 | 无 | 顶部文件夹 Tab |
| 编辑 | 无 | 改名 + 自定义图标 |
| 搜索 / 键盘 / favicon | 有 | 保留 |
| 快捷键唤起 | `_execute_action` | 改为自定义命令 `toggle-launcher`（`onCommand` 处理，兼容性更好） |
