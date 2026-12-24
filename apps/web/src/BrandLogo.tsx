import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { APIError } from './api';
import type { Translate } from './useProtectedRequest';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

type BrandingResponse = {
  hasLogo: boolean;
  logoUrl: string;
  version: string;
};

type Props = {
  editable: boolean;
  csrfToken?: string;
  expired: (error: unknown) => boolean;
  t: Translate;
};

function DefaultDroplet() {
  return (
    <svg viewBox="0 0 36 36" width="32" height="32" fill="none" aria-hidden="true">
      <path d="M18 3.5C18 3.5 7.5 15.2 7.5 22.3C7.5 28.2 12.2 32.5 18 32.5C23.8 32.5 28.5 28.2 28.5 22.3C28.5 15.2 18 3.5 18 3.5Z" fill="#0096C7" stroke="#0077A8" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M13 18.5C12 20.4 11.7 22.7 12.6 24.8" stroke="#90E0EF" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="14.7" cy="22.4" r="1.35" fill="#2B2D42" />
      <circle cx="21.3" cy="22.4" r="1.35" fill="#2B2D42" />
      <path d="M15.4 25.6C16.2 26.8 19.8 26.8 20.6 25.6" stroke="#2B2D42" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function EditBadgeIcon() {
  return (
    <span className="brand-edit-badge" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11.3 2.7a1.5 1.5 0 0 1 2.1 2.1L5.8 12.4l-3 .8.8-3 7.7-7.5Z" />
      </svg>
    </span>
  );
}

export default function BrandLogo({ editable, csrfToken, expired, t }: Props) {
  const [logoUrl, setLogoUrl] = useState('/api/v1/branding/logo');
  const [hasLogo, setHasLogo] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '';
    setPreviewUrl(url);
    return () => {
      if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) closeDialog();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy]);

  async function openDialog() {
    setOpen(true);
    setError('');
    setNotice('');
    setFile(null);
    try {
      const response = await fetch('/api/v1/branding', { credentials: 'same-origin' });
      if (response.ok) {
        const data = (await response.json()) as BrandingResponse;
        setHasLogo(Boolean(data.hasLogo));
        if (data.logoUrl) {
          setLogoUrl(data.logoUrl);
          setFallback(false);
        }
      }
    } catch {
      // Keep current display if metadata refresh fails.
    }
  }

  function closeDialog() {
    setOpen(false);
    setFile(null);
    setError('');
    setNotice('');
    triggerRef.current?.focus();
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    setError('');
    setNotice('');
    const picked = event.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      return;
    }
    if (!ALLOWED_TYPES.has(picked.type)) {
      setFile(null);
      setError(t('Please choose a PNG, JPEG or WebP image.', '請選擇 PNG、JPEG 或 WebP 圖片。'));
      return;
    }
    if (picked.size > MAX_LOGO_BYTES) {
      setFile(null);
      setError(t('Logo image must be 2 MB or smaller.', '標誌圖片不可超過 2 MB。'));
      return;
    }
    setFile(picked);
  }

  async function uploadLogo() {
    if (!file || !csrfToken) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/v1/branding/logo', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': file.type,
          'X-CSRF-Token': csrfToken,
        },
        body: file,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const err = new APIError(response.status, body?.error?.message || t('Could not upload logo.', '未能上載標誌。'), body?.error?.code);
        if (!expired(err)) setError(err.message);
        return;
      }
      const data = (await response.json()) as BrandingResponse;
      setHasLogo(Boolean(data.hasLogo));
      setLogoUrl(data.logoUrl || `/api/v1/branding/logo?v=${Date.now()}`);
      setFallback(false);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice(t('School logo updated.', '已更新學校標誌。'));
    } catch {
      setError(t('Could not upload logo. Please try again.', '未能上載標誌，請再試。'));
    } finally {
      setBusy(false);
    }
  }

  async function resetLogo() {
    if (!csrfToken) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/v1/branding/logo', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const err = new APIError(response.status, body?.error?.message || t('Could not reset logo.', '未能重設標誌。'), body?.error?.code);
        if (!expired(err)) setError(err.message);
        return;
      }
      const data = (await response.json()) as BrandingResponse;
      setHasLogo(false);
      setLogoUrl(data.logoUrl || `/api/v1/branding/logo?v=default-${Date.now()}`);
      setFallback(false);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice(t('Restored the default icon.', '已恢復預設圖示。'));
    } catch {
      setError(t('Could not reset logo. Please try again.', '未能重設標誌，請再試。'));
    } finally {
      setBusy(false);
    }
  }

  const iconContent = fallback ? <DefaultDroplet /> : <img className="brand-logo-img" src={logoUrl} alt="" onError={() => setFallback(true)} />;

  if (!editable) {
    return (
      <a className="brand" href="/" aria-label="SwimCoach Pro">
        <span className="brand-mark" aria-hidden="true">{iconContent}</span>
        <span className="brand-title">SwimCoach <strong>Pro</strong></span>
      </a>
    );
  }

  return (
    <>
      <div className="brand-wrap">
        <button
          ref={triggerRef}
          type="button"
          className="brand-mark brand-mark-editable"
          aria-label={t('Edit school logo', '編輯學校標誌')}
          title={t('Upload or change school logo', '上載或更換學校標誌')}
          onClick={() => void openDialog()}
        >
          {iconContent}
          <EditBadgeIcon />
        </button>
        <a className="brand" href="/" aria-label="SwimCoach Pro">
          <span className="brand-title">SwimCoach <strong>Pro</strong></span>
        </a>
      </div>
      {open && (
        <div className="logo-backdrop" onClick={() => { if (!busy) closeDialog(); }}>
          <div className="logo-dialog panel" role="dialog" aria-modal="true" aria-label={t('School logo', '學校標誌')} onClick={event => event.stopPropagation()}>
            <div className="logo-dialog-head">
              <h2>{t('School logo', '學校標誌')}</h2>
              <button type="button" className="text-button" disabled={busy} onClick={closeDialog}>{t('Close', '關閉')}</button>
            </div>
            <p className="muted">{t('Upload your club or swimming school logo to display in the top-left header for all coaches, parents, and students.', '上載泳會或游泳學校標誌，系統會於所有教練、家長及學員頁面的左上角顯示。')}</p>
            <div className="logo-preview-row">
              <div className="logo-preview-box">
                {previewUrl ? <img src={previewUrl} alt={t('Selected logo preview', '已選標誌預覽')} /> : iconContent}
              </div>
              <div className="logo-picker">
                <label htmlFor="school-logo-file">{t('Choose logo image', '選擇標誌圖片')}</label>
                <input
                  ref={fileInputRef}
                  id="school-logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={onFileChange}
                />
                <p className="muted logo-hint">{t('PNG, JPEG or WebP · square image recommended · max 2 MB', '支援 PNG、JPEG 或 WebP · 建議正方形圖片 · 最大 2 MB')}</p>
              </div>
            </div>
            {error && <p role="alert" className="error">{error}</p>}
            {notice && <p role="status" className="success">{notice}</p>}
            <div className="form-actions logo-actions">
              <button type="button" disabled={busy || !file} onClick={() => void uploadLogo()}>
                {busy ? t('Uploading…', '上載中…') : t('Save logo', '儲存標誌')}
              </button>
              {hasLogo && (
                <button type="button" className="outline" disabled={busy} onClick={() => void resetLogo()}>
                  {t('Reset to default icon', '恢復預設圖示')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
