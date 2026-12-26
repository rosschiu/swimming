import { useEffect, useId, useState, type MouseEvent } from 'react';
import { APIError, type Student } from './api';
import { attendanceSummary, creditLabel } from './attendanceLabels';
import BookingForm from './BookingForm';
import CancelLesson from './CancelLesson';
import EnrolmentForm from './EnrolmentForm';
import type { components } from './generated/api';
import { RequestLessonChange } from './LessonChanges';
import { routePath, type Route } from './navigation';
import { classVacancy, formatWeekRange, hkDate, hkTime, hkWeekDays, hkWeekStart, shiftHkDate, shortLevelLabel, vacancyLabel } from './scheduling';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type StudentBooking = components['schemas']['StudentBooking'];
type Follow = (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
type BookingProps = ProtectedProps & { studentId: string; role: 'admin' | 'tier1_admin' | 'parent' | 'student'; selfManaged?: boolean; follow?: Follow };

function upcomingEnd(from: string) {
  return shiftHkDate(from, 92);
}

export default function StudentBookings({ student, expired, t, csrfToken, role, selfManaged = false, onBooked, follow }: ProtectedProps & {
  student: Student;
  role: 'admin' | 'tier1_admin' | 'parent' | 'student';
  selfManaged?: boolean;
  onBooked: () => void;
  follow?: Follow;
}) {
  const id = useId();
  const studentId = student.id;
  const [from, setFrom] = useState(hkDate);
  // Default to the longest range the API allows so upcoming lessons show without a search.
  const [to, setTo] = useState(() => upcomingEnd(hkDate()));
  const [choosing, setChoosing] = useState(false);
  const [mode, setMode] = useState<'week' | 'list'>('week');
  const [range, setRange] = useState(() => ({ from, to, revision: 0 }));
  const [invalid, setInvalid] = useState(false);

  function refreshBookings(startsAt: string[]) {
    const days = startsAt.map(time => hkDate(new Date(time))).sort();
    const first = days[0];
    const last = days[days.length - 1];
    if (first < range.from || last > range.to) {
      const end = last > upcomingEnd(first) ? last : upcomingEnd(first);
      setFrom(first);
      setTo(end);
      setRange(previous => ({ from: first, to: end, revision: previous.revision + 1 }));
    } else {
      setRange(previous => ({ ...previous, revision: previous.revision + 1 }));
    }
    setInvalid(false);
    onBooked();
  }

  function ensureDateVisible(weekStart: string) {
    const weekEnd = shiftHkDate(weekStart, 6);
    if (weekStart < range.from || weekEnd > range.to) {
      const nextFrom = weekStart;
      const nextTo = upcomingEnd(weekStart);
      setFrom(nextFrom);
      setTo(nextTo);
      setRange(previous => ({ from: nextFrom, to: nextTo, revision: previous.revision + 1 }));
    }
  }

  return <section className="section-gap" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>{t('Booked lessons', '已預約課堂')}</h2>
    <p className="muted">{t('All dates and times are Hong Kong time.', '所有日期及時間均為香港時間。')}</p>
    {(role !== 'student' || selfManaged) && <>
      <BookingForm student={student} admin={role === 'admin' || role === 'tier1_admin'} csrfToken={csrfToken} expired={expired} t={t} onBooked={startsAt => refreshBookings([startsAt])}/>
      <EnrolmentForm student={student} admin={role === 'admin' || role === 'tier1_admin'} csrfToken={csrfToken} expired={expired} t={t} onBooked={refreshBookings}/>
    </>}
    <div className="week-tabs student-week-tabs">
      <button type="button" aria-pressed={mode === 'week'} onClick={() => setMode('week')}>{t('Week', '週曆')}</button>
      <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}>{t('List', '列表')}</button>
      <button type="button" aria-expanded={choosing} onClick={() => setChoosing(previous => !previous)}>{t('Change dates', '更改日期')}</button>
    </div>
    {choosing && <form className="schedule-filters" onSubmit={event => {
      event.preventDefault();
      const valid = from && to && to >= from && Date.parse(to) - Date.parse(from) <= 92 * 86400000;
      setInvalid(!valid);
      if (valid) setRange(previous => ({ from, to, revision: previous.revision + 1 }));
    }}>
      <div><label htmlFor={`${id}-from`}>{t('Bookings from date', '預約開始日期')}</label>
        <input id={`${id}-from`} type="date" required value={from} onChange={event => setFrom(event.target.value)}/>
      </div>
      <div><label htmlFor={`${id}-to`}>{t('Bookings to date', '預約結束日期')}</label>
        <input id={`${id}-to`} type="date" required min={from} value={to} onChange={event => setTo(event.target.value)}/>
      </div>
      <button className="outline">{t('Load booked lessons', '載入已預約課堂')}</button>
    </form>}
    {invalid && <p role="alert">{t('Choose a date range of at most 93 days.', '請選擇最多 93 日的日期範圍。')}</p>}
    <BookingResults
      key={`${studentId}:${range.revision}`}
      studentId={studentId}
      role={role}
      selfManaged={selfManaged}
      mode={mode}
      follow={follow}
      csrfToken={csrfToken}
      expired={expired}
      t={t}
      from={range.from}
      to={range.to}
      onEnsureWeek={ensureDateVisible}
      onRetry={() => setRange(previous => ({ ...previous, revision: previous.revision + 1 }))}
      onChanged={onBooked}
    />
  </section>;
}

