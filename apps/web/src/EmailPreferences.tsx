import { useEffect, useState } from 'react';
import type { components } from './generated/api';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Preferences = components['schemas']['NotificationPreferences'];

export default function EmailPreferences({ csrfToken, expired, t }: ProtectedProps) {
  const api = useProtectedRequest(expired);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadPreferences() {
    setError('');
    try {
      setPreferences(await api<Preferences>('/notification-preferences'));
    } catch (e) {
      if (!isAborted(e)) setError(t('Could not load email preference. Please retry.', '未能載入電郵設定，請重試。'));
    }
  }

  useEffect(() => { void loadPreferences(); }, [api]);

  async function savePreference(enabled: boolean, field: 'emailEnabled' | 'serviceEmailEnabled' = 'emailEnabled') {
    setSaving(true); setError('');
    try {
      setPreferences(await api<Preferences>('/notification-preferences', {
        method: 'PUT',
        headers: { 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ [field]: enabled }),
      }));
    } catch (e) {
      if (!isAborted(e)) setError(t('Could not save email preference. Please retry.', '未能儲存電郵設定，請重試。'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('PREFERENCES', '偏好設定')}</p>
          <h1>{t('Email shared teaching updates', '電郵通知設定')}</h1>
        </div>
      </div>
      <section className="panel">
        <h2>{t('Email shared teaching updates', '以電郵接收已分享的教學更新')}</h2>
        {preferences ? (
          <>
            <label className="checkbox-label">
              <input type="checkbox" checked={preferences.emailEnabled} disabled={saving} onChange={e => void savePreference(e.target.checked)} />
              <span>{t('Email shared teaching updates', '以電郵接收已分享的教學更新')}</span>
            </label>
            <p>{t('Your login email:', '你的登入電郵：')} {preferences.emailAddress}</p>
            <p className="muted">{t('Off by default. Changes apply to future teaching updates only. Invitation and password recovery emails are unaffected.', '預設關閉。更改只適用於日後的教學更新，不影響邀請及密碼重設電郵。')}</p>
            <label className="checkbox-label">
              <input type="checkbox" checked={preferences.serviceEmailEnabled} disabled={saving} onChange={e => void savePreference(e.target.checked, 'serviceEmailEnabled')} />
              <span>{t('Email booking changes and lesson reminders', '以電郵接收預約變更及課堂提醒')}</span>
            </label>
            <p className="muted">{t('On by default. Emails contain only a sign-in link.', '預設開啟。電郵只包含登入連結。')}</p>
            {!preferences.emailDeliveryAvailable && (
              <p className="muted">{t('Demo email delivery is currently unavailable for this login address. Enabling this preference alone will not send email until delivery is available.', '此登入電郵目前無法接收示範電郵。即使開啟此設定，也須待電郵服務可用後才會寄送。')}</p>
            )}
          </>
        ) : !error ? (
          <p role="status">{t('Loading email preference…', '載入電郵設定中…')}</p>
        ) : null}
        {error && (
          <>
            <p role="alert" className="error">{error}</p>
            <button disabled={saving} onClick={() => void loadPreferences()}>{t('Reload email preference', '重新載入電郵設定')}</button>
          </>
        )}
      </section>
    </section>
  );
}
