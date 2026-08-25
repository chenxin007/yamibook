import { useEffect, useRef, useState } from 'react';
import type { BookmarkItem } from '../types';
import { fileToIconDataUrl } from '../lib/icon';

interface EditModalProps {
  bookmark: BookmarkItem;
  defaultIconSrc: string; // 网站 favicon URL（无自定义图标时使用）
  initialOverride: string | null; // 当前已保存的自定义图标 dataURL（无则为 null）
  onCancel: () => void;
  onSave: (title: string, url: string, iconDataUrl: string | null | undefined) => void;
}

export default function EditModal({
  bookmark,
  defaultIconSrc,
  initialOverride,
  onCancel,
  onSave,
}: EditModalProps) {
  const [title, setTitle] = useState(bookmark.title);
  const [url, setUrl] = useState(bookmark.url);
  // 当前编辑后的图标覆盖：null 表示「恢复默认 favicon」；字符串表示自定义 dataURL
  const [override, setOverride] = useState<string | null>(initialOverride);
  const [iconDirty, setIconDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 预览图：优先自定义，其次 favicon
  const previewSrc = override ?? defaultIconSrc;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBusy(true);
      const dataUrl = await fileToIconDataUrl(file, 64);
      setOverride(dataUrl);
      setIconDirty(true);
    } catch (err) {
      alert('读取图片失败：' + String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetIcon = () => {
    setOverride(null);
    setIconDirty(true);
  };

  const handleSave = () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      alert('名称不能为空');
      return;
    }

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      alert('链接不能为空');
      return;
    }
    // 未填写协议时自动补充 https://
    const normalizedUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedUrl)
      ? trimmedUrl
      : `https://${trimmedUrl}`;

    // 仅当图标被改动时才传 iconDataUrl（undefined = 不修改；null = 恢复默认）
    onSave(trimmedTitle, normalizedUrl, iconDirty ? override : undefined);
  };

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>编辑书签</span>
          <button className="close-btn" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>图标</label>
            <div className="icon-preview-row">
              <div className="icon-preview">
                <img src={previewSrc} alt="" draggable={false} />
              </div>
              <div className="icon-actions">
                <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
                  {busy ? '处理中...' : '上传本地图片'}
                </button>
                <button className="btn ghost" onClick={handleResetIcon}>
                  恢复网站 favicon
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFile(e.target.files?.[0])}
                />
              </div>
            </div>
          </div>

          <div className="field">
            <label>名称</label>
            <input
              className="name-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="书签名称"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
            />
          </div>
          <div className="field">
            <label>链接</label>
            <input
              className="name-input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn ghost" onClick={onCancel}>
            取消
          </button>
          <button className="btn primary" onClick={handleSave}>
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
