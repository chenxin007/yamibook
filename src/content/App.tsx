import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  DragEvent as ReactDragEvent,
  ChangeEvent as ReactChangeEvent,
} from 'react';
import Fuse from 'fuse.js';
import type {
  BookmarkData,
  BookmarkItem,
  FolderItem,
  IconOverrides,
  BookmarkNode,
  BookmarkSource,
} from '../types';
import { sendMessage } from '../lib/messaging';
import { getFaviconUrl } from '../lib/favicon';
import {
  registerToggleHandler,
  registerPrevTabHandler,
  registerNextTabHandler,
  registerSourceSwitchHandler,
} from '../lib/bridge';
import EditModal from './EditModal';
import PasswordModal from './PasswordModal';
import ImportModal from './ImportModal';
import type { PasswordMode, PasswordValues } from './PasswordModal';

// 「全部」Tab 的特殊 id
const ALL_TAB_ID = '__all__';

// 浏览器书签栏的固定 id，作为浏览器书签的「根目录」移动目标
const BROWSER_ROOT_ID = '1';

// 私人书签的「根目录」：空字符串表示不属于任何文件夹
const PRIVATE_ROOT_ID = '';

// 扩展版本号（来自 manifest.json）
const APP_VERSION = chrome.runtime.getManifest().version;

// 主题存储键（保存在 chrome.storage.local）
const THEME_KEY = 'theme';

// 当前书签来源存储键（浏览器书签 / 私人书签）
const SOURCE_KEY = 'bookmarkSource';

// 窗口大小与位置存储键
const RECT_KEY = 'windowRect';

type Theme = 'dark' | 'light';

interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 默认窗口：居中，约占浏览器 60% */
function defaultRect(): WindowRect {
  const width = Math.round(window.innerWidth * 0.6);
  const height = Math.round(window.innerHeight * 0.6);
  return {
    x: Math.round((window.innerWidth - width) / 2),
    y: Math.round((window.innerHeight - height) / 2),
    width,
    height,
  };
}

/** 与 Fuse 保持一致：去掉协议 / www / 末尾斜杠 */
function normalizeUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
}

/** 导入书签时的节点结构 */
interface ImportNode {
  title: string;
  url?: string;
  children?: ImportNode[];
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 复制文本到剪贴板（剪贴板 API 不可用时回退到临时 textarea + execCommand） */
function copyText(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

/** 将书签树节点转为 Netscape Bookmark HTML 片段 */
function bookmarkNodeToHtml(node: BookmarkNode): string {
  if (node.url) {
    const date = node.dateAdded ? Math.floor(node.dateAdded / 1000) : Math.floor(Date.now() / 1000);
    return `        <DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${date}">${escapeHtml(node.title || '')}</A>`;
  }
  const children = (node.children ?? []).map(bookmarkNodeToHtml).join('\n');
  return `        <DT><H3>${escapeHtml(node.title || '未命名文件夹')}</H3>\n        <DL><p>\n${children}\n        </DL><p>`;
}

/** 生成完整的 Netscape Bookmark HTML 文件内容 */
function buildNetscapeHtml(tree: BookmarkNode[]): string {
  const body = (tree[0]?.children ?? []).map(bookmarkNodeToHtml).join('\n');
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    body,
    '</DL><p>',
  ].join('\n');
}

/** 递归解析 Netscape Bookmark HTML 中的 <DL> 结构 */
function parseNetscapeDl(dl: Element): ImportNode[] {
  const nodes: ImportNode[] = [];
  const children = Array.from(dl.children);
  for (let i = 0; i < children.length; i++) {
    const el = children[i];
    if (el.tagName !== 'DT') continue;
    const h3 = el.querySelector(':scope > h3');
    const a = el.querySelector(':scope > a');
    if (h3) {
      let childDl: Element | null = null;
      for (let j = i + 1; j < children.length; j++) {
        const next = children[j];
        if (next.tagName === 'DL') {
          childDl = next;
          i = j;
          break;
        }
        if (next.tagName === 'DT') break;
      }
      nodes.push({
        title: h3.textContent?.trim() || '未命名文件夹',
        children: childDl ? parseNetscapeDl(childDl) : [],
      });
    } else if (a) {
      const url = a.getAttribute('href') || '';
      if (url) nodes.push({ title: a.textContent?.trim() || '', url });
    }
  }
  return nodes;
}

/** 触发浏览器下载文本文件 */
function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- 失效扫描辅助 ----------

/** 补全缺失的协议头，便于 fetch 探测 */
function ensureScheme(url: string): string {
  return /^https?:\/\//i.test(url) ? url : 'https://' + url;
}

/** 提取 URL 的主机名（不含端口），用于去重拉取 favicon */
function hostOf(url: string): string {
  try {
    return new URL(ensureScheme(url)).host;
  } catch {
    return '';
  }
}

/** 探测站点是否可达：no-cors 模式下无法读取状态码，仅能区分「连通」与「网络失败」 */
function fetchWithTimeout(url: string, timeout: number): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  return fetch(ensureScheme(url), {
    method: 'GET',
    mode: 'no-cors',
    cache: 'no-store',
    signal: ctrl.signal,
  })
    .then(() => undefined)
    .finally(() => clearTimeout(timer));
}

/** 尝试拉取站点根目录的 /favicon.ico，成功返回该 URL，失败返回 null */
function tryFetchFavicon(url: string): Promise<string | null> {
  let iconUrl: string;
  try {
    const u = new URL(ensureScheme(url));
    iconUrl = `${u.protocol}//${u.host}/favicon.ico`;
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(iconUrl);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = iconUrl;
  });
}

