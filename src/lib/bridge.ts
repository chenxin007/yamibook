// 在 content script 内部桥接 chrome 消息与 React 组件。
// 顶层 chrome.runtime.onMessage 监听由 index.tsx 初始化一次，
// React 组件通过 registerXxxHandler 订阅对应事件。

import type { BookmarkSource } from '../types';

type ToggleHandler = () => void;
type TabNavHandler = () => void;
type SourceSwitchHandler = (source: BookmarkSource) => void;

const toggleHandlers = new Set<ToggleHandler>();
const prevTabHandlers = new Set<TabNavHandler>();
const nextTabHandlers = new Set<TabNavHandler>();
const sourceSwitchHandlers = new Set<SourceSwitchHandler>();

// 若 toggle 在 React 组件尚未完成挂载（尚未注册 handler）时到达，则缓存，
// 待首个 handler 注册后再触发，避免「首次唤起」被丢失。
let pendingToggle = false;

/** 注册切换显示回调，返回取消注册函数 */
export function registerToggleHandler(handler: ToggleHandler): () => void {
  toggleHandlers.add(handler);
  if (pendingToggle) {
    pendingToggle = false;
    handler();
  }
  return () => {
    toggleHandlers.delete(handler);
  };
}

/** 注册「上一个 Tab」回调 */
export function registerPrevTabHandler(handler: TabNavHandler): () => void {
  prevTabHandlers.add(handler);
  return () => {
    prevTabHandlers.delete(handler);
  };
}

/** 注册「下一个 Tab」回调 */
export function registerNextTabHandler(handler: TabNavHandler): () => void {
  nextTabHandlers.add(handler);
  return () => {
    nextTabHandlers.delete(handler);
  };
}

/** 注册「切换书签来源」回调 */
export function registerSourceSwitchHandler(handler: SourceSwitchHandler): () => void {
  sourceSwitchHandlers.add(handler);
  return () => {
    sourceSwitchHandlers.delete(handler);
  };
}

/** 触发所有已注册的切换回调 */
export function emitToggle(): void {
  if (toggleHandlers.size === 0) {
    pendingToggle = true;
    return;
  }
  toggleHandlers.forEach((h) => h());
}

function emitPrevTab(): void {
  prevTabHandlers.forEach((h) => h());
}

function emitNextTab(): void {
  nextTabHandlers.forEach((h) => h());
}

function emitSourceSwitch(source: BookmarkSource): void {
  sourceSwitchHandlers.forEach((h) => h(source));
}

/** 初始化顶层消息监听（应在 content script 入口调用一次） */
export function initMessageBridge(): void {
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request && request.action === 'ping') {
      // 后台用它判断 content script 是否已注入
      sendResponse({ pong: true });
      return false;
    }
    if (request && request.action === 'toggle') {
      emitToggle();
      sendResponse({ ok: true });
      return false;
    }
    if (request && request.action === 'prev-tab') {
      emitPrevTab();
      sendResponse({ ok: true });
      return false;
    }
    if (request && request.action === 'next-tab') {
      emitNextTab();
      sendResponse({ ok: true });
      return false;
    }
    if (request && request.action === 'toggle-source') {
      emitSourceSwitch((request as { source?: BookmarkSource }).source ?? 'browser');
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
}
