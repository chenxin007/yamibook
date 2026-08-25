import type {
  BookmarkData,
  BookmarkItem,
  BookmarkNode,
  FolderItem,
  IconOverrides,
  BookmarkSource,
  PrivateFolder,
  PrivateBookmark,
} from '../types';
import { parseBookmarkTree } from '../lib/bookmarks';

// 浏览器书签自定义图标存储键（存入 chrome.storage.local）
const ICON_OVERRIDES_KEY = 'iconOverrides';

// 私人书签的本地存储键
const PRIVATE_FOLDERS_KEY = 'privateFolders';
const PRIVATE_BOOKMARKS_KEY = 'privateBookmarks';
const PRIVATE_ICON_OVERRIDES_KEY = 'privateIconOverrides';

// 当前书签来源存储键（与 content script 保持一致）
const SOURCE_STORAGE_KEY = 'bookmarkSource';

// 私人书签密码保护存储键（密码哈希存 local，会话解锁标记存 session）
const PRIVATE_PASSWORD_HASH_KEY = 'privatePasswordHash';
const PRIVATE_UNLOCKED_KEY = 'privateUnlocked';

// 注入 content script 后、发送 toggle 前的等待时间，确保 React 挂载完成
const INJECT_WAIT_MS = 80;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 生成唯一的本地书签/文件夹 id */
function newId(): string {
  try {
    // crypto.randomUUID 需要 Chrome 92+ 且处于安全上下文，旧版本或异常时回退到时间戳随机串
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // 忽略，走下方回退逻辑
  }
  return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

/** 读取全部浏览器书签图标覆盖 */
async function getIconOverrides(): Promise<IconOverrides> {
  const result = await chrome.storage.local.get(ICON_OVERRIDES_KEY);
  return (result[ICON_OVERRIDES_KEY] as IconOverrides) ?? {};
}

/** 设置或删除某个浏览器书签的图标覆盖（iconDataUrl 为 null 表示删除，恢复默认 favicon） */
async function setIconOverride(bookmarkId: string, iconDataUrl: string | null): Promise<void> {
  const map = await getIconOverrides();
  if (iconDataUrl === null) {
    delete map[bookmarkId];
  } else {
    map[bookmarkId] = iconDataUrl;
  }
  await chrome.storage.local.set({ [ICON_OVERRIDES_KEY]: map });
}

/* ------------------------------ 私人书签本地存储 ------------------------------ */

async function getPrivateFolders(): Promise<PrivateFolder[]> {
  const result = await chrome.storage.local.get(PRIVATE_FOLDERS_KEY);
  return (result[PRIVATE_FOLDERS_KEY] as PrivateFolder[]) ?? [];
}

async function setPrivateFolders(folders: PrivateFolder[]): Promise<void> {
  await chrome.storage.local.set({ [PRIVATE_FOLDERS_KEY]: folders });
}

async function getPrivateBookmarks(): Promise<PrivateBookmark[]> {
  const result = await chrome.storage.local.get(PRIVATE_BOOKMARKS_KEY);
  return (result[PRIVATE_BOOKMARKS_KEY] as PrivateBookmark[]) ?? [];
}

async function setPrivateBookmarks(bookmarks: PrivateBookmark[]): Promise<void> {
  await chrome.storage.local.set({ [PRIVATE_BOOKMARKS_KEY]: bookmarks });
}

async function getPrivateIconOverrides(): Promise<IconOverrides> {
  const result = await chrome.storage.local.get(PRIVATE_ICON_OVERRIDES_KEY);
  return (result[PRIVATE_ICON_OVERRIDES_KEY] as IconOverrides) ?? {};
}

async function setPrivateIconOverride(bookmarkId: string, iconDataUrl: string | null): Promise<void> {
  const map = await getPrivateIconOverrides();
  if (iconDataUrl === null) {
    delete map[bookmarkId];
  } else {
    map[bookmarkId] = iconDataUrl;
  }
  await chrome.storage.local.set({ [PRIVATE_ICON_OVERRIDES_KEY]: map });
}

/** 将私人书签的本地存储转换为与浏览器书签一致的结构 */
async function getPrivateData(): Promise<BookmarkData> {
  const [folders, bookmarks, iconOverrides] = await Promise.all([
    getPrivateFolders(),
    getPrivateBookmarks(),
    getPrivateIconOverrides(),
  ]);

  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const resultFolders: FolderItem[] = folders.map((f) => ({ id: f.id, title: f.title, bookmarks: [] }));
  const folderById = new Map(resultFolders.map((f) => [f.id, f]));

  const allBookmarks: BookmarkData['allBookmarks'] = [];
  for (const b of bookmarks) {
    const item: BookmarkItem = {
      id: b.id,
      title: b.title || b.url,
      url: b.url,
      folderId: b.folderId || '',
      folderTitle: b.folderId ? (folderMap.get(b.folderId)?.title ?? '') : '',
    };
    allBookmarks.push(item);
    if (b.folderId) {
      folderById.get(b.folderId)?.bookmarks.push(item);
    }
  }

  return { folders: resultFolders, allBookmarks, iconOverrides };
}

/* ------------------------------ 浏览器书签读取 ------------------------------ */

/** 读取浏览器书签树 + 图标覆盖，返回给 content script */
async function getBookmarkData(): Promise<BookmarkData> {
  const tree = (await chrome.bookmarks.getTree()) as BookmarkNode[];
  const { folders, allBookmarks } = parseBookmarkTree(tree);
  const iconOverrides = await getIconOverrides();
  return { folders, allBookmarks, iconOverrides };
}

/* ------------------------------ 通用动作 ------------------------------ */

/** 在新标签页打开书签链接 */
async function openBookmark(url: string): Promise<void> {
  if (!url) return;
  await chrome.tabs.create({ url });
}

/** 打开 Chrome 快捷键配置页面 */
async function openShortcuts(): Promise<void> {
  await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
}

/** 切换浏览器书签 / 私人书签来源，并通知已注入的 content script 更新界面 */
async function toggleSource(): Promise<void> {
  const result = await chrome.storage.local.get(SOURCE_STORAGE_KEY);
  const current: BookmarkSource = result[SOURCE_STORAGE_KEY] === 'private' ? 'private' : 'browser';
  const next: BookmarkSource = current === 'browser' ? 'private' : 'browser';
  await chrome.storage.local.set({ [SOURCE_STORAGE_KEY]: next });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id != null) {
    await sendToTab(tab.id, { action: 'toggle-source', source: next });
  }
}