/** 图标组件：自定义图标优先，加载失败时回退到首字母 */
function BookmarkIcon({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (failed) {
    return (
      <div className="icon-fallback" aria-hidden="true">
        {(title || '?').charAt(0).toUpperCase()}
      </div>
    );
  }
  return <img className="icon" src={src} alt="" draggable={false} onError={() => setFailed(true)} />;
}

export default function App() {
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);

  // 当前书签来源：浏览器书签 / 私人书签
  const [source, setSource] = useState<BookmarkSource>('browser');
  const sourceRef = useRef<BookmarkSource>('browser');

  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [allBookmarks, setAllBookmarks] = useState<BookmarkItem[]>([]);
  const [iconOverrides, setIconOverrides] = useState<IconOverrides>({});

  // 失效扫描：书签 id → 可用/失效；扫描拉取到的站点图标；扫描进度与结果提示
  const [linkStatus, setLinkStatus] = useState<Record<string, 'ok' | 'fail'>>({});
  const [scanIcons, setScanIcons] = useState<Record<string, string>>({});
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanDone, setScanDone] = useState<{ ok: number; fail: number } | null>(null);

  const [activeTabId, setActiveTabId] = useState<string>(ALL_TAB_ID);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [rect, setRect] = useState<WindowRect>(defaultRect);
  const rectRef = useRef<WindowRect>(defaultRect());
  const [editing, setEditing] = useState<BookmarkItem | null>(null);
  const [theme, setTheme] = useState<Theme>('dark');
  const [menuBookmark, setMenuBookmark] = useState<BookmarkItem | null>(null);
  const [tabMenu, setTabMenu] = useState<{ folderId: string; x: number; y: number } | null>(null);
  // 导入 JSON 的目标文件夹 id（ALL_TAB_ID 表示导入到根目录），非 null 时打开导入弹窗
  const [importTarget, setImportTarget] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);

  // 私人书签密码保护状态
  const [hasPrivatePassword, setHasPrivatePassword] = useState(false);
  const [privateUnlocked, setPrivateUnlocked] = useState(false);
  const [passwordModal, setPasswordModal] = useState<PasswordMode | null>(null);

  // 自定义显示顺序：Tab（文件夹）顺序、「全部」Tab 的书签顺序
  const [tabOrder, setTabOrder] = useState<string[]>([]);
  const [allOrder, setAllOrder] = useState<string[]>([]);

  // 拖拽书签悬停在某个文件夹 Tab 上时高亮，提示可放入该分类
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);

  // 新建 / 重命名 Tab 的内联输入状态
  const [creating, setCreating] = useState(false);
  const [createValue, setCreateValue] = useState('');
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const inputCommittedRef = useRef(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedIndexRef = useRef(0);
  const displayBookmarksRef = useRef<BookmarkItem[]>([]);
  const dragTabIdRef = useRef<string | null>(null);
  const dragBookmarkIdRef = useRef<string | null>(null);

  // 根据来源计算「根目录」id 与自定义排序的存储键
  const rootFolderId = source === 'private' ? PRIVATE_ROOT_ID : BROWSER_ROOT_ID;
  const tabOrderKey = source === 'private' ? 'privateTabOrder' : 'tabOrder';
  const allOrderKey = source === 'private' ? 'privateAllOrder' : 'allOrder';
  const lastTabKey = source === 'private' ? 'privateLastTab' : 'lastTab';
  const linkStatusKey = source === 'private' ? 'privateLinkStatus' : 'linkStatus';
  const scanIconKey = source === 'private' ? 'privateScanIcons' : 'scanIcons';

  // 私人书签是否处于锁定状态（已设置密码且本次会话尚未解锁）
  const privateLocked = source === 'private' && hasPrivatePassword && !privateUnlocked;

  // 拉取书签数据（挂载时 & 每次显示时刷新）
  const loadData = useCallback(async (src?: BookmarkSource) => {
    const target = src ?? sourceRef.current;
    try {
      const data = await sendMessage<BookmarkData>({ action: 'getBookmarkData', source: target });
      // 若等待期间用户切换了来源，丢弃过期数据，避免不同来源数据互相覆盖
      if (sourceRef.current !== target) return;
      setFolders(data.folders ?? []);
      setAllBookmarks(data.allBookmarks ?? []);
      setIconOverrides(data.iconOverrides ?? {});
    } catch (err) {
      console.warn('yamiBook: 读取书签失败', err);
    }
  }, []);

  // Fuse 模糊搜索索引（沿用原项目 keys / threshold 配置）
  const fuse = useMemo(() => {
    const list = allBookmarks.map((b) => ({ ...b, url: normalizeUrl(b.url) }));
    return new Fuse(list, {
      keys: ['title', 'url'],
      threshold: 0.4,
      includeScore: true,
    });
  }, [allBookmarks]);

  // 搜索结果（搜索时忽略 Tab 筛选，检索全部书签）
  const searchResults = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    const byId = new Map(allBookmarks.map((b) => [b.id, b]));
    return fuse
      .search(q)
      .map((r) => byId.get((r.item as BookmarkItem).id))
      .filter((b): b is BookmarkItem => Boolean(b));
  }, [query, fuse, allBookmarks]);

  // 按自定义顺序排列「全部」Tab 的书签（未知/新书签追加到末尾）
  const orderedAllBookmarks = useMemo(() => {
    const order = allOrder.length > 0 ? allOrder : allBookmarks.map((b) => b.id);
    const map = new Map(allBookmarks.map((b) => [b.id, b]));
    const seen = new Set<string>();
    const result: BookmarkItem[] = [];
    for (const id of order) {
      const b = map.get(id);
      if (b && !seen.has(id)) {
        result.push(b);
        seen.add(id);
      }
    }
    for (const b of allBookmarks) {
      if (!seen.has(b.id)) {
        result.push(b);
        seen.add(b.id);
      }
    }
    return result;
  }, [allBookmarks, allOrder]);

  // 当前需要渲染的书签：有搜索词显示搜索结果，否则显示当前 Tab
  const displayBookmarks = useMemo(() => {
    if (query.trim()) return searchResults;
    if (activeTabId === ALL_TAB_ID) return orderedAllBookmarks;
    return folders.find((f) => f.id === activeTabId)?.bookmarks ?? [];
  }, [query, searchResults, activeTabId, orderedAllBookmarks, folders]);

  // 完整 Tab 顺序（「全部」+ 各文件夹），持久化中会包含 '__all__'，用于渲染与快捷键切换
  const orderedTabIds = useMemo(() => {
    const order = tabOrder.length > 0 ? tabOrder : [ALL_TAB_ID, ...folders.map((f) => f.id)];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const id of order) {
      if ((id === ALL_TAB_ID || folders.some((f) => f.id === id)) && !seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    }
    // 新出现的文件夹追加到末尾；「全部」兜底保证始终存在
    for (const f of folders) {
      if (!seen.has(f.id)) {
        result.push(f.id);
        seen.add(f.id);
      }
    }
    if (!seen.has(ALL_TAB_ID)) result.push(ALL_TAB_ID);
    return result;
  }, [folders, tabOrder]);

  const tabIds = orderedTabIds;
  const tabIdsRef = useRef<string[]>([]);
  const activeTabIdRef = useRef(ALL_TAB_ID);

  // 同步 ref（供稳定的键盘监听使用）
  useEffect(() => {
    displayBookmarksRef.current = displayBookmarks;
  }, [displayBookmarks]);
  useEffect(() => {
    selectedIndexRef.current = selectedIndex;
  }, [selectedIndex]);
  useEffect(() => {
    tabIdsRef.current = tabIds;
  }, [tabIds]);
  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  useEffect(() => {
    rectRef.current = rect;
  }, [rect]);

  // 显示 / 隐藏控制
  const show = useCallback(() => {
    visibleRef.current = true;
    setVisible(true);
    setQuery('');
    setSelectedIndex(0);
    setShowSettings(false);
    setShowAbout(false);
    // 恢复上次选中的 Tab（无记录或已失效时选中第一个 Tab）
    void chrome.storage.local.get(lastTabKey).then((res) => {
      const saved = res[lastTabKey] as string | undefined;
      if (saved && tabIdsRef.current.includes(saved)) setActiveTabId(saved);
      else setActiveTabId(tabIdsRef.current[0] ?? ALL_TAB_ID);
    });
    // 每次弹出都居中显示（不记住上次位置，仅保留窗口大小）
    setRect((r) => ({
      ...r,
      x: Math.round((window.innerWidth - r.width) / 2),
      y: Math.round((window.innerHeight - r.height) / 2),
    }));
    void loadData();
  }, [loadData, lastTabKey]);

  const hide = useCallback(() => {
    visibleRef.current = false;
    setVisible(false);
    setEditing(null);
    setPasswordModal(null);
    // 保存当前窗口大小，下次打开时恢复（位置不记忆，始终居中）
    const { width, height } = rectRef.current;
    void chrome.storage.local.set({ [RECT_KEY]: { width, height } });
    // 记住当前选中的 Tab，下次打开时恢复
    void chrome.storage.local.set({ [lastTabKey]: activeTabIdRef.current });
  }, [lastTabKey]);

  const toggle = useCallback(() => {
    if (visibleRef.current) hide();
    else show();
  }, [show, hide]);

  // 切换书签来源（浏览器书签 / 私人书签）
  const switchSource = useCallback((next: BookmarkSource) => {
    sourceRef.current = next;
    setSource(next);
    setActiveTabId(ALL_TAB_ID);
    setSelectedIndex(0);
    setQuery('');
    setTabOrder([]);
    setAllOrder([]);
    setShowSettings(false);
    setPasswordModal(null);
    // 重置失效扫描的界面状态（扫描仍在后台进行的，落盘结果不会串到新来源）
    setScanning(false);
    setScanProgress(null);
    setScanDone(null);
    void chrome.storage.local.set({ [SOURCE_KEY]: next });
  }, []);

  // 白天 / 黑夜主题切换
  const toggleTheme = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void chrome.storage.local.set({ [THEME_KEY]: next });
  }, [theme]);

  // 拉取私人书签密码保护状态（是否已设置密码 / 本会话是否已解锁）
  const refreshSecurity = useCallback(async () => {
    const res = await sendMessage<{ hasPassword: boolean; unlocked: boolean }>({
      action: 'getPrivateSecurity',
    });
    setHasPrivatePassword(res.hasPassword);
    setPrivateUnlocked(res.unlocked);
  }, []);

  // 解锁私人书签
  const handleUnlock = useCallback(async (values: PasswordValues) => {
    const res = await sendMessage<{ ok?: boolean; error?: string }>({
      action: 'verifyPrivatePassword',
      password: values.password ?? '',
    });
    if (res?.error) return res.error;
    setPrivateUnlocked(true);
    return null;
  }, []);

  const handleUnlockCancel = useCallback(() => {
    switchSource('browser');
  }, [switchSource]);

  // 设置 / 修改 / 取消私人密码
  const handlePasswordSubmit = useCallback(
    async (values: PasswordValues) => {
      let action: string;
      let payload: Record<string, string> = {};
      if (passwordModal === 'set') {
        action = 'setPrivatePassword';
        payload = { password: values.password ?? '' };
      } else if (passwordModal === 'modify') {
        action = 'changePrivatePassword';
        payload = { currentPassword: values.currentPassword ?? '', password: values.password ?? '' };
      } else if (passwordModal === 'remove') {
        action = 'removePrivatePassword';
        payload = { password: values.currentPassword ?? '' };
      } else {
        return null;
      }

      const res = await sendMessage<{ ok?: boolean; error?: string }>({ action, ...payload });
      if (res?.error) return res.error;
      await refreshSecurity();
      setPasswordModal(null);
      return null;
    },
    [passwordModal, refreshSecurity],
  );

  const openBookmark = useCallback(
    (b: BookmarkItem) => {
      void sendMessage({ action: 'openBookmark', url: b.url });
      hide();
    },
    [hide],
  );

  // 删除书签：调用后台删除后重新拉取数据
  const deleteBookmark = useCallback(
    async (b: BookmarkItem) => {
      try {
        await sendMessage({ action: 'deleteBookmark', id: b.id, source });
        await loadData();
      } catch (err) {
        console.warn('yamiBook: 删除失败', err);
        alert('删除失败：' + String(err));
      }
    },
    [loadData, source],
  );

  // 移动书签到指定文件夹（或根目录）
  const moveBookmark = useCallback(
    async (id: string, parentId: string) => {
      try {
        await sendMessage({ action: 'moveBookmark', id, parentId, source });
        setMenuBookmark(null);
        await loadData();
      } catch (err) {
        console.warn('yamiBook: 移动失败', err);
        alert('移动失败：' + String(err));
      }
    },
    [loadData, source],
  );

  // 新建文件夹：提交名称
  const commitCreate = useCallback(async () => {
    if (inputCommittedRef.current) return;
    inputCommittedRef.current = true;
    const name = createValue.trim();
    setCreating(false);
    setCreateValue('');
    if (!name) return;
    try {
      const res = await sendMessage<{ ok: boolean; id: string }>({ action: 'createFolder', title: name, source });
      if (res?.id) {
        await loadData();
        setActiveTabId(res.id);
      }
    } catch (err) {
      console.warn('yamiBook: 新建文件夹失败', err);
      alert('新建失败：' + String(err));
    }
  }, [createValue, loadData, source]);

  // 重命名文件夹：提交名称
  const commitRename = useCallback(async () => {
    if (inputCommittedRef.current) return;
    inputCommittedRef.current = true;
    const id = renamingTabId;
    const name = renameValue.trim();
    setRenamingTabId(null);
    setRenameValue('');
    if (!id || !name) return;
    try {
      await sendMessage({ action: 'renameFolder', id, title: name, source });
      await loadData();
    } catch (err) {
      console.warn('yamiBook: 重命名失败', err);
      alert('重命名失败：' + String(err));
    }
  }, [renamingTabId, renameValue, loadData, source]);

  // 删除文件夹（含其下所有书签）
  const deleteFolder = useCallback(
    async (folderId: string) => {
      setTabMenu(null);
      const folder = folders.find((f) => f.id === folderId);
      const title = folder?.title ?? '该文件夹';
      if (!window.confirm(`确定删除文件夹「${title}」及其下所有书签吗？此操作不可恢复。`)) {
        return;
      }
      try {
        await sendMessage({ action: 'deleteFolder', id: folderId, source });
        if (activeTabId === folderId) setActiveTabId(ALL_TAB_ID);
        await loadData();
      } catch (err) {
        console.warn('yamiBook: 删除文件夹失败', err);
        alert('删除失败：' + String(err));
      }
    },
    [folders, activeTabId, loadData, source],
  );

  // Tab 右键「分享」：生成 JSON（[{ url, title }]）并复制到剪贴板
  const handleShare = useCallback(
    (folderId: string) => {
      setTabMenu(null);
      const items =
        folderId === ALL_TAB_ID
          ? allBookmarks
          : folders.find((f) => f.id === folderId)?.bookmarks ?? [];
      if (items.length === 0) {
        alert('没有可分享的书签');
        return;
      }
      const json = JSON.stringify(items.map((b) => ({ url: b.url, title: b.title })), null, 2);
      const done = () => alert(`已复制 ${items.length} 条书签的 JSON 数据到剪贴板`);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(json).then(done).catch(() => {
          if (copyText(json)) done();
          else alert('复制失败，请重试');
        });
      } else if (copyText(json)) {
        done();
      } else {
        alert('复制失败，请重试');
      }
    },
    [allBookmarks, folders],
  );

  // Tab 右键「导入」：打开 JSON 导入弹窗
  const handleOpenImport = useCallback((folderId: string) => {
    setTabMenu(null);
    setImportTarget(folderId);
  }, []);

  // 提交导入：解析 JSON 并导入到目标文件夹（全部 → 根目录）
  const handleImportSubmit = useCallback(
    async (json: string): Promise<string | null> => {
      if (!importTarget) return '目标文件夹缺失';
      let parsed: unknown;
      try {
        parsed = JSON.parse(json);
      } catch {
        return 'JSON 格式错误，请检查内容';
      }
      if (!Array.isArray(parsed)) return 'JSON 必须是书签数组';
      const nodes: ImportNode[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const url = (item as { url?: unknown }).url;
        if (typeof url !== 'string' || !url.trim()) continue;
        const rawTitle = (item as { title?: unknown }).title;
        const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : url.trim();
        nodes.push({ title, url: url.trim() });
      }
      if (nodes.length === 0) return '未解析到有效书签（至少需要 url 字段）';
      const parentId = importTarget === ALL_TAB_ID ? rootFolderId : importTarget;
      try {
        await sendMessage({ action: 'importBookmarks', nodes, parentId, source });
        await loadData();
        return null;
      } catch (err) {
        return '导入失败：' + String(err);
      }
    },
    [importTarget, rootFolderId, source, loadData],
  );

  // Tab 右键「失效扫描」：并发探测文件夹内所有书签站点是否可达，
  // 为可用站点打「可用」标签，并尝试拉取站点 /favicon.ico 作为图标（同主机只拉一次）
  const scanFolder = useCallback(
    async (folderId: string) => {
      const scanSource = sourceRef.current;
      const statusKey = scanSource === 'private' ? 'privateLinkStatus' : 'linkStatus';
      const iconKey = scanSource === 'private' ? 'privateScanIcons' : 'scanIcons';
      setTabMenu(null);
      if (scanning) return;
      const items =
        folderId === ALL_TAB_ID
          ? allBookmarks
          : folders.find((f) => f.id === folderId)?.bookmarks ?? [];
      if (items.length === 0) {
        alert('该文件夹没有书签');
        return;
      }
      setScanning(true);
      setScanProgress({ done: 0, total: items.length });
      setScanDone(null);

      const status: Record<string, 'ok' | 'fail'> = {};
      const icons: Record<string, string> = {};
      const hostIcon: Record<string, string> = {};
      let done = 0;
      let index = 0;
      const CONCURRENCY = 6;
      const worker = async () => {
        while (index < items.length) {
          const b = items[index++];
          let ok = false;
          try {
            await fetchWithTimeout(b.url, 8000);
            ok = true;
          } catch {
            ok = false;
          }
          status[b.id] = ok ? 'ok' : 'fail';
          done += 1;
          setScanProgress({ done, total: items.length });
          // 可用且无自定义图标：尝试拉取该站点根目录 /favicon.ico
          if (ok && !iconOverrides[b.id]) {
            const host = hostOf(b.url);
            let iconUrl = hostIcon[host];
            if (iconUrl === undefined) {
              iconUrl = (await tryFetchFavicon(b.url)) ?? '';
              hostIcon[host] = iconUrl;
            }
            if (iconUrl) icons[b.id] = iconUrl;
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker()),
      );

      const mergedStatus = { ...linkStatus, ...status };
      const mergedIcons = { ...scanIcons, ...icons };
      void chrome.storage.local.set({ [statusKey]: mergedStatus, [iconKey]: mergedIcons });
      // 扫描期间用户切走了来源则只落盘、不更新界面，避免串源
      if (sourceRef.current === scanSource) {
        setLinkStatus(mergedStatus);
        setScanIcons(mergedIcons);
      }
      setScanning(false);
      setScanProgress(null);
      let okCount = 0;
      let failCount = 0;
      for (const v of Object.values(status)) {
        if (v === 'ok') okCount += 1;
        else failCount += 1;
      }
      setScanDone({ ok: okCount, fail: failCount });
    },
    [allBookmarks, folders, iconOverrides, linkStatus, scanIcons, scanning],
  );

  // 拖拽调整 Tab（「全部」+ 文件夹）显示顺序
  const reorderTab = useCallback(
    (fromId: string, targetId: string, before: boolean) => {
      if (fromId === targetId) return;
      const current = orderedTabIds;
      const fromIdx = current.indexOf(fromId);
      if (fromIdx < 0) return;
      const next = current.filter((id) => id !== fromId);
      let targetIdx = next.indexOf(targetId);
      if (targetIdx < 0) return;
      if (!before) targetIdx += 1;
      next.splice(targetIdx, 0, fromId);
      setTabOrder(next);
      void chrome.storage.local.set({ [tabOrderKey]: next });
    },
    [orderedTabIds, tabOrderKey],
  );

  // 拖到「+」按钮处：移动到末尾
  const reorderTabToEnd = useCallback(
    (fromId: string) => {
      const current = orderedTabIds;
      const fromIdx = current.indexOf(fromId);
      if (fromIdx < 0) return;
      const next = current.filter((id) => id !== fromId);
      next.push(fromId);
      setTabOrder(next);
      void chrome.storage.local.set({ [tabOrderKey]: next });
    },
    [orderedTabIds, tabOrderKey],
  );

  // 拖拽调整「全部」Tab 书签顺序（自定义顺序）
  const reorderAllBookmark = useCallback(
    (fromId: string, targetId: string, before: boolean) => {
      if (fromId === targetId) return;
      const current = orderedAllBookmarks.map((b) => b.id);
      const fromIdx = current.indexOf(fromId);
      if (fromIdx < 0) return;
      const next = current.filter((id) => id !== fromId);
      let targetIdx = next.indexOf(targetId);
      if (targetIdx < 0) return;
      if (!before) targetIdx += 1;
      next.splice(targetIdx, 0, fromId);
      setAllOrder(next);
      void chrome.storage.local.set({ [allOrderKey]: next });
    },
    [orderedAllBookmarks, allOrderKey],
  );

  // 拖拽调整某文件夹内书签顺序（浏览器写入原生顺序，私人写入本地存储）
  const reorderBookmarkInFolder = useCallback(
    async (fromId: string, targetId: string, before: boolean) => {
      if (fromId === targetId) return;
      const folder = folders.find((f) => f.id === activeTabId);
      if (!folder) return;
      const list = folder.bookmarks.map((b) => b.id);
      const tgtIdx = list.indexOf(targetId);
      if (tgtIdx < 0) return;
      let index = tgtIdx;
      if (!before) index = tgtIdx + 1;
      try {
        await sendMessage({ action: 'moveBookmark', id: fromId, parentId: folder.id, index, source });
        await loadData();
      } catch (err) {
        console.warn('yamiBook: 排序失败', err);
      }
    },
    [folders, activeTabId, loadData, source],
  );

  // 拖放事件：书签拖到文件夹 Tab 上 → 移动到该文件夹；Tab 拖到 Tab 上 → 调整顺序
  const handleTabDrop = useCallback(
    (targetId: string, e: ReactDragEvent) => {
      e.preventDefault();
      const bookmarkId = dragBookmarkIdRef.current;
      if (bookmarkId) {
        setDragOverTabId(null);
        // 「全部」不是真实文件夹，书签拖到它上面不移动
        if (targetId === ALL_TAB_ID) return;
        // 已在目标文件夹内则跳过，避免无意义的移动/重排
        const b = allBookmarks.find((x) => x.id === bookmarkId);
        if (b && b.folderId !== targetId) void moveBookmark(bookmarkId, targetId);
        return;
      }
      const fromId = dragTabIdRef.current;
      if (!fromId || fromId === targetId) return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const before = e.clientX < rect.left + rect.width / 2;
      reorderTab(fromId, targetId, before);
    },
    [reorderTab, moveBookmark, allBookmarks],
  );

  // 拖放事件：Tab 拖到「+」按钮（移动到末尾）
  const handleTabDropEnd = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      const fromId = dragTabIdRef.current;
      if (fromId) reorderTabToEnd(fromId);
    },
    [reorderTabToEnd],
  );

  // 拖放事件：书签拖到某个书签卡片上
  const handleBookmarkDrop = useCallback(
    (targetId: string, e: ReactDragEvent) => {
      e.preventDefault();
      const fromId = dragBookmarkIdRef.current;
      if (!fromId || fromId === targetId) return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      if (activeTabId === ALL_TAB_ID) reorderAllBookmark(fromId, targetId, before);
      else void reorderBookmarkInFolder(fromId, targetId, before);
    },
    [activeTabId, reorderAllBookmark, reorderBookmarkInFolder],
  );

  // 导出书签为 HTML（Netscape 格式）
  const handleExport = useCallback(async () => {
    setShowSettings(false);
    try {
      const res = await sendMessage<{ tree: BookmarkNode[] }>({ action: 'exportBookmarks', source });
      const html = buildNetscapeHtml(res?.tree ?? []);
      const filename = source === 'private' ? 'yamiBook-private-bookmarks.html' : 'yamiBook-bookmarks.html';
      downloadTextFile(filename, html);
    } catch (err) {
      console.warn('yamiBook: 导出失败', err);
      alert('导出失败：' + String(err));
    }
  }, [source]);

  // 点击「导入」：打开文件选择框
  const handleImportClick = useCallback(() => {
    setShowSettings(false);
    fileInputRef.current?.click();
  }, []);

  // 点击「快捷键」：打开 Chrome 快捷键配置页面
  const handleOpenShortcuts = useCallback(() => {
    setShowSettings(false);
    void sendMessage({ action: 'openShortcuts' });
  }, []);

  // 解析并导入用户选择的 HTML 文件
  const handleImportFile = useCallback(
    async (e: ReactChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const doc = new DOMParser().parseFromString(text, 'text/html');
        const rootDl = doc.querySelector('dl');
        const nodes = rootDl ? parseNetscapeDl(rootDl) : [];
        if (nodes.length === 0) {
          alert('未在文件中解析到书签');
          return;
        }
        await sendMessage({ action: 'importBookmarks', nodes, parentId: rootFolderId, source });
        await loadData();
      } catch (err) {
        console.warn('yamiBook: 导入失败', err);
        alert('导入失败：' + String(err));
      }
    },
    [loadData, rootFolderId, source],
  );

  // 复制浏览器书签到私人书签（不修改浏览器书签）
  const copyToPrivate = useCallback(async (b: BookmarkItem) => {
    setMenuBookmark(null);
    try {
      const res = await sendMessage<{ ok?: boolean; error?: string }>({ action: 'copyToPrivate', id: b.id });
      if (res?.error) throw new Error(res.error);
    } catch (err) {
      console.warn('yamiBook: 复制到私人书签失败', err);
      alert('复制失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, []);

  // 移动浏览器书签到私人书签（复制后删除浏览器书签）
  const moveToPrivate = useCallback(
    async (b: BookmarkItem) => {
      setMenuBookmark(null);
      try {
        const res = await sendMessage<{ ok?: boolean; error?: string }>({ action: 'moveToPrivate', id: b.id });
        if (res?.error) throw new Error(res.error);
        await loadData(sourceRef.current);
      } catch (err) {
        console.warn('yamiBook: 移动到私人书签失败', err);
        alert('移动失败：' + (err instanceof Error ? err.message : String(err)));
      }
    },
    [loadData],
  );

  // 复制私人书签到浏览器书签（不修改私人书签）
  const copyToBrowser = useCallback(async (b: BookmarkItem) => {
    setMenuBookmark(null);
    try {
      const res = await sendMessage<{ ok?: boolean; error?: string }>({ action: 'copyToBrowser', id: b.id });
      if (res?.error) throw new Error(res.error);
    } catch (err) {
      console.warn('yamiBook: 复制到浏览器书签失败', err);
      alert('复制失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, []);

  // 移动私人书签到浏览器书签（复制后删除私人书签）
  const moveToBrowser = useCallback(
    async (b: BookmarkItem) => {
      setMenuBookmark(null);
      try {
        const res = await sendMessage<{ ok?: boolean; error?: string }>({ action: 'moveToBrowser', id: b.id });
        if (res?.error) throw new Error(res.error);
        await loadData(sourceRef.current);
      } catch (err) {
        console.warn('yamiBook: 移动到浏览器书签失败', err);
        alert('移动失败：' + (err instanceof Error ? err.message : String(err)));
      }
    },
    [loadData],
  );

  // 快捷键切换 Tab（prev-tab / next-tab 由后台转发到这里）
  const stepTab = useCallback((dir: 1 | -1) => {
    if (!visibleRef.current) return;
    const ids = tabIdsRef.current;
    if (ids.length === 0) return;
    setActiveTabId((cur) => {
      const idx = ids.indexOf(cur);
      const next = idx < 0 ? 0 : (idx + dir + ids.length) % ids.length;
      return ids[next];
    });
  }, []);

  const prevTab = useCallback(() => stepTab(-1), [stepTab]);
  const nextTab = useCallback(() => stepTab(1), [stepTab]);

  // 挂载时注册切换显示 / 切换 Tab / 切换书签来源消息（数据加载由来源切换 effect 处理）
  useEffect(() => {
    const offToggle = registerToggleHandler(toggle);
    const offPrevTab = registerPrevTabHandler(prevTab);
    const offNextTab = registerNextTabHandler(nextTab);
    const offSource = registerSourceSwitchHandler((next) => switchSource(next));
    return () => {
      offToggle();
      offPrevTab();
      offNextTab();
      offSource();
    };
  }, [toggle, prevTab, nextTab, switchSource]);

  // 读取已保存的主题（默认黑夜）
  useEffect(() => {
    let cancelled = false;
    chrome.storage.local
      .get(THEME_KEY)
      .then((res) => {
        if (cancelled) return;
        const saved = res[THEME_KEY];
        if (saved === 'light' || saved === 'dark') setTheme(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 读取已保存的书签来源（默认浏览器书签）
  useEffect(() => {
    let cancelled = false;
    chrome.storage.local
      .get(SOURCE_KEY)
      .then((res) => {
        if (cancelled) return;
        const saved = res[SOURCE_KEY];
        if (saved === 'browser' || saved === 'private') {
          sourceRef.current = saved;
          setSource(saved);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 读取私人书签密码保护状态
  useEffect(() => {
    void refreshSecurity();
  }, [refreshSecurity]);

  // 读取已保存的窗口大小，下次打开时恢复（位置不保存，始终居中）
  useEffect(() => {
    let cancelled = false;
    chrome.storage.local
      .get(RECT_KEY)
      .then((res) => {
        if (cancelled) return;
        const saved = res[RECT_KEY] as { width?: number; height?: number } | undefined;
        if (saved && typeof saved.width === 'number' && typeof saved.height === 'number') {
          const width = Math.max(360, saved.width);
          const height = Math.max(240, saved.height);
          const restored: WindowRect = {
            width,
            height,
            x: Math.round((window.innerWidth - width) / 2),
            y: Math.round((window.innerHeight - height) / 2),
          };
          rectRef.current = restored;
          setRect(restored);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 书签来源变化时：加载对应数据 + 读取对应来源的拖拽顺序 / 失效扫描结果
  useEffect(() => {
    void loadData(source);

    let cancelled = false;
    chrome.storage.local
      .get([tabOrderKey, allOrderKey, linkStatusKey, scanIconKey])
      .then((res) => {
        if (cancelled) return;
        setTabOrder(Array.isArray(res[tabOrderKey]) ? (res[tabOrderKey] as string[]) : []);
        setAllOrder(Array.isArray(res[allOrderKey]) ? (res[allOrderKey] as string[]) : []);
        setLinkStatus((res[linkStatusKey] as Record<string, 'ok' | 'fail'>) ?? {});
        setScanIcons((res[scanIconKey] as Record<string, string>) ?? {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [source, loadData, tabOrderKey, allOrderKey, linkStatusKey, scanIconKey]);

  // 显示后聚焦搜索框
  useEffect(() => {
    if (visible) {
      const t = setTimeout(() => searchRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [visible]);

  // 键盘导航（方向键 / Enter / ESC）
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      // 编辑弹窗 / 密码设置弹窗 / JSON 导入弹窗打开时，键盘事件交给弹窗处理，避免误触
      if (editing || passwordModal || importTarget !== null) return;

      // 解锁弹窗显示时，仅响应 ESC 关闭面板，其余按键交给密码输入框
      if (privateLocked) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          hide();
        }
        return;
      }

      // Shadow DOM 会把跨出边界的事件 e.target 重定向为宿主节点（#yamibook-root），
      // 因此这里用 composedPath 取真实路径上的元素，才能正确判断焦点是否在输入框中
      const path = e.composedPath();
      const isEl = (el: unknown): el is HTMLElement =>
        !!el && typeof el === 'object' && 'tagName' in el && 'classList' in el;

      // 新建 / 重命名 Tab 的输入框由自身处理键盘事件，这里不拦截
      if (path.some((el) => isEl(el) && el.classList.contains('tab-input'))) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hide();
        return;
      }
      const count = displayBookmarksRef.current.length;
      if (count === 0) return;

      // 正在输入框内输入时不响应单键导航（避免 q/w 触发切书签）
      const isTyping = path.some(
        (el) => isEl(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable),
      );

      if (e.key === 'ArrowDown' || (e.key === 'w' && !isTyping)) {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % count);
      } else if (e.key === 'ArrowUp' || (e.key === 'q' && !isTyping)) {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + count) % count);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const b = displayBookmarksRef.current[selectedIndexRef.current];
        if (b) openBookmark(b);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, editing, passwordModal, importTarget, privateLocked, hide, openBookmark]);

  // 选中项变化时滚动到可视区域
  useEffect(() => {
    if (!visible) return;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedIndex, visible, displayBookmarks]);

  // 搜索词 / Tab 变化时重置选中项
  useEffect(() => {
    setSelectedIndex(0);
  }, [displayBookmarks]);

  // 拖拽窗口（标题栏）
  const onTitlePointerDown = useCallback(
    (e: ReactPointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = rect.x;
      const origY = rect.y;
      const onMove = (ev: PointerEvent) => {
        setRect((r) => ({ ...r, x: origX + (ev.clientX - startX), y: origY + (ev.clientY - startY) }));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [rect],
  );

  // 拖拽调整窗口大小（右下角）
  const onResizePointerDown = useCallback(
    (e: ReactPointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = rect.width;
      const origH = rect.height;
      const onMove = (ev: PointerEvent) => {
        setRect((r) => ({
          ...r,
          width: Math.max(360, origW + (ev.clientX - startX)),
          height: Math.max(240, origH + (ev.clientY - startY)),
        }));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [rect],
  );

  const saveEdit = useCallback(
    async (id: string, title: string, url: string, iconDataUrl: string | null | undefined) => {
      const payload: { id: string; title: string; url: string; iconDataUrl?: string | null } = {
        id,
        title,
        url,
      };
      if (iconDataUrl !== undefined) payload.iconDataUrl = iconDataUrl;

      try {
        await sendMessage({ action: 'saveBookmark', ...payload, source });
        // 本地同步更新，避免整页重新拉取
        setAllBookmarks((list) => list.map((b) => (b.id === id ? { ...b, title, url } : b)));
        setFolders((list) =>
          list.map((f) => ({
            ...f,
            bookmarks: f.bookmarks.map((b) => (b.id === id ? { ...b, title, url } : b)),
          })),
        );
        if (iconDataUrl !== undefined) {
          setIconOverrides((map) => {
            const next = { ...map };
            if (iconDataUrl === null) delete next[id];
            else next[id] = iconDataUrl;
            return next;
          });
        }
        setEditing(null);
      } catch (err) {
        console.warn('yamiBook: 保存失败', err);
        alert('保存失败：' + String(err));
      }
    },
    [source],
  );

  if (!visible) return null;

  return (
    <div className={theme === 'light' ? 'overlay light' : 'overlay'} onClick={hide}>
      <div
        className="window"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        onClick={(e) => {
          e.stopPropagation();
          setMenuBookmark(null);
          setTabMenu(null);
          setShowSettings(false);
        }}
      >
        {/* 标题栏：可拖拽移动窗口 */}
        <div className="titlebar" onPointerDown={onTitlePointerDown}>
          <span className="titlebar-title">yamiBook</span>
          <div className="titlebar-actions" onPointerDown={(e) => e.stopPropagation()}>
            <div className="settings-wrap">
              <button
                className="titlebar-btn"
                title="设置"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowSettings((v) => !v);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
              {showSettings && (
                <div className="settings-menu" onClick={(e) => e.stopPropagation()}>
                  <div className="menu-item move-item">
                    切换
                    <div className="submenu">
                      <button className="submenu-item" onClick={() => switchSource('browser')}>
                        {source === 'browser' ? '✓ ' : ''}浏览器书签
                      </button>
                      <button className="submenu-item" onClick={() => switchSource('private')}>
                        {source === 'private' ? '✓ ' : ''}私人书签
                      </button>
                    </div>
                  </div>
                  <div className="menu-item move-item">
                    密码安全
                    <div className="submenu">
                      {!hasPrivatePassword ? (
                        <button
                          className="submenu-item"
                          onClick={() => {
                            setShowSettings(false);
                            setPasswordModal('set');
                          }}
                        >
                          设置私人密码
                        </button>
                      ) : (
                        <>
                          <button
                            className="submenu-item"
                            onClick={() => {
                              setShowSettings(false);
                              setPasswordModal('modify');
                            }}
                          >
                            修改私人密码
                          </button>
                          <button
                            className="submenu-item root"
                            onClick={() => {
                              setShowSettings(false);
                              setPasswordModal('remove');
                            }}
                          >
                            取消私人密码
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <button className="menu-item" onClick={() => void handleExport()}>
                    导出
                  </button>
                  <button className="menu-item" onClick={handleImportClick}>
                    导入
                  </button>
                  <button className="menu-item" onClick={handleOpenShortcuts}>
                    快捷键
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setShowSettings(false);
                      setShowAbout(true);
                    }}
                  >
                    关于
                  </button>
                </div>
              )}
            </div>
            <button
              className="titlebar-btn"
              onClick={toggleTheme}
              title={theme === 'dark' ? '切换到白天模式' : '切换到黑夜模式'}
            >
              {theme === 'dark' ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <button className="close-btn" onClick={hide} title="关闭 (Esc)">
              ✕
            </button>
          </div>
        </div>

        {/* 私人书签锁定状态下不渲染书签内容，避免泄露 */}
        {!privateLocked && (
          <>
        {/* 顶部居中搜索栏 */}
        <div className="search-row">
          <input
            ref={searchRef}
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索书签..."
            spellCheck={false}
          />
        </div>

        {/* Tab 栏：书签文件夹分类（含「全部」，可互相拖拽调序） */}
        <div className="tab-bar">
          {orderedTabIds.map((id) => {
            if (id === ALL_TAB_ID) {
              return (
                <button
                  key={id}
                  className={activeTabId === ALL_TAB_ID ? 'tab active' : 'tab'}
                  onClick={() => setActiveTabId(ALL_TAB_ID)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTabMenu({ folderId: ALL_TAB_ID, x: e.clientX, y: e.clientY });
                  }}
                  draggable
                  onDragStart={(e) => {
                    dragTabIdRef.current = ALL_TAB_ID;
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', ALL_TAB_ID);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                  }}
                  onDrop={(e) => handleTabDrop(ALL_TAB_ID, e)}
                  onDragEnd={() => {
                    dragTabIdRef.current = null;
                    setDragOverTabId(null);
                  }}
                >
                  全部
                </button>
              );
            }
            const f = folders.find((x) => x.id === id);
            if (!f) return null;
            return renamingTabId === f.id ? (
              <input
                key={f.id}
                className="tab-input"
                value={renameValue}
                autoFocus
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    inputCommittedRef.current = true;
                    setRenamingTabId(null);
                    setRenameValue('');
                  }
                }}
                onBlur={() => void commitRename()}
              />
            ) : (
              <button
                key={f.id}
                className={`tab ${activeTabId === f.id ? 'active' : ''}${dragOverTabId === f.id ? ' drag-over' : ''}`}
                onClick={() => setActiveTabId(f.id)}
                onDoubleClick={() => {
                  setCreating(false);
                  setRenamingTabId(f.id);
                  setRenameValue(f.title);
                  inputCommittedRef.current = false;
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setTabMenu({ folderId: f.id, x: e.clientX, y: e.clientY });
                }}
                draggable
                onDragStart={(e) => {
                  dragTabIdRef.current = f.id;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', f.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  // 只有拖拽书签时高亮该文件夹，提示可放入此分类
                  if (dragBookmarkIdRef.current) setDragOverTabId(f.id);
                }}
                onDragLeave={() => {
                  if (dragOverTabId === f.id) setDragOverTabId(null);
                }}
                onDrop={(e) => handleTabDrop(f.id, e)}
                onDragEnd={() => {
                  dragTabIdRef.current = null;
                  setDragOverTabId(null);
                }}
                title={f.title}
              >
                {f.title}
              </button>
            );
          })}
          {creating ? (
            <input
              className="tab-input"
              value={createValue}
              autoFocus
              placeholder="新文件夹名称"
              onChange={(e) => setCreateValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitCreate();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  inputCommittedRef.current = true;
                  setCreating(false);
                  setCreateValue('');
                }
              }}
              onBlur={() => void commitCreate()}
            />
          ) : (
            <button
              className="tab-add"
              title="新建文件夹"
              onClick={() => {
                setRenamingTabId(null);
                setCreating(true);
                setCreateValue('');
                inputCommittedRef.current = false;
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              onDrop={handleTabDropEnd}
            >
              +
            </button>
          )}
        </div>

        {/* 主体：书签网格 */}
        <div className="grid" ref={gridRef}>
          {displayBookmarks.length === 0 ? (
            <div className="empty">暂无书签</div>
          ) : (
            displayBookmarks.map((b, i) => (
              <div
                key={b.id}
                data-index={i}
                className={i === selectedIndex ? 'card selected' : 'card'}
                onClick={() => openBookmark(b)}
                onMouseEnter={() => setSelectedIndex(i)}
                draggable={!query.trim()}
                onDragStart={(e) => {
                  dragBookmarkIdRef.current = b.id;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', b.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(e) => handleBookmarkDrop(b.id, e)}
                onDragEnd={() => {
                  dragBookmarkIdRef.current = null;
                  setDragOverTabId(null);
                }}
              >
                <div className="card-icon">
                  <BookmarkIcon
                    src={iconOverrides[b.id] ?? scanIcons[b.id] ?? getFaviconUrl(b.url)}
                    title={b.title}
                  />
                </div>
                <div className="card-title" title={b.title}>
                  {b.title}
                </div>
                {linkStatus[b.id] && (
                  <div className={`link-tag ${linkStatus[b.id]}`}>
                    {linkStatus[b.id] === 'ok' ? '可用' : '失效'}
                  </div>
                )}
                <button
                  className="card-edit"
                  title="更多"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuBookmark((cur) => (cur?.id === b.id ? null : b));
                  }}
                >
                  ⋯
                </button>

                {menuBookmark?.id === b.id && (
                  <div className="card-menu" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="menu-item"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuBookmark(null);
                        setEditing(b);
                      }}
                    >
                      编辑
                    </button>
                    <div className="menu-item move-item">
                      复制到
                      <div className="submenu">
                        <button
                          className="submenu-item"
                          disabled={source === 'browser'}
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyToBrowser(b);
                          }}
                        >
                          浏览器书签
                        </button>
                        <button
                          className="submenu-item"
                          disabled={source === 'private'}
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyToPrivate(b);
                          }}
                        >
                          私人书签
                        </button>
                      </div>
                    </div>
                    <div className="menu-item move-item">
                      移动到
                      <div className="submenu">
                        <button
                          className="submenu-item"
                          disabled={source === 'browser'}
                          onClick={(e) => {
                            e.stopPropagation();
                            void moveToBrowser(b);
                          }}
                        >
                          浏览器书签
                        </button>
                        <button
                          className="submenu-item"
                          disabled={source === 'private'}
                          onClick={(e) => {
                            e.stopPropagation();
                            void moveToPrivate(b);
                          }}
                        >
                          私人书签
                        </button>
                      </div>
                    </div>
                    <div className="menu-item move-item">
                      移动书签
                      <div className="submenu">
                        {folders
                          .filter((f) => f.id !== b.folderId && f.id !== rootFolderId)
                          .map((f) => (
                            <button
                              key={f.id}
                              className="submenu-item"
                              onClick={(e) => {
                                e.stopPropagation();
                                void moveBookmark(b.id, f.id);
                              }}
                            >
                              {f.title}
                            </button>
                          ))}
                        <button
                          className="submenu-item root"
                          onClick={(e) => {
                            e.stopPropagation();
                            void moveBookmark(b.id, rootFolderId);
                          }}
                        >
                          根目录
                        </button>
                      </div>
                    </div>
                    <button
                      className="menu-item danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuBookmark(null);
                        void deleteBookmark(b);
                      }}
                    >
                      删除
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
          </>
        )}

        {/* 右下角缩放把手 */}
        <div className="resize-handle" onPointerDown={onResizePointerDown} />

        {/* 失效扫描进度 / 结果提示 */}
        {(scanning || scanDone) && (
          <div className={`scan-status${scanning ? ' running' : ''}`}>
            {scanning && scanProgress ? (
              <>
                <span className="scan-spinner" />
                失效扫描中… {scanProgress.done}/{scanProgress.total}
              </>
            ) : scanDone ? (
              <>
                扫描完成：可用 {scanDone.ok} · 失效 {scanDone.fail}
                <button
                  className="scan-dismiss"
                  title="关闭提示"
                  onClick={() => setScanDone(null)}
                >
                  ×
                </button>
              </>
            ) : null}
          </div>
        )}

        {/* 私人书签解锁弹窗（在面板内弹出） */}
        {visible && privateLocked && (
          <PasswordModal
            mode="unlock"
            onSubmit={handleUnlock}
            onCancel={handleUnlockCancel}
            handleEscape={false}
          />
        )}

        {/* 设置 / 修改 / 取消私人密码弹窗（在面板内弹出） */}
        {passwordModal && (
          <PasswordModal
            mode={passwordModal}
            onSubmit={handlePasswordSubmit}
            onCancel={() => setPasswordModal(null)}
          />
        )}
      </div>

      {/* Tab 右键菜单（分享 / 导入 / 删除） */}
      {tabMenu && (
        <div
          className="tab-context-menu"
          style={{ left: tabMenu.x, top: tabMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="menu-item"
            onClick={(e) => {
              e.stopPropagation();
              handleShare(tabMenu.folderId);
            }}
          >
            分享
          </button>
          <button
            className="menu-item"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenImport(tabMenu.folderId);
            }}
          >
            导入
          </button>
          <button
            className="menu-item"
            disabled={scanning}
            onClick={(e) => {
              e.stopPropagation();
              void scanFolder(tabMenu.folderId);
            }}
          >
            {scanning ? '扫描中…' : '失效扫描'}
          </button>
          {tabMenu.folderId !== ALL_TAB_ID && (
            <button
              className="menu-item danger"
              onClick={(e) => {
                e.stopPropagation();
                void deleteFolder(tabMenu.folderId);
              }}
            >
              删除
            </button>
          )}
        </div>
      )}

      {/* JSON 导入弹窗 */}
      {importTarget !== null && (
        <ImportModal
          onCancel={() => setImportTarget(null)}
          onSubmit={async (json) => {
            const err = await handleImportSubmit(json);
            if (err) return err;
            setImportTarget(null);
            alert('导入成功');
            return null;
          }}
        />
      )}

      {/* 编辑弹窗 */}
      {editing && (
        <EditModal
          bookmark={editing}
          defaultIconSrc={getFaviconUrl(editing.url)}
          initialOverride={iconOverrides[editing.id] ?? null}
          onCancel={() => setEditing(null)}
          onSave={(title, url, iconDataUrl) => void saveEdit(editing.id, title, url, iconDataUrl)}
        />
      )}

      {/* 导入文件选择框（隐藏） */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".html,.htm,text/html"
        style={{ display: 'none' }}
        onChange={(e) => void handleImportFile(e)}
      />

      {/* 关于弹窗 */}
      {showAbout && (
        <div className="about-overlay" onClick={() => setShowAbout(false)}>
          <div className="about-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="about-title">关于 yamiBook</div>
            <p className="about-desc">
              yamiBook 是一款基于 Chrome 的书签启动器扩展，提供网格化的书签浏览、模糊搜索、文件夹分类与快捷唤起，帮助你快速找到并打开常用书签。
            </p>
            <p className="about-meta">版本：{APP_VERSION}</p>
            <p className="about-meta">作者：chenxin</p>
            <p className="about-meta">
              联系邮箱：<a href="mailto:chen13xin@126.com">chen13xin@126.com</a>
            </p>
            <button className="about-close" onClick={() => setShowAbout(false)}>
              关闭
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
