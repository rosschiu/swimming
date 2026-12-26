import { useEffect, useState, type MouseEvent } from 'react';
import { routePath, type Route } from './navigation';
import RefreshButton from './RefreshButton';
import type { components } from './generated/api';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Notification = components['schemas']['Notification'];
type Props = ProtectedProps & { coach?: boolean; follow: (event: MouseEvent<HTMLAnchorElement>, route: Route) => void; onUnreadCount: (count: number) => void };

export default function Notifications({ csrfToken, expired, t, coach, follow, onUnreadCount }: Props) {
  const api = useProtectedRequest(expired);
  const [items, setItems] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState<string | null>(null);

  async function load(append = false) {
    setLoading(true); setError('');
    const query = new URLSearchParams({ limit: '25' });
    if (append && cursor) query.set('cursor', cursor);
    try {
      const result = await api<{ items: Notification[]; nextCursor: string | null; unreadCount: number }>(`/notifications?${query}`);
      setItems(previous => append ? [...previous, ...result.items] : result.items);
      setCursor(result.nextCursor); onUnreadCount(result.unreadCount);
    } catch (e) { if (!isAborted(e)) setError(t('Could not load notifications. Previously loaded updates may be out of date. Please retry.', '未能載入通知。先前載入的更新可能已過時，請重試。')); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [api]);

  async function markRead(item: Notification) {
    setReading(item.id); setError('');
    try {
      const updated = await api<Notification>(`/notifications/${item.id}/read`, { method: 'PUT', headers: { 'X-CSRF-Token': csrfToken } });
      setItems(previous => previous.map(entry => entry.id === item.id ? updated : entry));
      // Refresh the scoped count: other tabs may have marked updates read too.
      const result = await api<{ unreadCount: number }>('/notifications?limit=1'); onUnreadCount(result.unreadCount);
    } catch (e) { if (!isAborted(e)) setError(t('Could not refresh read status. Please reload and review.', '未能更新已讀狀態，請重新載入並查看。')); }
    finally { setReading(null); }
  }

  function categoryBadge(kind: Notification['kind']) {
    if (kind === 'tuition.renew') return { label: t('Cycle renewal', '新期續費提醒'), className: 'tag tag-vacancy-low' };
    if (kind === 'progress.created' || kind === 'progress.updated' || kind === 'milestone.achieved' || kind === 'milestone.revoked') {
      return { label: t('Coach update', '教練通知'), className: 'tag tag-vacancy-open' };
    }
    return { label: t('Booking update', '預約更新'), className: 'tag tag-regular' };
  }

  function description(kind: Notification['kind']) {
    switch (kind) {
      case 'lesson_change.requested': return t('A guardian requested a lesson change.', '有家長已提交調課申請。');
      case 'lesson_change.approved': return t('Your lesson change was approved.', '你的調課申請已獲批准。');
      case 'lesson_change.rejected': return t('Your lesson change was rejected.', '你的調課申請已被拒絕。');
      case 'booking.created': return t('A lesson was booked.', '已預約課堂。');
      case 'booking.cancelled': return t('A lesson was cancelled.', '課堂已取消。');
      case 'class.cancelled': return t('The school cancelled a lesson. The credit has been returned.', '學校已取消課堂，堂數已退回。');
      case 'class.coach_changed': return t('A lesson has a new coach. The time and place are unchanged.', '課堂已更換教練，時間及地點不變。');
      case 'tuition.renew': return t('One prepaid lesson remained when this reminder was sent. Check the current balance before subscribing to the next teaching cycle.', '發出提醒時尚餘一堂，續報新一期課程前請核對最新堂數。');
      case 'lesson_change.transferred': return t('A lesson transfer was approved. Check your updated roster.', '調課已獲批准，請查看最新名單。');
      case 'booking.reminder': return t('Reminder: a booked lesson is coming up. Open it for the time and place.', '提醒：已預約的課堂即將開始，請打開查看時間及地點。');
      case 'progress.created': return t('A teaching update was shared.', '已分享教學更新。');
      case 'progress.updated': return t('A teaching update was corrected.', '教學更新已修正。');
      case 'milestone.achieved': return t('A milestone was achieved.', '已達成里程碑。');
      case 'milestone.revoked': return t('A milestone achievement was revoked.', '里程碑成就已撤銷。');
    }
  }

  return <section><div className="page-heading page-heading-compact"><div className="heading-with-info-wrap"><div className="heading-with-info"><h1>{t('Notifications', '通知')}</h1><details className="heading-info"><summary aria-label={t('About notifications', '通知說明')} title={t('About notifications', '通知說明')}><span aria-hidden="true">i</span></summary><p className="muted heading-info-body">{t('Coach notices, booking updates, and teaching cycle renewal reminders.', '教練通知、預約更新及新一期課程續費提醒。')}</p></details></div></div><RefreshButton label={t('Refresh', '重新載入')} loading={loading} disabled={loading || reading !== null} onClick={() => load()}/></div>
    {error && <p role="alert" className="error">{error}</p>}{loading && <p role="status">{t('Loading notifications…', '載入通知中…')}</p>}
    <p className="muted">{t('Times shown in Hong Kong time.', '時間以香港時間顯示。')}</p><div className="record-list">{items.map(item => {
      const isDecision = item.kind === 'lesson_change.approved' || item.kind === 'lesson_change.rejected';
      const isRequest = item.kind === 'lesson_change.requested';
      const isBooking = item.kind === 'booking.created' || item.kind === 'booking.cancelled' || item.kind === 'class.cancelled' || item.kind === 'class.coach_changed' || item.kind === 'booking.reminder';
      const scheduleNotice = item.kind === 'lesson_change.transferred' || item.kind === 'booking.cancelled' || item.kind === 'class.cancelled' || item.kind === 'class.coach_changed';
      const destination: Route = item.kind === 'tuition.renew' ? { view: 'packages' } : coach && scheduleNotice ? { view: 'schedule' } : { view: isRequest ? 'lesson-changes' : 'students', studentId: item.studentId,
        bookingId: isBooking ? item.sourceId : undefined, lessonChangeId: isRequest || isDecision ? item.sourceId : undefined };
      const badge = categoryBadge(item.kind);
      return <article className="panel" key={item.id}><div className="week-detail-bar"><h2>{item.studentName}</h2><span className={badge.className}>{badge.label}</span></div><p>{description(item.kind)}</p><p><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(undefined, { timeZone: 'Asia/Hong_Kong' })}</time> · {item.readAt ? t('Read', '已讀') : t('Unread', '未讀')}</p><div className="form-actions"><a className="action-link" href={routePath(destination)} onClick={event => follow(event, destination)}>{item.kind === 'tuition.renew' ? t('Review tuition', '查看學費') : isRequest ? t('View lesson change request', '查看調課申請') : isDecision ? t('View lesson change decision', '查看調課結果') : coach && scheduleNotice ? t('Open schedule', '開啟時間表') : isBooking ? t('View booking', '查看預約') : t('Open current student profile', '開啟學員最新資料')}</a>{!item.readAt && <button className="outline" disabled={reading !== null || loading} onClick={() => markRead(item)}>{t('Mark read', '標記已讀')}</button>}</div></article>;
    })}</div>
    {!loading && !error && !items.length && <p className="panel">{t('No notifications yet.', '暫無通知。')}</p>}{cursor && <button disabled={loading || reading !== null} onClick={() => load(true)}>{t('Load more', '載入更多')}</button>}
  </section>;
}