/* ------------------------------ 私人书签密码保护 ------------------------------ */

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getPrivatePasswordHash(): Promise<string | undefined> {
  const res = await chrome.storage.local.get(PRIVATE_PASSWORD_HASH_KEY);
  return res[PRIVATE_PASSWORD_HASH_KEY] as string | undefined;
}

async function isPrivateUnlocked(): Promise<boolean> {
  // chrome.storage.session 需要 Chrome 102+，旧版本缺失时按「未解锁」处理，避免抛错
  const session = chrome.storage.session;
  if (!session) return false;
  const res = await session.get(PRIVATE_UNLOCKED_KEY);
  return Boolean(res[PRIVATE_UNLOCKED_KEY]);
}

async function setPrivateUnlockedFlag(unlocked: boolean): Promise<void> {
  const session = chrome.storage.session;
  if (!session) return;
  await session.set({ [PRIVATE_UNLOCKED_KEY]: unlocked });
}

async function getPrivateSecurity(): Promise<{ hasPassword: boolean; unlocked: boolean }> {
  const hash = await getPrivatePasswordHash();
  const unlocked = await isPrivateUnlocked();
  return { hasPassword: Boolean(hash), unlocked };
}

async function setPrivatePassword(password: string): Promise<{ ok?: boolean; error?: string }> {
  if (!password) return { error: '密码不能为空' };
  await chrome.storage.local.set({ [PRIVATE_PASSWORD_HASH_KEY]: await sha256Hex(password) });
  // 设置密码后保持锁定，直到用户通过解锁弹窗输入密码
  await setPrivateUnlockedFlag(false);
  return { ok: true };
}

async function changePrivatePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok?: boolean; error?: string }> {
  const hash = await getPrivatePasswordHash();
  if (!hash) return { error: '尚未设置密码' };
  if ((await sha256Hex(currentPassword)) !== hash) return { error: '当前密码错误' };
  if (!newPassword) return { error: '新密码不能为空' };
  await chrome.storage.local.set({ [PRIVATE_PASSWORD_HASH_KEY]: await sha256Hex(newPassword) });
  // 修改密码后保持锁定，直到用户通过解锁弹窗输入新密码
  await setPrivateUnlockedFlag(false);
  return { ok: true };
}

