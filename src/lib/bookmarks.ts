import type { BookmarkNode, BookmarkItem, FolderItem } from '../types';

/**
 * 解析书签树，得到：
 * - folders：所有文件夹（作为顶部 Tab，含空文件夹）
 * - allBookmarks：扁平化的全部书签（用于全局搜索）
 *
 * 说明：Chrome 的书签树根节点为 root，其下通常有
 * 「书签栏 / 其他书签 / 移动设备书签」等顶级文件夹。
 */
export function parseBookmarkTree(rootNodes: BookmarkNode[]): {
  folders: FolderItem[];
  allBookmarks: BookmarkItem[];
} {
  const folders: FolderItem[] = [];
  const allBookmarks: BookmarkItem[] = [];

  function walk(nodes: BookmarkNode[], parentFolder: FolderItem | null) {
    for (const node of nodes) {
      if (node.url) {
        // 叶子节点：一个书签
        const item: BookmarkItem = {
          id: node.id,
          title: node.title || node.url,
          url: node.url,
          folderId: parentFolder?.id ?? '',
          folderTitle: parentFolder?.title ?? '',
        };
        allBookmarks.push(item);
        if (parentFolder) {
          parentFolder.bookmarks.push(item);
        }
      } else {
        // 文件夹节点（含空文件夹）：创建 FolderItem，若有子节点则递归
        const folder: FolderItem = {
          id: node.id,
          title: node.title || '未命名文件夹',
          bookmarks: [],
        };
        if (node.children && node.children.length > 0) {
          walk(node.children, folder);
        }

        // 所有文件夹都作为 Tab（含空文件夹，便于新建后立即显示、以及作为移动书签的目标）
        folders.push(folder);
      }
    }
  }

  // 跳过根节点自身，直接遍历其子节点
  const root = rootNodes[0];
  if (root && root.children) {
    walk(root.children, null);
  }

  return { folders, allBookmarks };
}
