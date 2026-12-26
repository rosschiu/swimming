import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { User } from './api';
import ClassRoster from './ClassRoster';
import type { components } from './generated/api';
import { routePath, type Route } from './navigation';
import { classVacancy, closureReason, hkDate, hkTime, shortLevelLabel, vacancyLabel, type ClassSession, type PoolClosure } from './scheduling';
import { MakeupSessionPanel } from './StudentBookings';
import type { ProtectedProps } from './useProtectedRequest';

type StudentBooking = components['schemas']['StudentBooking'];

type Props = ProtectedProps & {
  role: User['role'];
  days: string[];
  classes: ClassSession[];
  closures: PoolClosure[];
  bookings?: StudentBooking[];
  studentId?: string;
  shiftWeek: (offset: number) => void;
  follow?: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
  renderStudentAction?: (lesson: ClassSession) => ReactNode;
  onTakeAttendance?: (lesson: ClassSession) => void;
  onEdit?: (lesson: ClassSession) => void;
  onSubstitute?: (lesson: ClassSession) => void;
  onCancelImpact?: (lesson: ClassSession) => void;
};

export default function CoachWeek({
  role,
  days,
  classes,
  closures,
  bookings = [],
  studentId = '',
  shiftWeek,
  follow,
  renderStudentAction,
  onTakeAttendance,
  onEdit,
  onSubstitute,
  onCancelImpact,
  ...props
}: Props) {
  const { t } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef(0);
  const [selected, setSelected] = useState<ClassSession>();
  const [level, setLevel] = useState('');
  const [available, setAvailable] = useState(false);

  const isAdmin = role === 'admin' || role === 'tier1_admin';
  const staff = isAdmin || role === 'coach';
  const sessions = classes.filter(c => !c.cancelledAt && (!level || c.level === level)
    && (!available || (c.reserved !== undefined && c.reserved < c.capacity)))
    .map(c => ({ c, day: hkDate(new Date(c.startsAt)), time: hkTime(c.startsAt) }));
  const times = [...new Set(sessions.map(s => s.time))].sort();
  const weekday = new Intl.DateTimeFormat(t('en', 'zh-HK'), { weekday: 'short', timeZone: 'Asia/Hong_Kong' });
  const date = new Intl.DateTimeFormat(t('en-GB', 'zh-HK'), { day: 'numeric', month: 'short', timeZone: 'Asia/Hong_Kong' });
  const closed = (day: string) => closures.some(x => x.date === day) && !classes.some(c => !c.cancelledAt && hkDate(new Date(c.startsAt)) === day);
  const levels = [...new Set(classes.map(c => c.level))];
  const pools = [...new Set([...classes.map(c => c.venueName), ...closures.map(c => c.venueName)])];

  const bookingByClass = new Map<string, StudentBooking>();
  for (const booking of bookings) {
    if (booking.status === 'reserved') bookingByClass.set(booking.class.id, booking);
  }

  function openSession(session: ClassSession) {
    setSelected(session);
    if (dialog.current && typeof dialog.current.showModal === 'function') {
      dialog.current.showModal();
    } else if (dialog.current) {
      dialog.current.setAttribute('open', '');
    }
  }

  function closeSession() {
    if (dialog.current && typeof dialog.current.close === 'function') {
      dialog.current.close();
    } else if (dialog.current) {
      dialog.current.removeAttribute('open');
    }
    setSelected(undefined);
  }

  const selectedVacancy = selected ? classVacancy(selected) : undefined;
  const selectedBooking = selected ? bookingByClass.get(selected.id) : undefined;

  return <section className="coach-week">
    <div className="week-nav">
      <button type="button" aria-label={t('Previous schedule week', '上週課表')} onClick={() => shiftWeek(-7)}>‹</button>
      <strong>{date.format(Date.parse(days[0]))} – {date.format(Date.parse(days[6]))}</strong>
      <button type="button" aria-label={t('Next schedule week', '下週課表')} onClick={() => shiftWeek(7)}>›</button>
    </div>
    <div className="week-options">
      <select aria-label={t('Class level', '班別')} value={level} onChange={e => setLevel(e.target.value)}>
        <option value="">{t('All levels', '所有級別')}</option>
        {levels.map(l => <option key={l}>{l}</option>)}
      </select>
      <button type="button" aria-pressed={available} onClick={() => setAvailable(!available)}>{t('Vacancies only', '只顯示有空位')}</button>
    </div>
    <p className="week-key">{pools.length === 1 && <strong>{pools[0]} · </strong>}{t('Free seats / capacity', '空位／名額')}</p>
    <table aria-label={t('Weekly vacancies', '每週空位')} onTouchStart={e => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={e => { const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 90) shiftWeek(dx < 0 ? 7 : -7); }}>
      <thead><tr><th scope="col">HKT</th>{days.map(day => <th scope="col" key={day} className={closed(day) ? 'shut' : day === hkDate() ? 'today' : ''}>
        {weekday.format(Date.parse(day))}<strong>{Number(day.slice(-2))}</strong></th>)}</tr></thead>
      <tbody>{(times.length ? times : ['—']).map(time => <tr key={time}><th scope="row">{time}</th>
        {days.map(day => {
          const matches = sessions.filter(s => s.day === day && s.time === time);
          return <td key={day} className={closed(day) ? 'shut' : ''}>
            {closed(day) ? t('Off', '停') : !matches.length ? '–' : matches.map(({ c }) => {
              const left = c.reserved === undefined ? undefined : Math.max(0, c.capacity - c.reserved);
              const free = left === undefined ? '?' : left;
              const hasMakeup = staff
                ? (c.students?.some(st => st.isMakeup) ?? false)
                : Boolean(bookingByClass.get(c.id)?.isMakeup);
              const isBooked = !staff && bookingByClass.has(c.id);
              return <button type="button" key={c.id} className={[
                left === 0 ? 'sold' : left !== undefined && left <= 2 ? 'low' : '',
                hasMakeup ? 'has-makeup' : '',
                isBooked ? 'is-booked' : '',
              ].filter(Boolean).join(' ')}
                aria-label={`${day} ${time} · ${c.classTypeName} · ${c.level} · ${c.venueName} · ${free}/${c.capacity} ${t('free', '空位')}${hasMakeup ? ` · ${t('Make-up', '補堂')}` : ''}`}
                onClick={() => openSession(c)}>
                {shortLevelLabel(c.level, t)}<strong>{free}/{c.capacity}</strong>
                {hasMakeup && <em className="tile-makeup-dot">{t('M', '補')}</em>}
              </button>;
            })}
          </td>;
        })}</tr>)}</tbody>
    </table>
    {!sessions.length && <p>{t('No matching sessions', '沒有符合的課堂')}</p>}
    <div className="seat-key"><span>{t('3+ free', '尚餘3位或以上')}</span><span>{t('1–2 free', '尚餘1–2位')}</span><span>{t('Full', '額滿')}</span><span>{t('Closed', '停課')}</span></div>
    {closures.map(c => <p className="pool-closed" key={c.venueId + c.date}><strong>{date.format(Date.parse(c.date))} · {closureReason(c.reason, t)}</strong><br/>{c.venueName} · {t('Closed all day', '全日停課')}</p>)}
    <dialog ref={dialog} aria-label={t('Session details', '課堂詳情')} onClose={() => setSelected(undefined)}>
      <div className="week-nav"><strong>{selected?.classTypeName}</strong><button type="button" aria-label={t('Close', '關閉')} onClick={closeSession}>×</button></div>
      {selected && <>
        <p>{date.format(Date.parse(selected.startsAt))} · {hkTime(selected.startsAt)}–{hkTime(selected.endsAt)} · {selected.venueName} · {selected.coachName}</p>
        <div className="session-dialog-tags">
          <span className="tag">{selected.level}</span>
          {selectedVacancy && <span className={`tag tag-vacancy-${selectedVacancy.status}`}>{selectedVacancy.remaining}/{selectedVacancy.capacity} · {vacancyLabel(selectedVacancy, t)}</span>}
          {selectedBooking && <span className={`tag ${selectedBooking.isMakeup ? 'tag-makeup' : 'tag-regular'}`}>{selectedBooking.isMakeup ? t('Make-up class', '補堂') : t('Regular class', '原班')}</span>}
        </div>
        {staff && (onTakeAttendance || isAdmin) && <div className="heading-actions section-gap">
          {onTakeAttendance && !selected.cancelledAt && <button type="button" onClick={() => { closeSession(); onTakeAttendance(selected); }}>{t('Take attendance', '進入點名表')}</button>}
          {isAdmin && onEdit && !selected.cancelledAt && <button type="button" className="outline" onClick={() => { closeSession(); onEdit(selected); }}>{t('Edit', '編輯')}</button>}
          {isAdmin && onSubstitute && !selected.cancelledAt && Date.parse(selected.startsAt) > Date.now() && <button type="button" className="outline" onClick={() => { closeSession(); onSubstitute(selected); }}>{t('Substitute coach', '代課教練')}</button>}
          {isAdmin && onCancelImpact && <button type="button" className="outline" onClick={() => { closeSession(); onCancelImpact(selected); }}>{t('Review cancellation impact', '檢視取消課堂影響')}</button>}
        </div>}
        {staff && (selected.students?.length ?? 0) > 0 && <div className="session-quick-students">
          <strong>{t('Students in this session', '本堂學員')}</strong>
          <div className="student-chip-row">
            {selected.students!.map(st => {
              const profile: Route = { view: 'students', studentId: st.studentId };
              return <span key={st.bookingId} className="student-chip">
                {follow
                  ? <a className="roster-student-link" href={routePath(profile)} onClick={event => { closeSession(); follow(event, profile); }}>{st.studentName}</a>
                  : <span>{st.studentName}</span>}
                <span className={`tag ${st.isMakeup ? 'tag-makeup' : 'tag-regular'}`}>{st.isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}</span>
              </span>;
            })}
          </div>
        </div>}
        {staff && <ClassRoster {...props} follow={follow} classId={selected.id}/>}
        {!staff && renderStudentAction?.(selected)}
        {!staff && selectedBooking?.isMakeup && (selectedBooking.makeupSessionStudents?.length ?? 0) > 0 && (
          <MakeupSessionPanel booking={selectedBooking} currentStudentId={studentId || selectedBooking.studentId} role={role} follow={follow} t={t}/>
        )}
      </>}
    </dialog>
  </section>;
}