async function removePrivatePassword(password: string): Promise<{ ok?: boolean; error?: string }> {
  const hash = await getPrivatePasswordHash();
  if (!hash) return { ok: true };
  if ((await sha256Hex(password)) !== hash) return { error: '当前密码错误' };
  await chrome.storage.local.remove(PRIVATE_PASSWORD_HASH_KEY);
  await setPrivateUnlockedFlag(false);
  return { ok: true };
}

async function verifyPrivatePassword(password: string): Promise<{ ok?: boolean; error?: string }> {
  const hash = await getPrivatePasswordHash();
  if (!hash) return { ok: true };
  if ((await sha256Hex(password)) !== hash) return { error: '密码错误' };
  await setPrivateUnlockedFlag(true);
  return { ok: true };
}

/* ------------------------------ 浏览器书签增删改 ------------------------------ */

/** 保存浏览器书签修改（标题 / 链接 / 自定义图标） */
async function saveBookmark(req: {
  id: string;
  title?: string;
  url?: string;
  iconDataUrl?: string | null;
}): Promise<{ ok: boolean }> {
  const update: { title?: string; url?: string } = {};
  if (req.title !== undefined) update.title = req.title;
  if (req.url !== undefined) update.url = req.url;

  if (Object.keys(update).length > 0) {
    await chrome.bookmarks.update(req.id, update);
  }
  if (req.iconDataUrl !== undefined) {
    await setIconOverride(req.id, req.iconDataUrl);
  }
  return { ok: true };
}

/** 删除浏览器书签（同时清理其自定义图标覆盖） */
async function deleteBookmark(id: string): Promise<{ ok: boolean }> {
  await chrome.bookmarks.remove(id);
  await setIconOverride(id, null);
  return { ok: true };
}

/** 在书签栏下新建浏览器文件夹 */
async function createFolder(title: string): Promise<{ ok: boolean; id: string }> {
  const node = await chrome.bookmarks.create({ parentId: '1', title });
  return { ok: true, id: node.id };
}

/** 移动浏览器书签到指定文件夹（可选 index 指定位置） */
async function moveBookmark(id: string, parentId: string, index?: number): Promise<{ ok: boolean }> {
  const destination: { parentId: string; index?: number } = { parentId };
  if (typeof index === 'number') destination.index = index;
  await chrome.bookmarks.move(id, destination);
  return { ok: true };
}

/** 重命名浏览器书签文件夹 */
async function renameFolder(id: string, title: string): Promise<{ ok: boolean }> {
  await chrome.bookmarks.update(id, { title });
  return { ok: true };
}

/** 删除浏览器文件夹及其下所有书签 / 子文件夹，并清理相关自定义图标 */
async function deleteFolder(id: string): Promise<{ ok: boolean }> {
  const subtree = (await chrome.bookmarks.getSubTree(id)) as BookmarkNode[];
  const bookmarkIds: string[] = [];

  const collect = (nodes: BookmarkNode[]) => {
    for (const node of nodes) {
      if (node.url) bookmarkIds.push(node.id);
      if (node.children && node.children.length > 0) collect(node.children);
    }
  };
  collect(subtree);

  await chrome.bookmarks.removeTree(id);

  if (bookmarkIds.length > 0) {
    const map = await getIconOverrides();
    for (const bookmarkId of bookmarkIds) {
      delete map[bookmarkId];
    }
    await chrome.storage.local.set({ [ICON_OVERRIDES_KEY]: map });
  }
  return { ok: true };
}

/* ------------------------------ 私人书签增删改 ------------------------------ */

/** 保存私人书签修改（标题 / 链接 / 自定义图标） */
async function savePrivateBookmark(req: {
  id: string;
  title?: string;
  url?: string;
  iconDataUrl?: string | null;
}): Promise<{ ok: boolean }> {
  const bookmarks = await getPrivateBookmarks();
  const target = bookmarks.find((b) => b.id === req.id);
  if (target) {
    if (req.title !== undefined) target.title = req.title;
    if (req.url !== undefined) target.url = req.url;
    await setPrivateBookmarks(bookmarks);
  }
  if (req.iconDataUrl !== undefined) {
    await setPrivateIconOverride(req.id, req.iconDataUrl);
  }
  return { ok: true };
}

/** 删除私人书签（同时清理其自定义图标覆盖） */
async function deletePrivateBookmark(id: string): Promise<{ ok: boolean }> {
  const bookmarks = await getPrivateBookmarks();
  await setPrivateBookmarks(bookmarks.filter((b) => b.id !== id));
  await setPrivateIconOverride(id, null);
  return { ok: true };
}

