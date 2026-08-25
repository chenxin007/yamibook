/**
 * 生成网站 favicon 的 URL（使用 Chrome 内置的 _favicon 资源）。
 * 该逻辑沿用了原项目的实现：需要 manifest 中的 "favicon" 权限与
 * web_accessible_resources 中的 "_favicon/*" 资源声明。
 */
export function getFaviconUrl(url: string, size = 32): string {
  const faviconUrl = new URL(chrome.runtime.getURL('/_favicon/'));
  faviconUrl.searchParams.set('pageUrl', url);
  faviconUrl.searchParams.set('size', String(size));
  return faviconUrl.toString();
}
