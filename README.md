<p align="center"><img width="200" alt="yamiBook logo" src="images/logo@2x.png"></p>

<h1 align="center">yamiBook</h1>

<p align="center"><a href="./README_EN.md">English</a> · 简体中文</p>

<p align="center">一个基于 Chrome MV3 的书签启动器 —— 快捷键唤起、模糊搜索、网格卡片、拖拽整理、私人书签、失效扫描，把「找书签」变成一件快事。</p>

<p align="center">
<a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
<img alt="MV3" src="https://img.shields.io/badge/Manifest-V3-orange.svg">
<img alt="Vite + React + TS" src="https://img.shields.io/badge/Stack-Vite%20%2B%20React%20%2B%20TS-blueviolet.svg">
</p>

---

## 为什么要做它（痛点）

浏览器自带的书签管理器体验一直很「原始」：

- **书签多了根本找不到**：书签栏挤在标签页顶部，文件夹层层展开，鼠标点来点去，找一条书签比重新搜索还慢。
- **没有键盘流操作**：原生书签管理不支持全键盘导航，效率工具使用者只能干瞪眼。
- **书签只会越积越多**：收藏了成百上千条链接，很多早已失效，却没有任何手段批量检测。
- **不好整理、不好分享**：想在文件夹之间移动书签要右键一步步操作；想分享一批书签给朋友只能手动复制链接。
- **图标千篇一律**：很多站点没有 favicon，书签列表全是默认占位图，视觉上无法快速区分。
- **隐私无处安放**：一些书签（如工作内部系统、个人隐私站点）不想同步到云端账号，Chrome 原生书签做不到本地私密保存。

yamiBook 就是为解决这些问题而生：**一个全键盘可用的、悬浮在任何网页之上的书签启动器**。

## 功能特性

- **快捷键唤起**：按 `Alt+E` 在当前网页上唤起一个半透明遮罩 + 可拖拽、可缩放的悬浮窗口，再按一次即关闭（快捷键可在 Chrome 中自定义，支持设为全局）。
- **模糊搜索**：顶部搜索栏基于 Fuse.js 对全部书签做模糊搜索（忽略大小写/协议/`www.`），输入即出结果。
- **文件夹 Tab 分类**：顶部 Tab 栏按书签文件夹分类（首个为「全部」），可拖拽调整 Tab 顺序。
- **全键盘导航**：`↑↓` / `Q W` 移动选中、`Enter` 打开、`Esc` 关闭，全程不用鼠标。
- **网格卡片**：放大 favicon + 书签名的网格视图，悬停高亮、一键打开。
- **拖拽整理**：
  - 卡片拖到文件夹 Tab 上 → 移动书签到该分类；
  - 卡片互相拖拽 → 调整同一分类内的顺序（支持自定义排序持久化）；
  - Tab 互相拖拽（含「全部」）→ 调整分类顺序。
- **书签编辑**：卡片右上角「⋯」→ 重命名、修改网址、上传本地图片作为自定义图标（覆盖站点 favicon，可恢复默认）。
- **私人书签**：一套独立的本地书签体系（存于 `chrome.storage.local`），**不会同步到任何云端账号**；支持设置密码保护，未解锁时不可查看。
- **分享 / 导入**：右键分类（或「全部」）一键导出 JSON（`[{ url, title }]`）并自动复制，发给朋友后可用导入功能一键还原到指定分类。
- **失效扫描**：右键分类 → 批量检测所有书签站点是否可达，为每条书签打上「可用 / 失效」标签；对可用但缺少图标的站点，自动拉取站点 `/favicon.ico` 补全图标。
- **记住你的习惯**：记住上次浏览的分类、窗口大小；每次唤起窗口自动居中。
- **深色 / 浅色主题**：一键切换，界面随主题适配。
- **国内友好**：图标拉取直接使用站点自身的 `/favicon.ico`，不依赖任何境外服务。

