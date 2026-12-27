import { useState, type FormEvent } from 'react';
import { APIError } from './api';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

export default function ChangePassword({ csrfToken, expired, t, name }: ProtectedProps & { name: string }) {
  const api = useProtectedRequest(expired);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    const bytes = new TextEncoder().encode(newPassword).length;
    if (!currentPassword) {
      setError(t('Enter your current password.', '請輸入目前密碼。'));
      return;
    }
    if (bytes < 12 || bytes > 72 || !newPassword.trim()) {
      setError(t('New password must be 12–72 characters and cannot be blank.', '新密碼須為 12 至 72 個字元，且不可為空白。'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('New password and confirmation do not match.', '新密碼與確認密碼不相符。'));
      return;
    }
    if (currentPassword === newPassword) {
      setError(t('Choose a new password that differs from your current password.', '新密碼不可與目前密碼相同。'));
      return;
    }
    setBusy(true);
    try {
      await api<void>('/auth/change-password', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(t('Password updated. Other active sessions have been signed out.', '密碼已更新，其他裝置的登入工作階段已登出。'));
    } catch (e) {
      if (isAborted(e)) return;
      if (e instanceof APIError && e.code === 'invalid_current_password') {
        setError(t('Current password is incorrect.', '目前密碼不正確。'));
      } else if (e instanceof APIError && e.status === 429) {
        setError(t('Too many attempts. Please wait a minute and try again.', '嘗試次數過多，請稍等片刻再試。'));
      } else if (e instanceof APIError && e.status === 422) {
        setError(e.message || t('Please check your password details and try again.', '請檢查密碼輸入後再試。'));
      } else {
        setError(t('Could not update your password. Please try again.', '未能更新密碼，請重試。'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="change-password-page">
      <div className="page-heading page-heading-compact">
        <div>
          <p className="eyebrow">{t('ACCOUNT SECURITY', '帳戶安全')}</p>
          <h1>{t('Change password', '更改密碼')}</h1>
          <p className="muted">{t(`Signed in as ${name}. Updating your password signs out other devices.`, `目前登入帳戶：${name}。更改密碼後，其他裝置將自動登出。`)}</p>
        </div>
      </div>

      <section className="panel password-card">
        <form onSubmit={submit}>
          <label htmlFor="current-password">{t('Current password', '目前密碼')}</label>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            required
            disabled={busy}
            value={currentPassword}
            onChange={e => setCurrentPassword(e.target.value)}
          />

          <label htmlFor="new-password">{t('New password', '新密碼')}</label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={72}
            disabled={busy}
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
          />
          <p className="muted field-hint">{t('Use 12–72 characters. Mix letters, numbers, and symbols.', '請使用 12 至 72 個字元，建議混合英文字母、數字及符號。')}</p>

          <label htmlFor="confirm-new-password">{t('Confirm new password', '確認新密碼')}</label>
          <input
            id="confirm-new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={72}
            disabled={busy}
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
          />

          {error && <p role="alert" className="error">{error}</p>}
          {notice && <p role="status" className="success">{notice}</p>}

          <div className="form-actions">
            <button disabled={busy}>{busy ? t('Updating…', '更新中…') : t('Update password', '更新密碼')}</button>
          </div>
        </form>
      </section>
    </section>
  );
}