function BookingResults({ studentId, role, selfManaged = false, mode, follow, csrfToken, expired, t, from, to, onEnsureWeek, onRetry, onChanged }: BookingProps & {
  mode: 'week' | 'list';
  from: string;
  to: string;
  onEnsureWeek: (weekStart: string) => void;
  onRetry: () => void;
  onChanged: () => void;
}) {
  const api = useProtectedRequest(expired);
  const [result, setResult] = useState<StudentBooking[] | 'unavailable' | 'error' | null>(null);
  const [weekStart, setWeekStart] = useState(() => hkWeekStart(from));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const query = new URLSearchParams({ from, to });
    void api<{ items: StudentBooking[] }>(`/students/${encodeURIComponent(studentId)}/bookings?${query}`)
      .then(({ items }) => {
        setResult(items);
        if (items.length > 0) {
          const firstBookingDay = hkDate(new Date((items[0].cancellation?.lesson ?? items[0].class).startsAt));
          setWeekStart(hkWeekStart(firstBookingDay));
        } else {
          setWeekStart(hkWeekStart(from));
        }
      })
      .catch(error => {
        if (!isAborted(error)) setResult(error instanceof APIError && (error.status === 403 || error.status === 404) ? 'unavailable' : 'error');
      });
  }, [api, studentId, from, to]);

  function renderBookingRow(booking: StudentBooking, inDetail = false) {
    const { id, class: current, attendance, status, cancellation, isMakeup, makeupSessionStudents } = booking;
    // A cancelled lesson keeps the details the guardian reviewed, even if the class was edited later.
    const lesson = cancellation?.lesson ?? current;
    const active = status === 'reserved';
    const vacancy = active ? classVacancy(current) : undefined;
    return <li key={id}>
      <div className="booking-row-body">
        <div className="roster-student-head">
          <strong>{lesson.classTypeName}</strong>
          {active && <span className={`tag ${isMakeup ? 'tag-makeup' : 'tag-regular'}`}>{isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}</span>}
          {vacancy && <span className={`tag tag-vacancy-${vacancy.status}`}>{vacancy.remaining}/{vacancy.capacity} · {vacancyLabel(vacancy, t)}</span>}
          {inDetail && <button type="button" className="text-button" onClick={() => setSelectedId(null)}>{t('Close details', '關閉詳情')}</button>}
        </div>
        <p><time dateTime={lesson.startsAt}>{hkDate(new Date(lesson.startsAt))} {hkTime(lesson.startsAt)}</time>–<time dateTime={lesson.endsAt}>{hkDate(new Date(lesson.startsAt)) !== hkDate(new Date(lesson.endsAt)) && `${hkDate(new Date(lesson.endsAt))} `}{hkTime(lesson.endsAt)}</time></p>
        <p className="muted">{lesson.venueName} · {lesson.coachName}</p>
        {active && <p>{t('Attendance', '出席記錄')} <span className="tag">{attendanceSummary(attendance, t)}</span></p>}
        {cancellation && <p className="muted">{cancellation.bySchool ? t('Cancelled by the school', '學校已取消') : cancellation.timing === 'early' ? t('Cancelled on time', '準時取消') : t('Cancelled late', '逾時取消')} · {creditLabel(cancellation.creditOutcome, t)}</p>}
        {active && !attendance && Date.parse(lesson.startsAt) > Date.now() && <div className="form-actions">
          <RequestLessonChange studentId={studentId} bookingId={id} csrfToken={csrfToken} expired={expired} t={t}/>
          {(role === 'parent' || (role === 'student' && selfManaged)) && <CancelLesson studentId={studentId} bookingId={id} csrfToken={csrfToken} expired={expired} t={t} onCancelled={updated => {
            setResult(previous => Array.isArray(previous) ? previous.map(item => item.id === updated.id ? updated : item) : previous);
            onChanged();
          }}/>}
        </div>}
        {active && isMakeup && (makeupSessionStudents?.length ?? 0) > 0 && (
          <MakeupSessionPanel booking={booking} currentStudentId={studentId} role={role} follow={follow} t={t}/>
        )}
      </div>
      <span className="tag">{active ? t('Reserved', '已預約') : t('Cancelled', '已取消')}</span>
    </li>;
  }

  const days = hkWeekDays(weekStart);
  const weekEnd = days[6];
  const weekdayFmt = new Intl.DateTimeFormat(t('en', 'zh-HK'), { weekday: 'short', timeZone: 'Asia/Hong_Kong' });
  const weekBookings = Array.isArray(result)
    ? result
      .map(b => {
        const lesson = b.cancellation?.lesson ?? b.class;
        return { booking: b, lesson, day: hkDate(new Date(lesson.startsAt)), time: hkTime(lesson.startsAt) };
      })
      .filter(entry => entry.day >= weekStart && entry.day <= weekEnd)
    : [];
  const times = [...new Set(weekBookings.map(entry => entry.time))].sort();
  const selectedBooking = Array.isArray(result) ? result.find(item => item.id === selectedId) : undefined;

  function stepWeek(offset: number) {
    const nextStart = shiftHkDate(weekStart, offset);
    setWeekStart(nextStart);
    setSelectedId(null);
    onEnsureWeek(nextStart);
  }

  return <>
    <p className="muted">{t('Selected dates', '選定日期')} {from}–{to}</p>
    {result === null ? <p role="status">{t('Loading booked lessons…', '正在載入已預約課堂…')}</p>
      : result === 'unavailable' ? <p role="alert">{t('Booked lessons are unavailable for your current access.', '目前權限無法存取已預約課堂。')}</p>
      : result === 'error' ? <div><p role="alert">{t('Could not load booked lessons.', '未能載入已預約課堂。')}</p><button className="outline" onClick={onRetry}>{t('Retry booked lessons', '重試載入已預約課堂')}</button></div>
      : result.length === 0 ? <p role="status">{t('No booked lessons on these dates.', '這段日期內沒有已預約課堂。')}</p>
      : mode === 'week' ? <section className="coach-week student-week">
        <div className="week-nav">
          <button type="button" aria-label={t('Previous bookings week', '上週預約')} onClick={() => stepWeek(-7)}>‹</button>
          <strong>{formatWeekRange(weekStart, weekEnd, t)}</strong>
          <button type="button" aria-label={t('Next bookings week', '下週預約')} onClick={() => stepWeek(7)}>›</button>
        </div>
        <p className="week-key">{t('Tap a booked session to view details', '點選已預約課堂查看詳情')}</p>
        <table aria-label={t('Weekly booked lessons', '每週已預約課堂')}>
          <thead>
            <tr>
              <th scope="col">HKT</th>
              {days.map(day => <th scope="col" key={day} className={day === hkDate() ? 'today' : ''}>
                {weekdayFmt.format(Date.parse(day))}<strong>{Number(day.slice(-2))}</strong>
              </th>)}
            </tr>
          </thead>
          <tbody>
            {(times.length ? times : ['—']).map(time => <tr key={time}>
              <th scope="row">{time}</th>
              {days.map(day => {
                const matches = weekBookings.filter(entry => entry.day === day && entry.time === time);
                return <td key={day}>
                  {!matches.length ? '–' : matches.map(({ booking, lesson }) => {
                    const active = booking.status === 'reserved';
                    const vacancy = active ? classVacancy(booking.class) : undefined;
                    const cls = [
                      !active ? 'sold' : vacancy?.status === 'full' ? 'sold' : vacancy?.status === 'low' ? 'low' : '',
                      booking.isMakeup ? 'has-makeup' : '',
                      selectedId === booking.id ? 'selected-tile' : '',
                    ].filter(Boolean).join(' ');
                    const seatText = vacancy ? `${vacancy.remaining}/${vacancy.capacity}` : active ? t('Booked', '已約') : t('Off', '取消');
                    return <button
                      type="button"
                      key={booking.id}
                      className={cls}
                      aria-pressed={selectedId === booking.id}
                      aria-label={`${day} ${time} · ${lesson.classTypeName} · ${lesson.venueName} · ${booking.isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}`}
                      onClick={() => setSelectedId(previous => previous === booking.id ? null : booking.id)}
                    >
                      {shortLevelLabel(lesson.level || lesson.classTypeName, t)}
                      <strong>{seatText}</strong>
                      {booking.isMakeup && <em className="tile-makeup-dot">{t('M', '補')}</em>}
                    </button>;
                  })}
                </td>;
              })}
            </tr>)}
          </tbody>
        </table>
        {!weekBookings.length && <p className="muted">{t('No booked lessons in this week. Use ‹ or › to browse other weeks.', '本週沒有已預約課堂，可按 ‹ 或 › 切換週次。')}</p>}
        <div className="seat-key">
          <span>{t('3+ free', '尚餘3位或以上')}</span>
          <span>{t('1–2 free', '尚餘1–2位')}</span>
          <span>{t('Full / cancelled', '額滿／取消')}</span>
        </div>
        {selectedBooking && <div className="panel section-gap" aria-label={t('Selected lesson details', '已選課堂詳情')}>
          <ul className="link-list">{renderBookingRow(selectedBooking, true)}</ul>
        </div>}
      </section>
      : <ul className="link-list">{result.map(item => renderBookingRow(item, false))}</ul>}
  </>;
}

