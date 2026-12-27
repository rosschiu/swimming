import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { User } from './api';
import { routePath, type Route, type View } from './navigation';
import type { Translate } from './useProtectedRequest';

type Role = User['role'];
type Item = { view: View; label: string; tab?: string; badge?: number };

// Phone layouts use bottom tabs; jsdom and older browsers without matchMedia get the desktop sidebar.
export function useCompactLayout() {
  const query = '(max-width: 900px)';
  const [compact, setCompact] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const update = () => setCompact(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return compact;
}

function items(role: Role, unread: number, t: Translate, selfManaged = false): Item[] {
  const isAdmin = role === 'admin' || role === 'tier1_admin';
  const isFamily = role === 'student' || role === 'parent';
  const canSelfManage = role === 'student' && selfManaged;
  const list: Item[] = [];
  if (role === 'coach') {
    list.push({ view: 'schedule', label: t('Schedule', '時間表'), tab: t('Schedule', '時間表') });
    list.push({ view: 'lesson-changes', label: t('Lesson changes', '調課申請'), tab: t('Requests', '申請') });
    list.push({ view: 'notifications', label: `${t('Notifications', '通知')} (${unread})`, tab: t('Inbox', '通知'), badge: unread });
    list.push({ view: 'students', label: t('Students', '學員') });
    list.push({ view: 'availability', label: t('Availability', '可授課時間') });
    list.push({ view: 'resources', label: t('Resources', '資源') });
    list.push({ view: 'change-password', label: t('Change password', '更改密碼') });
    return list;
  }
  if (isAdmin) {
    list.push({ view: 'schedule', label: t('Schedule', '時間表'), tab: t('Schedule', '時間表') });
    list.push({ view: 'home', label: t('Home', '主頁'), tab: t('Home', '主頁') });
  } else {
    list.push({
      view: 'home',
      label: t('Classes', '課堂'),
      tab: t('Classes', '課堂'),
    });
  }
  if (!isAdmin) list.push({ view: 'notifications', label: `${t('Notifications', '通知')} (${unread})`, tab: t('Inbox', '通知'), badge: unread });
  if (role === 'admin') list.push({ view: 'deliveries', label: t('Notification deliveries', '通知寄送') });
  list.push({
    view: 'students',
    label: t(role === 'parent' ? 'Children & packages' : role === 'student' ? 'My profile' : 'Students', role === 'parent' ? '子女及套票' : role === 'student' ? '我的資料' : '學員'),
    tab: role === 'parent' ? t('Children', '子女') : role === 'student' ? t('Profile', '我的資料') : isAdmin ? t('Students', '學員') : undefined,
  });
  if (isFamily) list.push({ view: 'resources', label: t('Resources', '資源'), tab: t('Resources', '資源') });
  if (role !== 'student' || canSelfManage) list.push({ view: 'lesson-changes', label: t('Lesson changes', '調課申請'), tab: isAdmin ? t('Requests', '申請') : undefined });
  if (!isAdmin) list.push({ view: 'schedule', label: t('Class catalogue', '課堂目錄') });
  if (isAdmin || canSelfManage) list.push({ view: 'packages', label: t('Packages and payments', '套票及付款') });
  if (isAdmin) list.push({ view: 'availability', label: t('Availability', '可授課時間') });
  if (!isFamily) list.push({ view: 'resources', label: t('Resources', '資源') });
  if (isFamily) list.push({ view: 'email-preferences', label: t('Email shared teaching updates', '電郵通知設定') });
  if (role === 'admin') list.push({ view: 'setup', label: t('School setup', '學校設定') }, { view: 'accounts', label: t('Accounts', '帳戶') }, { view: 'audit', label: t('Audit history', '操作紀錄') });
  list.push({ view: 'change-password', label: t('Change password', '更改密碼') });
  return list;
}

type Props = {
  role: Role; selfManaged?: boolean; name: string; roleLabel: string; unread: number; view: View | 'unavailable'; compact: boolean; busy: boolean; t: Translate;
  follow: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
  onLanguage: () => void; onSignOut: () => void;
};

function TabIcon({ view, role }: { view: View | 'more'; role?: Role }) {
  const common = { className: 'tab-icon', width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
  switch (view) {
    case 'home':
      if (role === 'student' || role === 'parent') {
        return <svg {...common}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8.5 14h2M13.5 14h2M8.5 17.5h2"/></svg>;
      }
      return <svg {...common}><path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/></svg>;
    case 'schedule':
      return <svg {...common}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8.5 14h2M13.5 14h2M8.5 17.5h2"/></svg>;
    case 'lesson-changes':
      return <svg {...common}><path d="M7 7h11l-3-3M17 17H6l3 3"/><path d="M18 7v4M6 17v-4"/></svg>;
    case 'notifications':
      return <svg {...common}><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8.5-3 8.5h18s-3-1.5-3-8.5"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/></svg>;
    case 'students':
      return <svg {...common}><circle cx="9.5" cy="8.5" r="3.2"/><path d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9.5" r="2.3"/><path d="M17.2 14.8c2 .4 3.3 1.8 3.3 4.2"/></svg>;
    case 'packages':
      return <svg {...common}><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10.5h18"/><path d="M7.5 14.5h4"/></svg>;
    case 'resources':
      return <svg {...common}><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v17H7a2.5 2.5 0 0 0-2.5 2.5V5.5Z"/><path d="M7 17h12.5"/><path d="M9 7.5h7M9 11h5"/></svg>;
    default:
      return <svg {...common}><circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>;
  }
}

export default function Navigation({ role, selfManaged = false, name, roleLabel, unread, view, compact, busy, t, follow, onLanguage, onSignOut }: Props) {
  const [more, setMore] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  function closeSheet() { setMore(false); moreButton.current?.focus(); }
  const all = items(role, unread, t, selfManaged);
  useEffect(() => { setMore(false); }, [view]);
  useEffect(() => {
    if (!more) return;
    sheet.current?.querySelector<HTMLElement>('a,button')?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') closeSheet(); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [more]);
  const link = (item: Item, className: string, label = item.label) => {
    const next: Route = { view: item.view };
    const active = view === item.view || (role === 'parent' && item.view === 'students' && view === 'packages');
    return <a key={item.view} href={routePath(next)} className={active ? `${className} nav-active` : className} aria-current={active ? 'page' : undefined} onClick={event => follow(event, next)}>{label}</a>;
  };
  if (!compact) return <aside className="sidebar"><p className="eyebrow">{roleLabel}</p><p className="user-name">{name}</p>
    <nav aria-label={t('Main navigation', '主選單')}>{all.map(item => link(item, 'nav-item'))}</nav>
    <p className="sidebar-note">{t('Only records you are authorised to access appear here.', '這裡只顯示你獲授權查看的資料。')}</p></aside>;

  const tabs = all.filter(item => item.tab);
  const rest = all.filter(item => !item.tab);
  const moreActive = rest.some(item => item.view === view);
  return <>
    {more && <div className="sheet-backdrop" onClick={closeSheet}>
      <div className="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label={t('More', '更多')} onClick={event => event.stopPropagation()}>
        <p className="eyebrow">{roleLabel}</p><p className="user-name">{name}</p>
        {rest.length > 0 && <nav aria-label={t('More pages', '更多頁面')} className="sheet-links">{rest.map(item => link(item, 'sheet-link'))}</nav>}
        <button className="outline full-width" onClick={onLanguage}>{t('繁體中文', 'English')}</button>
        <button className="outline full-width" onClick={onSignOut} disabled={busy}>{t('Sign out', '登出')}</button>
        <button className="text-button full-width" onClick={closeSheet}>{t('Close', '關閉')}</button>
      </div>
    </div>}
    <nav className="tabbar" aria-label={t('Main navigation', '主選單')}>
      {tabs.map(item => {
        const next: Route = { view: item.view };
        const active = view === item.view || (role === 'parent' && item.view === 'students' && view === 'packages');
        return <a key={item.view} href={routePath(next)} className={active ? 'tab tab-active' : 'tab'} aria-current={active ? 'page' : undefined} onClick={event => follow(event, next)}>
          <TabIcon view={item.view} role={role}/>
          <span>{item.tab}</span>{item.badge ? <span className="tab-badge" aria-label={t(`${item.badge} unread`, `${item.badge} 則未讀`)}>{item.badge}</span> : null}
        </a>;
      })}
      <button ref={moreButton} className={moreActive || more ? 'tab tab-active' : 'tab'} aria-expanded={more} aria-haspopup="dialog" onClick={() => setMore(true)}><TabIcon view="more"/><span>{t('More', '更多')}</span></button>
    </nav>
  </>;
}
