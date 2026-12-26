import { useEffect, useState, type FormEvent } from 'react';
import { APIError } from './api';
import { resourceCategories, type ResourceCategory } from './navigation';
import RefreshButton from './RefreshButton';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

export type SchoolResource = {
  id: string;
  category: ResourceCategory;
  title: string;
  summary: string;
  body: string;
  url: string;
  sortOrder: number;
  active: boolean;
  version: number;
  updatedAt: string;
};

type Props = ProtectedProps & {
  canEdit: boolean;
  category?: ResourceCategory;
  onCategoryChange?: (category: ResourceCategory) => void;
};

export default function Resources({ canEdit, category: initialCategory, onCategoryChange, csrfToken, expired, t }: Props) {
  const api = useProtectedRequest(expired);
  const [category, setCategory] = useState<ResourceCategory>(initialCategory ?? 'contest_news');
  const [items, setItems] = useState<SchoolResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolResource | null>(null);
  const [formCategory, setFormCategory] = useState<ResourceCategory>(initialCategory ?? 'contest_news');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('https://www.dikwing.com.hk/');
  const [sortOrder, setSortOrder] = useState(10);
  const [active, setActive] = useState(true);

  const headers = { 'X-CSRF-Token': csrfToken };
  const categoryMeta: Record<ResourceCategory, { label: string; heading: string; description: string }> = {
    contest_news: {
      label: t('Contest news', '比賽消息'),
      heading: t('Latest Contest News & Meets', '最新比賽消息及賽事'),
      description: t('Competition calendars, HKGSA age-group meets, and club results.', '泳總分齡賽、錦標賽日程及泳會成績公布。'),
    },
    pools_districts: {
      label: t('Pools & districts', '各區泳池'),
      heading: t('Available Club Pools & Districts', '泳會各區泳池及訓練地點'),
      description: t('Explore available pools across Hong Kong Island, Kowloon, and the New Territories—helpful if your family relocates.', '瀏覽港島、九龍及新界各區泳池地點，方便搬遷或轉換上課地區。'),
    },
    coach_team: {
      label: t('Coach team', '教練團隊'),
      heading: t('Our Coaching Team', '專業教練團隊'),
      description: t('Meet Head Coach Cheung Dik Wing and our district & youth development coaches.', '認識總教練張狄勇及各區資深與兒童初階教練團隊。'),
    },
    forum_articles: {
      label: t('Forum & guides', '討論區及資訊'),
      heading: t('Training Forum & Club Publications', '訓練討論區及泳會資訊'),
      description: t('Connect directly with training articles, Coach Cheung’s forum, and official club notices.', '連結至張教練訓練討論區、游泳心得及泳會官方指引。'),
    },
  };

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await api<{ items: SchoolResource[] }>('/resources');
      setItems(result.items ?? []);
    } catch (e) {
      if (!isAborted(e)) setError(t('Could not load club resources. Please retry.', '未能載入資源中心內容，請重試。'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [api]);

  function selectCategory(next: ResourceCategory) {
    setCategory(next);
    onCategoryChange?.(next);
  }

  function startCreate() {
    setEditing(null);
    setFormCategory(category);
    setTitle('');
    setSummary('');
    setBody('');
    setUrl('https://www.dikwing.com.hk/');
    setSortOrder(10);
    setActive(true);
    setFormOpen(true);
    setError('');
    setNotice('');
  }

  function startEdit(item: SchoolResource) {
    setEditing(item);
    setFormCategory(item.category);
    setTitle(item.title);
    setSummary(item.summary);
    setBody(item.body);
    setUrl(item.url);
    setSortOrder(item.sortOrder);
    setActive(item.active);
    setFormOpen(true);
    setError('');
    setNotice('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const payload = {
      category: formCategory,
      title: title.trim(),
      summary: summary.trim(),
      body: body.trim(),
      url: url.trim(),
      sortOrder,
      active,
      ...(editing ? { version: editing.version } : {}),
    };
    try {
      await api<SchoolResource>(editing ? `/resources/${encodeURIComponent(editing.id)}` : '/resources', {
        method: editing ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      setFormOpen(false);
      setEditing(null);
      selectCategory(formCategory);
      setNotice(editing ? t('Resource updated.', '已更新資源內容。') : t('Resource added.', '已新增資源。'));
      await load();
    } catch (e) {
      if (!isAborted(e)) {
        setError(e instanceof APIError && e.status === 409
          ? t('This resource changed. Reload and review before saving.', '此資源已變更，請重新載入並檢查後再儲存。')
          : e instanceof APIError && e.status === 422
            ? e.message
            : t('Could not save resource. Your entries are preserved; please retry.', '未能儲存資源。已保留輸入內容，請再試。'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: SchoolResource) {
    if (!window.confirm(t(`Delete resource "${item.title}"?`, `確定刪除資源「${item.title}」？`))) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api<void>(`/resources/${encodeURIComponent(item.id)}`, { method: 'DELETE', headers });
      setNotice(t('Resource deleted.', '已刪除資源。'));
      await load();
    } catch (e) {
      if (!isAborted(e)) setError(t('Could not delete resource. Please try again.', '未能刪除資源，請再試。'));
    } finally {
      setBusy(false);
    }
  }

  const visible = items.filter(item => item.category === category);
  const currentMeta = categoryMeta[category];

  return (
    <section className="resources-page">
      <div className="page-heading page-heading-compact">
        <div className="heading-with-info-wrap">
          <div className="heading-with-info">
            <h1>{t('Resources', '資源')}</h1>
            <details className="heading-info">
              <summary aria-label={t('About club resources', '資源說明')} title={t('About club resources', '資源說明')}>
                <span aria-hidden="true">i</span>
              </summary>
              <p className="muted heading-info-body">{t('Contest news, pools & districts, coaching team, and training forum from Dik Wing Association.', '迪泳會最新比賽消息、各區泳池地點、教練團隊及訓練討論區。')}</p>
            </details>
          </div>
        </div>
        <div className="heading-actions heading-actions-row">
          {canEdit && <button disabled={busy || loading} onClick={startCreate}>{t('Add resource', '新增資源')}</button>}
          <RefreshButton label={t('Refresh', '重新載入')} loading={loading} disabled={busy || loading} onClick={() => void load()}/>
        </div>
      </div>

      <a className="notice-banner resource-club-banner" href="https://www.dikwing.com.hk/" target="_blank" rel="noopener noreferrer">
        <span>{t('Official Dik Wing Association Website · dikwing.com.hk', '迪泳會官方網站 · dikwing.com.hk')}</span>
        <span aria-hidden="true">↗</span>
      </a>

      <div className="segments" role="tablist" aria-label={t('Resource sub-pages', '資源分類')}>
        {resourceCategories.map(cat => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={category === cat ? 'segment segment-active' : 'segment'}
            onClick={() => selectCategory(cat)}
          >
            {categoryMeta[cat].label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="success">{notice}</p>}

      {canEdit && formOpen && (
        <section className="panel section-gap">
          <h2>{editing ? t('Edit resource', '編輯資源') : t('New resource', '新增資源')}</h2>
          <form onSubmit={save} className="field-grid">
            <div>
              <label htmlFor="res-category">{t('Sub-page category', '所屬分類')}</label>
              <select id="res-category" value={formCategory} disabled={busy} onChange={e => setFormCategory(e.target.value as ResourceCategory)}>
                {resourceCategories.map(cat => <option key={cat} value={cat}>{categoryMeta[cat].label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="res-order">{t('Display order', '顯示排序')}</label>
              <input id="res-order" type="number" min={0} max={9999} value={sortOrder} disabled={busy} onChange={e => setSortOrder(Number(e.target.value))}/>
            </div>
            <div className="full-row">
              <label htmlFor="res-title">{t('Title', '標題')}</label>
              <input id="res-title" required maxLength={160} value={title} disabled={busy} onChange={e => setTitle(e.target.value)}/>
            </div>
            <div className="full-row">
              <label htmlFor="res-summary">{t('Short summary', '簡介')}</label>
              <input id="res-summary" maxLength={500} value={summary} disabled={busy} onChange={e => setSummary(e.target.value)}/>
            </div>
            <div className="full-row">
              <label htmlFor="res-body">{t('Details', '詳細內容')}</label>
              <textarea id="res-body" rows={4} maxLength={4000} value={body} disabled={busy} onChange={e => setBody(e.target.value)}/>
            </div>
            <div className="full-row">
              <label htmlFor="res-url">{t('Website link (https://…)', '網頁連結 (https://…)')}</label>
              <input id="res-url" type="url" maxLength={500} placeholder="https://www.dikwing.com.hk/" value={url} disabled={busy} onChange={e => setUrl(e.target.value)}/>
            </div>
            <div className="full-row">
              <label className="checkbox-label">
                <input type="checkbox" checked={active} disabled={busy} onChange={e => setActive(e.target.checked)}/>
                <span>{t('Visible to students and guardians', '顯示予學員及家長')}</span>
              </label>
            </div>
            <div className="form-actions full-row">
              <button disabled={busy || !title.trim()}>{busy ? t('Saving…', '儲存中…') : t('Save resource', '儲存資源')}</button>
              <button type="button" className="outline" disabled={busy} onClick={() => { setFormOpen(false); setEditing(null); }}>{t('Cancel', '取消')}</button>
            </div>
          </form>
        </section>
      )}

      <div className="section-gap">
        <h2>{currentMeta.heading}</h2>
        <p className="muted">{currentMeta.description}</p>
      </div>

      {loading ? (
        <p role="status">{t('Loading resources…', '載入資源中…')}</p>
      ) : visible.length > 0 ? (
        <div className="record-list">
          {visible.map(item => (
            <article className="panel resource-card" key={item.id}>
              <div className="week-detail-bar">
                <h3>{item.title}</h3>
                {!item.active && <span className="tag tag-vacancy-full">{t('Hidden', '已隱藏')}</span>}
              </div>
              {item.summary && <p className="resource-summary"><strong>{item.summary}</strong></p>}
              {item.body && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.body}</p>}
              <div className="form-actions">
                {item.url && (
                  <a className="button-link" href={item.url} target="_blank" rel="noopener noreferrer">
                    {t('Open publication', '前往相關網頁')} ↗
                  </a>
                )}
                {canEdit && (
                  <>
                    <button type="button" className="outline" disabled={busy} onClick={() => startEdit(item)}>{t('Edit', '編輯')}</button>
                    <button type="button" className="text-button" disabled={busy} onClick={() => void remove(item)}>{t('Delete', '刪除')}</button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="panel empty">
          <h3>{t('No resources in this section yet', '此分類暫無資源')}</h3>
          <p>{canEdit ? t('Click "Add resource" to publish links, pool updates, or news here.', '點擊「新增資源」以發佈比賽消息、泳池資訊或連結。') : t('Your club administrators will publish updates here soon.', '泳會管理員稍後會在此更新相關資訊。')}</p>
        </div>
      )}
    </section>
  );
}
