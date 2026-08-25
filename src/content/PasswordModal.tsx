import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';

export type PasswordMode = 'set' | 'modify' | 'remove' | 'unlock';

export interface PasswordValues {
  currentPassword?: string;
  password?: string;
}

interface PasswordModalProps {
  mode: PasswordMode;
  /** 提交回调，返回错误信息（无错误返回 null） */
  onSubmit: (values: PasswordValues) => Promise<string | null>;
  onCancel: () => void;
  /** 是否拦截 ESC 取消当前弹窗（解锁弹窗交给面板层处理 ESC，避免误关闭） */
  handleEscape?: boolean;
}

const TITLES: Record<PasswordMode, string> = {
  set: '设置私人密码',
  modify: '修改私人密码',
  remove: '取消私人密码',
  unlock: '输入私人密码',
};

export default function PasswordModal({ mode, onSubmit, onCancel, handleEscape = true }: PasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const needsCurrent = mode === 'modify' || mode === 'remove';
  const needsNew = mode === 'set' || mode === 'modify';
  const needsConfirm = mode === 'set' || mode === 'modify';

  useEffect(() => {
    if (!handleEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleEscape, onCancel]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (needsNew && !password) {
      setError('请输入新密码');
      return;
    }
    if (needsConfirm && password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    if (needsCurrent && !currentPassword) {
      setError('请输入当前密码');
      return;
    }

    let values: PasswordValues;
    if (mode === 'set') {
      values = { password };
    } else if (mode === 'modify') {
      values = { currentPassword, password };
    } else if (mode === 'remove') {
      values = { currentPassword };
    } else {
      values = { password };
    }

    setSubmitting(true);
    setError('');
    try {
      const err = await onSubmit(values);
      if (err) setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="password-overlay"
      onClick={(e) => {
        // 阻止事件冒泡到面板遮罩，避免点击密码弹窗时关闭整个面板
        e.stopPropagation();
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form className="password-dialog" onSubmit={handleSubmit}>
        <div className="password-title">{TITLES[mode]}</div>

        {needsCurrent && (
          <input
            className="password-input"
            type="password"
            placeholder="当前密码"
            value={currentPassword}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setCurrentPassword(e.target.value)}
            autoFocus
          />
        )}
        {needsNew && (
          <input
            className="password-input"
            type="password"
            placeholder="新密码"
            value={password}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            autoFocus={!needsCurrent}
          />
        )}
        {needsConfirm && (
          <input
            className="password-input"
            type="password"
            placeholder="确认新密码"
            value={confirm}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setConfirm(e.target.value)}
          />
        )}
        {!needsCurrent && !needsNew && !needsConfirm && (
          <input
            className="password-input"
            type="password"
            placeholder="密码"
            value={password}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            autoFocus
          />
        )}

        {error && <div className="password-error">{error}</div>}

        <div className="password-actions">
          <button type="button" className="password-btn cancel" onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="password-btn confirm" disabled={submitting}>
            {submitting ? '处理中…' : '确定'}
          </button>
        </div>
      </form>
    </div>
  );
}