/** 新建私人文件夹 */
async function createPrivateFolder(title: string): Promise<{ ok: boolean; id: string }> {
  const folders = await getPrivateFolders();
  const folder: PrivateFolder = { id: newId(), title, createdAt: Date.now() };
  folders.push(folder);
  await setPrivateFolders(folders);
  return { ok: true, id: folder.id };
}

/** 移动私人书签到指定文件夹（parentId 传 '' 表示根目录；可选 index 指定位置） */
async function movePrivateBookmark(
  id: string,
  parentId: string,
  index?: number,
): Promise<{ ok: boolean }> {
  const bookmarks = await getPrivateBookmarks();
  const srcIdx = bookmarks.findIndex((b) => b.id === id);
  if (srcIdx < 0) return { ok: true };

  const item = bookmarks[srcIdx];
  const oldFolderId = item.folderId || '';
  const newFolderId = parentId || '';

  // 移除前，该项在原文件夹内的兄弟下标（用于模拟 chrome.bookmarks.move 的同文件夹 index 语义）
  const oldSiblings = bookmarks.filter((b) => (b.folderId || '') === oldFolderId);
  const oldSiblingIdx = oldSiblings.indexOf(item);

  bookmarks.splice(srcIdx, 1);
  item.folderId = newFolderId;

  // 移除后，目标文件夹内的兄弟节点
  const siblings = bookmarks.filter((b) => (b.folderId || '') === newFolderId);

  let insertIdx: number;
  if (oldFolderId === newFolderId) {
    if (typeof index !== 'number') {
      insertIdx = siblings.length;
    } else {
      let pos = index;
      // Chrome 在同一文件夹内移动时，若源下标小于目标 index，实际位置会 -1
      if (oldSiblingIdx < index) pos = index - 1;
      if (pos < 0) pos = 0;
      if (pos > siblings.length) pos = siblings.length;
      insertIdx = pos;
    }
  } else {
    if (typeof index !== 'number') {
      insertIdx = siblings.length;
    } else {
      insertIdx = Math.max(0, Math.min(index, siblings.length));
    }
  }

  const anchor = siblings[insertIdx];
  if (anchor) {
    const anchorIdx = bookmarks.indexOf(anchor);
    bookmarks.splice(anchorIdx, 0, item);
  } else {
    bookmarks.push(item);
  }

  await setPrivateBookmarks(bookmarks);
  return { ok: true };
}

/** 重命名私人文件夹 */
async function renamePrivateFolder(id: string, title: string): Promise<{ ok: boolean }> {
  const folders = await getPrivateFolders();
  const folder = folders.find((f) => f.id === id);
  if (folder) {
    folder.title = title;
    await setPrivateFolders(folders);
  }
  return { ok: true };
}

/** 删除私人文件夹及其下所有书签，并清理相关自定义图标 */
async function deletePrivateFolder(id: string): Promise<{ ok: boolean }> {
  const folders = await getPrivateFolders();
  await setPrivateFolders(folders.filter((f) => f.id !== id));

  const bookmarks = await getPrivateBookmarks();
  const removed = bookmarks.filter((b) => b.folderId === id);
  await setPrivateBookmarks(bookmarks.filter((b) => b.folderId !== id));

  if (removed.length > 0) {
    const map = await getPrivateIconOverrides();
    for (const b of removed) delete map[b.id];
    await chrome.storage.local.set({ [PRIVATE_ICON_OVERRIDES_KEY]: map });
  }
  return { ok: true };
}

/* ------------------------------ 导入 / 导出 ------------------------------ */

/** 导入书签的节点结构 */
interface ImportNode {
  title: string;
  url?: string;
  children?: ImportNode[];
}

/** 递归创建导入的浏览器书签 / 文件夹 */
async function importBookmarks(nodes: ImportNode[], parentId: string): Promise<{ ok: boolean }> {
  for (const node of nodes) {
    if (node.url) {
      await chrome.bookmarks.create({ parentId, title: node.title, url: node.url });
    } else {
      const folder = await chrome.bookmarks.create({ parentId, title: node.title });
      if (node.children && node.children.length > 0) {
        await importBookmarks(node.children, folder.id);
      }
    }
  }
  return { ok: true };
}