## 快捷键

| 功能 | 快捷键 |
| --- | --- |
| 唤起 / 关闭书签视图 | `Alt+E` |
| 上一个书签 | `Q` |
| 下一个书签 | `W` |
| 上一个书签合集（分类） | `Alt+Q` |
| 下一个书签合集（分类） | `Alt+W` |
| 切换浏览器书签 / 私人书签 | `Alt+R` |

所有快捷键都可在 `chrome://extensions/shortcuts` 中自定义，并支持设为「全局」作用域（Chrome 不聚焦时也可唤起）。打开视图时搜索框会自动聚焦，直接输入即可搜索。

## 界面预览

<p align="center">
  <img width="100%" src="images/screenshots/自定义快捷键.png" alt="自定义快捷键">
  <br><em>在扩展程序-键盘快捷键设置可以自定义并支持全局,个人体验按图中的快捷键设置最顺手</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/快捷键唤醒.png" alt="快捷键唤起书签视图">
  <br><em>按 <kbd>Alt+E</kbd> 任意页面按快捷键唤起 ·悬浮窗 · 支持切换白天/黑夜模式</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/快速搜索.png" alt="快速搜索">
  <br><em>输入即模糊搜索全部书签</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持拖拉调整位置和分夹分类也支持移动或者复制的私人书签.png" alt="拖拽调整位置与分类">
  <br><em>所有卡片可拖拽调整顺序、拖到分类 Tab 移动、复制到浏览器书签或私人书签</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持私人书签设置密码且独立于浏览器书签.png" alt="私人书签密码">
  <br><em>可以设置独立于浏览器书签的个人私人书签空间，通过<kbd>Alt+R</kbd>可以快速切换，支持设置密码</em>
</p>

<p align="center">
  <img width="100%" src="images/screenshots/支持按文件夹分享导入或者失效扫描.png" alt="按文件夹分享、导入、失效扫描">
  <br><em>右键分类可快速分享 / 导入 / 失效扫描 / 批量删除</em>
</p>




## 安装

### 方式一：直接安装 .crx 离线包（最简单，推荐普通用户）

1. 从本仓库根目录下载 [`yamiBook_V2.0.crx`](./yamiBook_V2.0.crx) 文件。
2. 打开 Chrome（或 Edge 等 Chromium 内核浏览器），进入 `chrome://extensions/`。
3. 右上角开启「开发者模式」。
4. 将下载的 `yamiBook_V2.0.crx` 文件拖拽到扩展程序页面，浏览器会弹出安装确认提示。
5. 点击「添加扩展程序」完成安装。
6. 打开任意普通网页，按 `Alt+E` 唤起书签视图。

> 注意：
> - `chrome://` 页面、Chrome 应用商店等受保护页面无法注入，快捷键在这些页面无效（Chrome 安全限制，任何扩展都无法绕过）。
> - 部分企业版 / 学校版 Chrome 可能限制安装非应用商店扩展，如遇拦截可改用「方式二」加载已解压的扩展。

### 方式二：加载已解压的扩展（适合开发者 / 体验最新代码）

1. `git clone` 本仓库，执行 `npm install && npm run build`，产物输出到 `dist/`。
2. 打开 Chrome（或 Edge 等 Chromium 内核浏览器），进入 `chrome://extensions/`。
3. 右上角开启「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择项目下的 **`dist/`** 目录。
5. 打开任意普通网页，按 `Alt+E` 唤起书签视图。

> 注意：`chrome://` 页面、Chrome 应用商店等受保护页面无法注入，快捷键在这些页面无效（Chrome 安全限制，任何扩展都无法绕过）。

### 方式三：从 Chrome 应用商店