export function MakeupSessionPanel({ booking, currentStudentId, role, follow, t, onClose }: {
  booking: StudentBooking;
  currentStudentId: string;
  role?: 'admin' | 'tier1_admin' | 'coach' | 'parent' | 'student';
  follow?: Follow;
  t: ProtectedProps['t'];
  onClose?: () => void;
}) {
  const students = booking.makeupSessionStudents ?? [];
  const regularStudents = students.filter(st => !st.isMakeup);
  const makeupStudents = students.filter(st => st.isMakeup);
  const vacancy = classVacancy({ capacity: booking.class.capacity, reserved: students.length || booking.class.reserved });
  const startDay = hkDate(new Date(booking.class.startsAt));
  const canLinkAll = role === 'admin' || role === 'tier1_admin' || role === 'coach';

  return <section className="panel makeup-session-panel section-gap" aria-label={t('Make-up session students', '補堂課堂學生')}>
    <div className="week-detail-bar">
      <div>
        <p className="eyebrow">{t('MAKE-UP SESSION', '補堂課堂')}</p>
        <h3>{startDay} · {hkTime(booking.class.startsAt)}–{hkTime(booking.class.endsAt)} · {booking.class.classTypeName}</h3>
        <p className="muted">{booking.class.venueName} · {booking.class.coachName}</p>
      </div>
      {onClose && <button type="button" className="text-button" onClick={onClose}>{t('‹ Close session view', '‹ 返回課表')}</button>}
    </div>
    <div className="week-stats roster-stats">
      <div className="week-stat"><strong>{vacancy ? `${vacancy.booked} / ${vacancy.capacity}` : students.length}</strong><span>{t('Booked / capacity', '已報名／上限')}</span></div>
      <div className="week-stat"><strong>{regularStudents.length}</strong><span>{t('Regular students', '原班學生')}</span></div>
      <div className="week-stat"><strong>{makeupStudents.length}</strong><span>{t('Make-up students', '補堂學生')}</span></div>
      {vacancy && <div className="week-stat"><strong>{vacancy.remaining}</strong><span>{t('Free seats', '剩餘名額')} · <span className={`tag tag-vacancy-${vacancy.status}`}>{vacancyLabel(vacancy, t)}</span></span></div>}
    </div>
    {students.length === 0
      ? <p className="muted">{t('No other students are booked in this session yet.', '此課節暫時未有其他已報名學生。')}</p>
      : <ul className="link-list">
        {students.map(st => {
          const isSelf = st.studentId === currentStudentId;
          const profile: Route = { view: 'students', studentId: st.studentId };
          return <li key={st.bookingId}>
            <div className="roster-student-head">
              {canLinkAll || isSelf
                ? <a className="roster-student-link" href={routePath(profile)} onClick={event => follow?.(event, profile)}>{st.studentName}</a>
                : <strong>{st.studentName}</strong>}
              {isSelf && <span className="tag">{t('This student', '此學員')}</span>}
            </div>
            <span className={`tag ${st.isMakeup ? 'tag-makeup' : 'tag-regular'}`}>{st.isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}</span>
          </li>;
        })}
      </ul>}
  </section>;
}