/** 递归创建导入的私人书签 / 文件夹 */
async function importPrivateBookmarks(nodes: ImportNode[], parentId: string): Promise<{ ok: boolean }> {
  for (const node of nodes) {
    if (node.url) {
      const bookmarks = await getPrivateBookmarks();
      bookmarks.push({
        id: newId(),
        folderId: parentId || '',
        title: node.title,
        url: node.url,
        createdAt: Date.now(),
      });
      await setPrivateBookmarks(bookmarks);
    } else {
      const folders = await getPrivateFolders();
      const folder: PrivateFolder = { id: newId(), title: node.title, createdAt: Date.now() };
      folders.push(folder);
      await setPrivateFolders(folders);
      if (node.children && node.children.length > 0) {
        await importPrivateBookmarks(node.children, folder.id);
      }
    }
  }
  return { ok: true };
}

/** 把私人书签的本地存储构造成与 chrome.bookmarks.getTree 相同的树形结构，便于复用导出逻辑 */
function buildPrivateTree(folders: PrivateFolder[], bookmarks: PrivateBookmark[]): BookmarkNode[] {
  const children: BookmarkNode[] = [];

  for (const b of bookmarks) {
    if (!b.folderId) {
      children.push({ id: b.id, title: b.title, url: b.url, dateAdded: b.createdAt });
    }
  }

  for (const f of folders) {
    children.push({
      id: f.id,
      title: f.title,
      dateAdded: f.createdAt,
      children: bookmarks
        .filter((b) => b.folderId === f.id)
        .map((b) => ({ id: b.id, title: b.title, url: b.url, dateAdded: b.createdAt })),
    });
  }

  return [{ id: '0', title: '', children }];
}

/* ------------------------------ 私人 / 浏览器互转 ------------------------------ */

async function getBrowserBookmark(id: string): Promise<{ title: string; url: string } | null> {
  const nodes = (await chrome.bookmarks.get(id)) as BookmarkNode[];
  const node = nodes[0];
  if (!node || !node.url) return null;
  return { title: node.title || node.url, url: node.url };
}

async function getPrivateBookmark(id: string): Promise<{ title: string; url: string } | null> {
  const bookmarks = await getPrivateBookmarks();
  const bookmark = bookmarks.find((b) => b.id === id);
  if (!bookmark) return null;
  return { title: bookmark.title || bookmark.url, url: bookmark.url };
}

/** 复制浏览器书签到私人书签（不修改浏览器书签） */
async function copyBrowserToPrivate(id: string): Promise<{ ok: boolean }> {
  const src = await getBrowserBookmark(id);
  if (!src) return { ok: true };

  const bookmarks = await getPrivateBookmarks();
  const bookmark: PrivateBookmark = {
    id: newId(),
    folderId: '',
    title: src.title,
    url: src.url,
    createdAt: Date.now(),
  };
  bookmarks.push(bookmark);
  await setPrivateBookmarks(bookmarks);

  const browserIcons = await getIconOverrides();
  if (browserIcons[id]) {
    await setPrivateIconOverride(bookmark.id, browserIcons[id]);
  }
  return { ok: true };
}

/** 移动浏览器书签到私人书签（复制后删除浏览器书签） */
async function moveBrowserToPrivate(id: string): Promise<{ ok: boolean }> {
  await copyBrowserToPrivate(id);
  await chrome.bookmarks.remove(id);
  await setIconOverride(id, null);
  return { ok: true };
}

/** 复制私人书签到浏览器书签（不修改私人书签） */
async function copyPrivateToBrowser(id: string): Promise<{ ok: boolean }> {
  const src = await getPrivateBookmark(id);
  if (!src) return { ok: true };

  const node = await chrome.bookmarks.create({ parentId: '1', title: src.title, url: src.url });

  const privateIcons = await getPrivateIconOverrides();
  if (privateIcons[id]) {
    await setIconOverride(node.id, privateIcons[id]);
  }
  return { ok: true };
}

/** 移动私人书签到浏览器书签（复制后删除私人书签） */
async function movePrivateToBrowser(id: string): Promise<{ ok: boolean }> {
  await copyPrivateToBrowser(id);
  await deletePrivateBookmark(id);
  return { ok: true };
}

/* ------------------------------ content script 注入 ------------------------------ */

/** 向指定 tab 发送消息，若 content script 未注入则返回 undefined */
function sendToTab<T = unknown>(tabId: number, message: unknown): Promise<T | undefined> {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(undefined);
      } else {
        resolve(response as T);
      }
    });
  });
}

