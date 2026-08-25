// 书签数据来源：浏览器书签 / 私人书签
export type BookmarkSource = 'browser' | 'private';

// 私人书签的本地存储结构
export interface PrivateFolder {
  id: string;
  title: string;
  createdAt: number;
}

export interface PrivateBookmark {
  id: string;
  folderId: string; // 空字符串表示根目录（不属于任何文件夹）
  title: string;
  url: string;
  createdAt: number;
}

// 与 chrome.bookmarks.BookmarkTreeNode 对齐的书签节点类型
export interface BookmarkNode {
  id: string;
  parentId?: string;
  index?: number;
  url?: string;
  title: string;
  dateAdded?: number;
  dateGroupModified?: number;
  children?: BookmarkNode[];
}

// 用于展示/搜索的扁平书签条目
export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  folderId: string;
  folderTitle: string;
}

// 顶部 Tab 对应的文件夹（仅含直接子书签）
export interface FolderItem {
  id: string;
  title: string;
  bookmarks: BookmarkItem[];
}

// 书签图标自定义覆盖：bookmarkId -> dataURL
export type IconOverrides = Record<string, string>;

// 后台返回给内容脚本的书签数据
export interface BookmarkData {
  folders: FolderItem[];
  allBookmarks: BookmarkItem[];
  iconOverrides: IconOverrides;
}
