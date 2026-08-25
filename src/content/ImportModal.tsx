import { useEffect, useState } from 'react';

interface ImportModalProps {
  /** 提交导入，返回错误信息（成功返回 null） */
  onSubmit: (json: string) => Promise<string | null>;
  onCancel: () => void;
}

/** 粘贴 JSON 导入书签的弹窗（JSON 格式：[{ "url": "...", "title": "备注名称" }]） */
export default function ImportModal({ onSubmit, onCancel }: ImportModalProps) {
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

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

  const handleSubmit = async () => {
    if (submitting) return;
    if (!json.trim()) {
      setError('请输入要导入的 JSON 内容');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const err = await onSubmit(json);
      if (err) setError(err);
    } catch (err) {
      setError('导入失败：' + String(err));
    } finally {
      setSubmitting(false);
    }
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
          <span>导入书签</span>
          <button className="close-btn" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>{'JSON 内容（格式：[{"url":"...","title":"备注名称"}]）'}</label>
            <textarea
              className="json-input"
              value={json}
              onChange={(e) => setJson(e.target.value)}
              placeholder={'[{"url":"https://example.com","title":"示例"}]'}
              spellCheck={false}
              autoFocus
            />
          </div>
          {error && <div className="password-error">{error}</div>}
        </div>

        <div className="modal-footer">
          <button className="btn ghost" onClick={onCancel}>
            取消
          </button>
          <button className="btn primary" onClick={() => void handleSubmit()} disabled={submitting}>
            {submitting ? '导入中…' : '导入'}
          </button>
        </div>
      </div>
    </div>
  );
}