/** 判断 content script 是否已注入 */
async function isInjected(tabId: number): Promise<boolean> {
  const res = await sendToTab<{ pong?: boolean }>(tabId, { action: 'ping' });
  return Boolean(res && res.pong);
}

/** 唤起/关闭启动器窗口 */
async function toggleLauncher(tab: chrome.tabs.Tab): Promise<void> {
  const tabId = tab.id;
  if (tabId == null) return;

  if (!(await isInjected(tabId))) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js'],
      });
      await sleep(INJECT_WAIT_MS);
    } catch (err) {
      console.warn('yamiBook: 无法注入 content script', err);
      return;
    }
  }

  await sendToTab(tabId, { action: 'toggle' });
}

// 工具栏图标点击
chrome.action.onClicked.addListener((tab) => {
  void toggleLauncher(tab);
});

// 全局快捷键
chrome.commands.onCommand.addListener((command) => {
  void (async () => {
    // 切换书签来源不依赖当前是否有已注入的 content script
    if (command === 'toggle-source') {
      await toggleSource();
      return;
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) return;

    if (command === 'toggle-launcher') {
      await toggleLauncher(tab);
    } else if (command === 'prev-tab' || command === 'next-tab') {
      await sendToTab(tab.id, { action: command });
    }
  })();
});

// 处理来自 content script 的消息
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (!request || typeof request !== 'object') {
    return false;
  }

  const action = (request as { action?: string }).action;
  const source: BookmarkSource = (request as { source?: BookmarkSource }).source ?? 'browser';

  if (action === 'getBookmarkData') {
    const promise = source === 'private' ? getPrivateData() : getBookmarkData();
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'openBookmark') {
    openBookmark((request as { url: string }).url)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'openShortcuts') {
    openShortcuts()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'saveBookmark') {
    const req = request as { id: string; title?: string; url?: string; iconDataUrl?: string | null };
    const promise = source === 'private' ? savePrivateBookmark(req) : saveBookmark(req);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'deleteBookmark') {
    const id = (request as { id: string }).id;
    const promise = source === 'private' ? deletePrivateBookmark(id) : deleteBookmark(id);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'createFolder') {
    const title = (request as { title: string }).title;
    const promise = source === 'private' ? createPrivateFolder(title) : createFolder(title);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'moveBookmark') {
    const req = request as { id: string; parentId: string; index?: number };
    const promise =
      source === 'private'
        ? movePrivateBookmark(req.id, req.parentId, req.index)
        : moveBookmark(req.id, req.parentId, req.index);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'renameFolder') {
    const req = request as { id: string; title: string };
    const promise = source === 'private' ? renamePrivateFolder(req.id, req.title) : renameFolder(req.id, req.title);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'deleteFolder') {
    const id = (request as { id: string }).id;
    const promise = source === 'private' ? deletePrivateFolder(id) : deleteFolder(id);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'exportBookmarks') {
    const promise = source === 'private'
      ? Promise.all([getPrivateFolders(), getPrivateBookmarks()]).then(([folders, bookmarks]) => ({
          tree: buildPrivateTree(folders, bookmarks),
        }))
      : chrome.bookmarks.getTree().then((tree) => ({ tree }));
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'importBookmarks') {
    const req = request as { nodes: ImportNode[]; parentId: string };
    const parentId = req.parentId ?? (source === 'private' ? '' : '1');
    const promise =
      source === 'private'
        ? importPrivateBookmarks(req.nodes ?? [], parentId)
        : importBookmarks(req.nodes ?? [], parentId);
    promise.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'copyToPrivate') {
    copyBrowserToPrivate((request as { id: string }).id)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'moveToPrivate') {
    moveBrowserToPrivate((request as { id: string }).id)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'copyToBrowser') {
    copyPrivateToBrowser((request as { id: string }).id)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'moveToBrowser') {
    movePrivateToBrowser((request as { id: string }).id)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'getPrivateSecurity') {
    getPrivateSecurity()
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'setPrivatePassword') {
    setPrivatePassword((request as { password: string }).password)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'changePrivatePassword') {
    const req = request as { currentPassword: string; password: string };
    changePrivatePassword(req.currentPassword, req.password)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'removePrivatePassword') {
    removePrivatePassword((request as { password: string }).password)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  if (action === 'verifyPrivatePassword') {
    verifyPrivatePassword((request as { password: string }).password)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }

  return false;
});