本项目目前未上架商店，如需商店版可在 [Issues](https://github.com/) 中留言，我会根据反馈考虑上架。

## 使用提示

- 打开视图后直接输入即可全库搜索；输入时按 `Enter` 打开当前选中的书签（新标签页）。
- 右键任意分类 Tab 可：分享 / 导入 / 失效扫描 / 删除分类。
- 右键卡片（「⋯」）可：编辑 / 复制到浏览器书签或私人书签 / 删除。
- 首次使用「私人书签」时可在设置中设定密码，之后每次进入该来源需要解锁。

## 隐私说明

- 浏览器书签：仅在本机读取 Chrome 原生书签数据，**不上传任何服务器**。
- 私人书签：全部保存在浏览器本地存储（`chrome.storage.local`），不写入 Chrome 书签、不同步云端；密码为本地校验，丢失后无法找回，请妥善保管。
- 失效扫描：直接在本地对书签 URL 发起请求探测，仅记录可用/失效结果，不收集任何信息。

## 技术栈

| 依赖 | 版本 | 作用 |
| --- | --- | --- |
| React / react-dom | ^18.3.1 | UI 框架 |
| fuse.js | ^7.0.0 | 模糊搜索 |
| Vite | ^5.4.0 | 构建 |
| TypeScript | ^5.5.4 | 类型检查 |
| @types/chrome | ^0.0.268 | Chrome API 类型 |

## 项目结构

```
yamibook/
├── manifest.json          # 扩展清单（构建时复制到 dist）
├── scripts/build.mjs      # 构建脚本（Vite JS API，输出 dist）
├── src/
│   ├── types.ts           # 全局类型定义
│   ├── background/index.ts   # Service Worker：书签 API / 打开 / 存储 / 注入
│   ├── content/
│   │   ├── index.tsx      # Content Script 入口：Shadow DOM + 挂载 React
│   │   ├── App.tsx        # 主界面（搜索 / Tab / 网格 / 拖拽 / 键盘 / 失效扫描）
│   │   ├── EditModal.tsx  # 书签编辑弹窗
│   │   ├── ImportModal.tsx# JSON 导入弹窗
│   │   ├── PasswordModal.tsx # 私人书签密码弹窗
│   │   └── styles.css     # 全部样式（构建时内联进 content.js）
│   └── lib/               # bridge / messaging / bookmarks / favicon / icon
├── icons/                 # 扩展图标
├── _locales/              # 国际化文案
├── dist/                  # 构建产物（加载此目录）
└── yamiBook_V2.0.crx      # 打包后的离线安装包（拖入扩展页面即可安装）
```

## 本地开发

```bash
npm install     # 安装依赖
npm run build   # 构建到 dist/
npm run typecheck  # 类型检查
```

架构说明：UI 由 content script 按需注入到当前网页（Shadow DOM 隔离样式），书签读写通过消息协议转发给 Service Worker 完成；`src/lib/bridge.ts`、`src/lib/messaging.ts` 封装了全部消息交互。更多实现细节见 [PROJECT.md](./PROJECT.md)。

## 权限说明

- `bookmarks`：读取 / 更新 Chrome 书签。
- `commands`：注册快捷键。
- `activeTab` + `scripting`：按需注入 content script，保持轻量（不在每个页面常驻）。
- `favicon`：显示网站 favicon。
- `storage`：持久化自定义图标、排序、私人书签、扫描结果等本地数据。

## 致谢

本项目基于 [yami-launcher / yamiBook](https://github.com/mguellsegarra/yami-launcher)（[Marc Güell Segarra](https://github.com/mguellsegarra)）二次开发，在保留原版模糊搜索能力的基础上，重写为 Vite + React + TypeScript 架构，并新增了网格卡片、分类 Tab、拖拽整理、私人书签、分享导入、失效扫描等大量功能。原项目开源协议为 MIT，本项目同样以 [MIT](./LICENSE) 协议开源。

## License

[MIT](./LICENSE)

---

如果这个项目对你有帮助，欢迎 ⭐ Star、提交 Issue 或 Pull Request。
