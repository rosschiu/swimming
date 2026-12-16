import { useEffect, useState, type FormEvent } from 'react';
import type { components } from './generated/api';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Notice = components['schemas']['Announcement'];

export default function Announcements({admin, csrfToken, expired, t}: ProtectedProps & {admin:boolean}) {
  const api = useProtectedRequest(expired);
  const [items, setItems] = useState<Notice[]>([]);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState(false);
  useEffect(() => {
    api<{items:Notice[]}>('/announcements').then(data => setItems(data.items ?? []))
      .catch(e => { if (!isAborted(e)) setError(true); }).finally(() => setBusy(false));
  }, [api]);
  async function publish(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (!window.confirm(t('Publish now to the selected audience?', '立即發布給所選對象？'))) return;
    setBusy(true); setError(false);
    try {
      const item = await api<Notice>('/announcements', {method:'POST',headers:{'X-CSRF-Token':csrfToken},body:JSON.stringify(body)});
      setItems(old => [item,...old].slice(0,20)); form.reset();
    } catch(e) { if(!isAborted(e)) setError(true); }
    finally { setBusy(false); }
  }
  const audience = {all:t('Everyone','所有人'),parent:t('Parents','家長'),coach:t('Coaches','教練'),student:t('Students','學員')};
  if(!admin && !items.length && !error) return null;
  return <section className="panel section-gap">
    <h2>{t('School announcements','學校通告')}</h2>
    {admin && <details><summary>{t('New announcement','新增通告')}</summary>
      <form className="editor" onSubmit={publish}>
        <label>{t('Audience','對象')}<select name="audience">{Object.entries(audience).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>{t('Message','內容')}<textarea name="message" required maxLength={500}/></label>
        <button disabled={busy}>{t('Publish','發布')}</button>
      </form>
    </details>}
    {error && <p role="alert">{t('Could not update announcements. Reload to check.', '未能更新通告，請重新載入。')}</p>}
    {items.map(item=><article key={item.id}><p className="eyebrow">{new Date(item.publishedAt).toLocaleDateString(undefined,{timeZone:'Asia/Hong_Kong'})} · {audience[item.audience]}</p><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{item.message}</p></article>)}
  </section>;
}
