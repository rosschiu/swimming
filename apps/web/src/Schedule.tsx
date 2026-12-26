import BookingForm from './BookingForm';
import type { components } from './generated/api';
import { Fragment, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { routePath, type Route, type ScheduleTab } from './navigation';
import CoachWeek from './CoachWeek';
import WeeklyAttendanceMatrix, { type AttendanceMatrixUpdate } from './WeeklyAttendanceMatrix';
import { useCompactLayout } from './Navigation';
import ClassRoster from './ClassRoster';
import CancellationImpact from './CancellationImpact';
import SubstituteCoach from './SubstituteCoach';
import { APIError, type User } from './api';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';
import { bookingCreditCovers, hkDate, hkTime, rangeEnd, closureReason, levelCapacity, type PoolClosure, regionNames, type Venue, type ClassType, type ClassSession, type ClassSeries, type AdminUser } from './scheduling';

const hkYear = (value: Date) => new Intl.DateTimeFormat('en', { timeZone: 'Asia/Hong_Kong', year: 'numeric' }).format(value);
function coachLessonDay(value: string, t: ProtectedProps['t']) {
  const date = new Date(value);
  const year = hkYear(date) === hkYear(new Date()) ? {} : { year: 'numeric' } as const;
  return new Intl.DateTimeFormat(t('en-GB', 'zh-HK'), { timeZone: 'Asia/Hong_Kong', weekday: 'short', day: 'numeric', month: 'short', ...year }).format(date);
}

export default function Schedule({ csrfToken, expired, t, role, follow, embedded, initialTab, initialAttendanceClassId }: ProtectedProps & {
  role: User['role'];
  follow?: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
  embedded?: boolean;
  initialTab?: ScheduleTab;
  initialAttendanceClassId?: string;
}) {
  const api = useProtectedRequest(expired);
  const [home,setHome] = useState<components['schemas']['Home']>();
  const [coachHome, setCoachHome] = useState<components['schemas']['Home']>();
  const [bookings, setBookings] = useState<components['schemas']['StudentBooking'][]>([]);
  const [studentId,setStudentId] = useState('');
  const [selection,setSelection] = useState<ClassSession>();
  const dialog = useRef<HTMLDialogElement>(null);
  const student = home?.students.find(x => x.id === studentId) ?? home?.students[0];
  const credits = student?.credits;
  const validity = home?.bookingValidity;
  const creditFor = (c: ClassSession) => validity && credits?.packages?.find(p => bookingCreditCovers(p.expiresOn,c,validity.validityRule));
  const credit = selection && creditFor(selection);
  function reserve(c: ClassSession) {
    if (role !== 'student' || !student || c.cancelledAt || Date.parse(c.startsAt) <= Date.now()) return null;
    if (bookings.some(b => b.studentId === student.id && b.status === 'reserved' && b.class.id === c.id)) return <p className="tag">{t('Booked','已預約')}</p>;
    const reason = c.level !== student.level ? t('Different level','程度不符')
      : c.reserved === undefined || c.reserved >= c.capacity ? t('Full','額滿')
      : !creditFor(c) ? t('No valid credit','沒有有效堂數') : '';
    return reason ? <p>{reason}</p> : <button type="button" className="reserve-seat" aria-label={t('Reserve','預約')+' '+c.classTypeName+' '+hkTime(c.startsAt)}
      onClick={() => {setSelection(c); dialog.current?.showModal();}}>{t('Reserve','預約')}</button>;
  }
  const listGeneration = useRef(0);
  const [from, setFrom] = useState(hkDate);
  const [to, setTo] = useState(() => rangeEnd(hkDate()));
  const [venueFilter, setVenueFilter] = useState('');
  const [coachFilter, setCoachFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [impactClassId, setImpactClassId] = useState<string | null>(null);
  const [substituteClassId, setSubstituteClassId] = useState<string | null>(null);
  const [rosterClassId, setRosterClassId] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [types, setTypes] = useState<ClassType[]>([]);
  const [coaches, setCoaches] = useState<AdminUser[]>([]);
  const [series, setSeries] = useState<ClassSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadedRange, setLoadedRange] = useState('');
  const [form, setForm] = useState<'single' | 'series' | null>(null);
  const [editing, setEditing] = useState<ClassSession | null>(null);
  const [venueId, setVenueId] = useState('');
  const [classTypeId, setClassTypeId] = useState('');
  const [coachId, setCoachId] = useState('');
  const [date, setDate] = useState(hkDate);
  const [endDate, setEndDate] = useState(hkDate);
  const [weekday, setWeekday] = useState(1);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [capacity, setCapacity] = useState(6);
  const regions = regionNames(t);
  const weekdays = [t('Monday', '星期一'), t('Tuesday', '星期二'), t('Wednesday', '星期三'), t('Thursday', '星期四'), t('Friday', '星期五'), t('Saturday', '星期六'), t('Sunday', '星期日')];
  const admin = role === 'admin' || role === 'tier1_admin';

  const [closures, setClosures] = useState<PoolClosure[]>([]);
  const [first, last] = loadedRange.split('–');
  const compact = useCompactLayout();
  const phoneCoach = compact && role === 'coach';
  const [tab, setTab] = useState<ScheduleTab>(() => (initialTab && (initialTab !== 'attendance' || admin || role === 'coach') ? initialTab : 'week'));
  const [attendanceClassId, setAttendanceClassId] = useState(initialAttendanceClassId ?? '');
  const [filters, setFilters] = useState(false);
  useEffect(() => {
    if (initialTab && (initialTab !== 'attendance' || admin || role === 'coach')) setTab(initialTab);
    if (initialAttendanceClassId !== undefined) setAttendanceClassId(initialAttendanceClassId);
  }, [initialTab, initialAttendanceClassId, admin, role]);
  const targetClassChecked = useRef('');
  useEffect(() => {
    if (!attendanceClassId || loading || classes.some(c => c.id === attendanceClassId) || targetClassChecked.current === attendanceClassId) return;
    targetClassChecked.current = attendanceClassId;
    void api<ClassSession>(`/classes/${encodeURIComponent(attendanceClassId)}`).then(lesson => {
      const start = hkDate(new Date(lesson.startsAt));
      const end = rangeEnd(start);
      setFrom(start);
      setTo(end);
      void load(start, end);
    }).catch(() => undefined);
  }, [attendanceClassId, loading, classes, api]);
  function openAttendanceFor(classId: string, startsAt?: string) {
    setAttendanceClassId(classId);
    setTab('attendance');
    if (startsAt && !classes.some(c => c.id === classId)) {
      const start = hkDate(new Date(startsAt));
      const end = rangeEnd(start);
      setFrom(start);
      setTo(end);
      void load(start, end);
    }
  }
  const week = first && last === rangeEnd(first);
  const dayAt = (offset: number) => hkDate(new Date(Date.parse(first) + offset * 86400000));
  function shiftWeek(offset: number) {
    const start = dayAt(offset);
    setFrom(start); setTo(rangeEnd(start));
    void load(start, rangeEnd(start));
  }
  function applyAttendanceUpdates(updates: AttendanceMatrixUpdate[]) {
    if (!updates.length) return;
    const byKey = new Map(updates.map(u => [`${u.classId}:${u.bookingId}`, u.status]));
    setClasses(previous => previous.map(session => {
      if (!session.students?.length) return session;
      let changed = false;
      const students = session.students.map(st => {
        const nextStatus = byKey.get(`${session.id}:${st.bookingId}`);
        if (!nextStatus) return st;
        changed = true;
        return { ...st, attendanceStatus: nextStatus };
      });
      return changed ? { ...session, students } : session;
    }));
  }

  async function updatePool(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true); setError(''); setNotice('');
    try {
      const until = String(body.until || body.date);
      const query = new URLSearchParams({from:String(body.date),to:until,venueId:String(body.venueId)});
      const affected = body.reason === 'open' ? [] : (await api<{items:ClassSession[]}>(`/classes?${query}`)).items.filter(c=>!c.cancelledAt);
      if (affected.length) {
        const preview = affected.map(c=>hkDate(new Date(c.startsAt))+' '+hkTime(c.startsAt)+' · '+c.classTypeName+' · '+(c.reserved ?? 0)).join('\n');
        if (!window.confirm(t(`Cancel ${affected.length} classes, return credits and notify families? Last column shows reservations.`,`取消 ${affected.length} 堂、退回堂數及通知家庭？最後一欄為預約人數。`)+'\n'+preview)) return;
      }
      const closure = {...body,until,classes:Object.fromEntries(affected.map(c=>[c.id,c.version]))};
      await api('/pool-closures', { method: 'PUT', headers: { 'X-CSRF-Token': csrfToken }, body: JSON.stringify(closure) });
      setNotice(t('Pool schedule updated.', '泳池時間表已更新。'));
      await load();
    } catch (e) {
      if (!isAborted(e)) setError(e instanceof APIError && e.status === 409
        ? t('No closure saved. Refresh and check for started classes or expired credits requiring individual cancellation.', '未能停課。請重新載入並檢查已開始的課堂或需個別處理的過期堂數。')
        : t('Could not update the pool schedule.', '未能更新泳池時間表。'));
    } finally { setBusy(false); }
  }

  async function load(start = from, end = to) {
    const from = start, to = end;
    const current = ++listGeneration.current;
    setRosterClassId(null);
    if (!from || !to || to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 92) { setError(t('Choose a date range of at most 93 days, with the end on or after the start.', '請選擇最多 93 日的日期範圍，結束日期不可早於開始日期。')); setLoading(false); return; }
    setLoading(true); setError('');
    const query = new URLSearchParams({ from, to });
    if (venueFilter) query.set('venueId', venueFilter);
    if (coachFilter) query.set('coachId', coachFilter);
    if (regionFilter) query.set('region', regionFilter);
    try {
      const results = await Promise.all([
        api<{items: ClassSession[]; closures?: PoolClosure[]}>(`/classes?${query}`), api<{items: Venue[]}>('/venues'), api<{items: ClassType[]}>('/class-types'),
        admin ? api<{items: AdminUser[]}>('/users?role=coach') : Promise.resolve({ items: [] }),
        admin ? api<{items: ClassSeries[]}>(`/class-series?${new URLSearchParams({ from, to })}`) : Promise.resolve({ items: [] }),
        role === 'student' ? api<components['schemas']['Home']>('/home') : undefined,
        role === 'coach' && !embedded ? api<components['schemas']['Home']>('/home').catch(() => undefined) : undefined,
      ]);
      if (current !== listGeneration.current) return;
      const booked = await Promise.all((results[5]?.students ?? []).map(x =>
        api<{items: components['schemas']['StudentBooking'][]}>(`/students/${encodeURIComponent(x.id)}/bookings?${new URLSearchParams({from,to})}`)));
      if (current !== listGeneration.current) return;
      setBookings(booked.flatMap(r => r.items));
      setHome(results[5]);
      setCoachHome(results[6]);
      setClosures(results[0].closures ?? []); setLoadedRange(`${from}–${to}`); setClasses(results[0].items); setVenues(results[1].items); setTypes(results[2].items); setCoaches(results[3].items); setSeries(results[4].items);
    } catch (e) { if (current === listGeneration.current && !isAborted(e)) { setHome(undefined); setClasses([]); setSeries([]); setLoadedRange(''); setError(t('Could not load the schedule. Please retry.', '未能載入時間表，請重試。')); } }
    finally { if (current === listGeneration.current) setLoading(false); }
  }
  useEffect(() => { void load(); }, [api]);
  function newClass(mode: 'single' | 'series') {
    setForm(mode); setEditing(null); setVenueId(''); setClassTypeId(''); setCoachId(''); setDate(from); setEndDate(mode === 'series' ? to : from); setStartTime('09:00'); setEndTime('10:00'); setCapacity(6); setWeekday(1); setError(''); setNotice('');
  }
  function edit(value: ClassSession) {
    setForm('single'); setEditing(value); setVenueId(value.venueId); setClassTypeId(value.classTypeId); setCoachId(value.coachId); setDate(hkDate(new Date(value.startsAt))); setEndDate(hkDate(new Date(value.endsAt))); setStartTime(hkTime(value.startsAt)); setEndTime(hkTime(value.endsAt)); setCapacity(value.capacity); setError(''); setNotice('');
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    if ((form === 'series' && startTime >= endTime) || (form === 'single' && `${endDate}T${endTime}` <= `${date}T${startTime}`)) { setError(t('End must be after start; weekly classes must finish on the same day.', '結束時間須在開始之後；每週課堂須於同一天結束。')); return; }
    if (form === 'series' && (endDate < date || (Date.parse(endDate) - Date.parse(date)) / 86400000 > 92)) { setError(t('Weekly series must span at most 93 days.', '每週系列最多可跨越 93 日。')); return; }
    setBusy(true);
    const common = { venueId, classTypeId, coachId, capacity };
    const input = form === 'series' ? { ...common, startDate: date, endDate, weekday, startTime, endTime } : { ...common, startsAt: `${date}T${startTime}:00+08:00`, endsAt: `${endDate}T${endTime}:00+08:00`, ...(editing ? { version: editing.version } : {}) };
    try {
      const saved = await api<ClassSession | ClassSeries>(form === 'series' ? '/class-series' : `/classes${editing ? `/${editing.id}` : ''}`, { method: editing ? 'PATCH' : 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: JSON.stringify(input) });
      setNotice('sessions' in saved ? t(`Weekly series created with ${saved.sessions.length} classes.`, `已建立每週系列，共 ${saved.sessions.length} 堂。`) : t('Class saved. Check the date filter if it falls outside the current view.', '已儲存課堂。如不在目前範圍內，請調整日期篩選。')); setForm(null); setEditing(null); await load();
    } catch (e) { if (!isAborted(e)) setError(e instanceof APIError && e.code === 'pool_closed' ? t('The pool is closed on a selected date.', '泳池在所選日期暫停開放。') : e instanceof APIError && e.code === 'substitution_required' ? t('This class has bookings. Use Substitute coach so families and both coaches are told.', '此課堂已有預約，請使用「代課教練」，以便通知家庭及兩位教練。') : e instanceof APIError && e.status === 409 ? t('This class changed or conflicts with the coach’s schedule or travel time. Your entries are preserved; review the schedule before retrying.', '此課堂已變更，或與教練時間表及交通時間衝突。已保留輸入內容，請檢查時間表後再試。') + (e.message ? ` (${e.message})` : '') : t('Could not save the class. Your entries are preserved; check the details and try again.', '未能儲存課堂。已保留輸入內容，請檢查後再試。')); }
    finally { setBusy(false); }
  }
  const activeClasses = classes.filter(c=>!c.cancelledAt);
  const capacityTotal = activeClasses.reduce((n,c)=>n+c.capacity,0);
  const enrolledTotal = activeClasses.reduce((n,c)=>n+(c.reserved ?? 0),0);
  const selectableVenues = venues.filter(v => v.active || v.id === editing?.venueId);
  const selectableTypes = types.filter(c => c.active || c.id === editing?.classTypeId);
  const selectableCoaches = coaches.filter(c => c.active || c.id === editing?.coachId);
  return <section className={phoneCoach ? "phone-coach" : undefined}>{!embedded && <div className="page-heading"><div><p className="eyebrow">{t('SCHOOL TIMETABLE', '學校時間表')}</p><h1>{role === 'coach' ? t('Your teaching schedule', '你的授課時間表') : admin ? t('Class schedule', '課堂時間表') : t('Class catalogue', '課堂目錄')}</h1><p className="muted">{role === 'coach' ? t('Classes assigned to you. All dates and times are Hong Kong time.', '獲分配給你的課堂。所有日期及時間均為香港時間。') : t('All dates and times are Hong Kong time.', '所有日期及時間均為香港時間。')}</p>{!admin && role !== 'coach' && <p className="catalogue-note">{t('This is the school’s class catalogue, not your bookings.', '這是學校課堂目錄，並非你的預約。')}</p>}</div>{admin && <div className="heading-actions"><button disabled={busy || loading} onClick={() => newClass('single')}>{t('Add class', '新增課堂')}</button><button className="outline" disabled={busy || loading} onClick={() => newClass('series')}>{t('Add weekly series', '新增每週系列')}</button></div>}</div>}
    {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status" className="success">{notice}</p>}
    {student && credits && !loading && <section className="panel section-gap">
      {home && home.students.length > 1 && <label>{t('Student','學員')}<select value={student.id} onChange={e=>setStudentId(e.target.value)}>
        {home.students.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
      <h2>{student.name} · {student.level}</h2>
      <p><strong>{t(`${credits.available} credits available`,`尚餘 ${credits.available} 堂`)}</strong> · {t(`${credits.reserved} reserved`,`已預留 ${credits.reserved} 堂`)}</p>
      {credits.nextExpiry && <p>{t('Next expiry','下次到期')} · {credits.nextExpiry}</p>}
      <p>{credits.available ? t('Each booking reserves one credit. Renew when your available credits run out.', '每次預約預留一堂，用完可用堂數後請續費。') : t('Ask your guardian to renew before your next booking.', '下次預約前請家長續費。')}</p>
      <details><summary>{t('Next tuition · 10 lessons','下期學費 · 10 堂')}</summary>
        {home?.tuition?.length ? home.tuition.map((o,i)=><p key={i}>{o.name} · HK$ {(o.priceMinor/100).toFixed(2)}</p>) : <p>{t('Contact the school for the current price.', '請向學校查詢最新學費。')}</p>}
      </details>
    </section>}
    {role === 'student' && <dialog className="booking-review" ref={dialog} onCancel={e=>e.preventDefault()}>
      {selection && student && credit && validity && <BookingForm student={student} admin={false} csrfToken={csrfToken} expired={expired} t={t}
        reservation={{lesson:selection,credit,validity,close:()=>{dialog.current?.close();setSelection(undefined);void load(first,last);}}}
        onBooked={()=>{dialog.current?.close();setSelection(undefined);setNotice(t('Lesson booked. One credit reserved.', '已預約課堂，並已預留一堂。'));void load(first,last);}}/>}
    </dialog>}
    {form && <section className="panel"><h2>{form === 'series' ? t('New weekly series', '新增每週系列') : editing ? t('Edit class', '編輯課堂') : t('New class', '新增課堂')}</h2>{editing?.seriesId && <p className="muted">{t('This changes only this session, not the other classes in its weekly series.', '此操作只更改這一堂，不影響系列的其他課堂。')}</p>}<form onSubmit={save} className="field-grid"><div><label htmlFor="class-venue">{t('Class venue', '課堂場地')}</label><select id="class-venue" required value={venueId} onChange={e => setVenueId(e.target.value)}><option value="">{t('Choose a venue', '選擇場地')}</option>{selectableVenues.map(v => <option key={v.id} value={v.id}>{v.name}{!v.active ? ` (${t('archived', '已封存')})` : ''}</option>)}</select></div><div><label htmlFor="class-type">{t('Class type', '班別')}</label><select id="class-type" required value={classTypeId} onChange={e => { setClassTypeId(e.target.value); setCapacity(levelCapacity(types.find(x => x.id === e.target.value)?.level, editing?.capacity ?? 6)); }}><option value="">{t('Choose a class type', '選擇班別')}</option>{selectableTypes.map(c => <option key={c.id} value={c.id}>{c.name} · {c.level}</option>)}</select></div><div><label htmlFor="class-coach">{t('Assigned coach', '授課教練')}</label><select id="class-coach" required value={coachId} onChange={e => setCoachId(e.target.value)}><option value="">{t('Choose a coach', '選擇教練')}</option>{selectableCoaches.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div><div><label htmlFor="class-capacity">{t('Capacity', '名額')}</label><input id="class-capacity" type="number" min={1} max={levelCapacity(types.find(x => x.id === classTypeId)?.level, 2147483647)} step={1} required value={capacity} onChange={e => setCapacity(Number(e.target.value))}/></div><div><label htmlFor="class-date">{form === 'series' ? t('Series start date', '系列開始日期') : t('Class date', '課堂日期')}</label><input id="class-date" type="date" required value={date} onChange={e => { setDate(e.target.value); if (form === 'single' && (!editing || endDate === date)) setEndDate(e.target.value); }}/></div>{form === 'single' && <div><label htmlFor="class-end-date">{t('Class end date', '課堂結束日期')}</label><input id="class-end-date" type="date" required min={date} value={endDate} onChange={e => setEndDate(e.target.value)}/></div>}{form === 'series' && <><div><label htmlFor="series-end">{t('Series end date', '系列結束日期')}</label><input id="series-end" type="date" required min={date} value={endDate} onChange={e => setEndDate(e.target.value)}/></div><div><label htmlFor="series-weekday">{t('Repeat every', '每週重複')}</label><select id="series-weekday" value={weekday} onChange={e => setWeekday(Number(e.target.value))}>{weekdays.map((day, i) => <option value={i + 1} key={day}>{day}</option>)}</select></div></>}<div><label htmlFor="class-start">{t('Start time (Hong Kong)', '開始時間（香港）')}</label><input id="class-start" type="time" required value={startTime} onChange={e => setStartTime(e.target.value)}/></div><div><label htmlFor="class-end">{t('End time (Hong Kong)', '結束時間（香港）')}</label><input id="class-end" type="time" required value={endTime} onChange={e => setEndTime(e.target.value)}/></div><div className="form-actions full-row"><button disabled={busy}>{form === 'series' ? t('Create weekly series', '建立每週系列') : t('Save class', '儲存課堂')}</button><button type="button" className="outline" disabled={busy} onClick={() => { setForm(null); setEditing(null); setError(''); }}>{t('Cancel', '取消')}</button></div></form></section>}
    {(role==='student' || role==='parent') && <button className="outline section-gap" disabled={loading} onClick={()=>{
      const start=hkDate(),end=hkDate(new Date(Date.now()+29*86400000));
      setFrom(start);setTo(end);setTab('list');void load(start,end);
    }}>{t('Next 30 days','未來三十日')}</button>}
    <div className="week-tabs">
      <button type="button" aria-pressed={tab === 'week' && !!week} onClick={() => { setTab('week'); if (first && !week) shiftWeek(0); }}>{t('Week','週曆')}</button>
      <button type="button" aria-pressed={tab === 'list' || (tab === 'week' && !week)} onClick={() => setTab('list')}>{t('List','列表')}</button>
      {(admin || role === 'coach') && <button type="button" aria-pressed={tab === 'attendance'} onClick={() => setTab('attendance')}>{t('Attendance','點名')}</button>}
      <button type="button" aria-expanded={filters} onClick={() => setFilters(!filters)}>{t('Filters','篩選')}</button>
    </div>
    {filters && <form onSubmit={e => { e.preventDefault(); setFilters(false); void load(); }} className="panel schedule-filters section-gap"><div><label htmlFor="schedule-from">{t('From date', '開始日期')}</label><input id="schedule-from" type="date" required value={from} onChange={e => setFrom(e.target.value)}/></div><div><label htmlFor="schedule-to">{t('To date', '結束日期')}</label><input id="schedule-to" type="date" required min={from} value={to} onChange={e => setTo(e.target.value)}/></div><div><label htmlFor="schedule-region">{t('Filter region', '篩選地區')}</label><select id="schedule-region" value={regionFilter} onChange={e => setRegionFilter(e.target.value)}><option value="">{t('All regions', '所有地區')}</option>{Object.entries(regions).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div><div><label htmlFor="schedule-venue">{t('Filter venue', '篩選場地')}</label><select id="schedule-venue" value={venueFilter} onChange={e => setVenueFilter(e.target.value)}><option value="">{t('All venues', '所有場地')}</option>{venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>{admin && <div><label htmlFor="schedule-coach">{t('Filter coach', '篩選教練')}</label><select id="schedule-coach" value={coachFilter} onChange={e => setCoachFilter(e.target.value)}><option value="">{t('All coaches', '所有教練')}</option>{coaches.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}<button disabled={loading || busy}>{t('Apply filters', '套用篩選')}</button></form>}
    {admin && <details className="panel section-gap">
      <summary>{t('Manage pool closures', '管理泳池停開日期')}</summary>
      <form className="schedule-filters" onSubmit={updatePool}>
        <label>{t('Pool', '泳池')}<select required name="venueId" defaultValue="">
          <option value="">{t('Choose pool', '選擇泳池')}</option>
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select></label>
        <label>{t('Closure date', '停開日期')}<input type="date" name="date" required defaultValue={from}/></label>
        <label>{t('Through (optional)', '結束日期（可選）')}<input type="date" name="until"/></label>
        <label>{t('Pool status', '泳池狀態')}<select name="reason">
          {(['maintenance','cleaning','repair','holiday','weather','event','open'] as const).map(reason => <option key={reason} value={reason}>{closureReason(reason,t)}</option>)}
        </select></label>
        <button disabled={busy || loading}>{t('Save pool status', '儲存泳池狀態')}</button>
      </form>
    </details>}
    {loading ? <p role="status" className="section-gap">{t('Loading classes…', '載入課堂中…')}</p> : <>
      {tab === 'week' && week ? <CoachWeek
        role={role}
        days={Array.from({length:7},(_,i)=>dayAt(i))}
        classes={classes}
        closures={closures}
        bookings={bookings}
        studentId={student?.id}
        shiftWeek={shiftWeek}
        follow={follow}
        renderStudentAction={reserve}
        onTakeAttendance={admin || role === 'coach' ? (lesson => openAttendanceFor(lesson.id, lesson.startsAt)) : undefined}
        onEdit={admin ? edit : undefined}
        onSubstitute={admin ? (lesson => { setTab('list'); setSubstituteClassId(lesson.id); }) : undefined}
        onCancelImpact={admin ? (lesson => { setTab('list'); setImpactClassId(lesson.id); }) : undefined}
        csrfToken={csrfToken}
        expired={expired}
        t={t}
      /> : tab === 'attendance' && (admin || role === 'coach') ? <WeeklyAttendanceMatrix
        classes={classes}
        selectedClassId={attendanceClassId}
        onSelectClass={setAttendanceClassId}
        csrfToken={csrfToken}
        expired={expired}
        t={t}
        follow={follow}
        onOpenRoster={classId => { setTab('list'); setRosterClassId(classId); }}
        onSaved={applyAttendanceUpdates}
      /> : <>
      {role === 'coach' && coachHome?.role === 'coach' && Array.isArray(coachHome.classes) && <div className="coach-today-merged section-gap">
        {coachHome.pendingLessonChanges > 0 && <a className="notice-banner" href={routePath({ view: 'lesson-changes', lessonChangeStatus: 'pending' })} onClick={event => follow?.(event, { view: 'lesson-changes', lessonChangeStatus: 'pending' })}>
          {t(`${coachHome.pendingLessonChanges} lesson change ${coachHome.pendingLessonChanges === 1 ? 'request needs' : 'requests need'} your decision`, `${coachHome.pendingLessonChanges} 項調課申請待你決定`)}<span aria-hidden="true">›</span>
        </a>}
        <section className="home-card" aria-labelledby="coach-today-lessons">
          <h2 id="coach-today-lessons">{t('Today & upcoming lessons', '今日及即將進行的課堂')}</h2>
          {!coachHome.classes.length ? <p className="muted">{t('No upcoming lessons assigned to you.', '你暫時沒有獲分配的課堂。')}</p> : (() => {
            let day = '';
            return <ul className="class-list">{coachHome.classes.map(item => {
              const label = coachLessonDay(item.class.startsAt, t);
              const heading = label !== day ? (day = label) : null;
              return <li key={item.class.id}>
                {heading && <p className="eyebrow class-day">{heading}</p>}
                <div className="coach-merged-row">
                  <a className="class-row" href={routePath({ view: 'schedule', classId: item.class.id })} onClick={event => follow?.(event, { view: 'schedule', classId: item.class.id })}>
                    <span className="class-time">{hkTime(item.class.startsAt)}–{hkTime(item.class.endsAt)}</span>
                    <span className="class-body"><strong>{item.class.classTypeName}</strong><span className="muted">{item.class.venueName}</span></span>
                    <span className="class-count"><span className="count-pill">{t(`${item.booked} booked`, `${item.booked} 人`)}</span>{item.unmarked > 0 && new Date(item.class.startsAt) <= new Date() && <span className="chip">{t(`${item.unmarked} to mark`, `${item.unmarked} 待點名`)}</span>}</span>
                  </a>
                  <button type="button" className="outline coach-merged-attendance-btn" onClick={() => openAttendanceFor(item.class.id, item.class.startsAt)}>
                    {t('Take attendance', '點名')}
                  </button>
                </div>
              </li>;
            })}</ul>;
          })()}
        </section>
      </div>}
      <p role="status" className="result-count">{classes.length} {t('classes', '堂課')}{loadedRange && ` · ${t('Loaded dates', '已載入日期')}: ${loadedRange}`}</p>
      {admin && capacityTotal > 0 && <section className="package-balance">
        <strong>{t('Class occupancy','課堂入座率')} · {Math.round(100*enrolledTotal/capacityTotal)}%</strong>
        <progress max={capacityTotal} value={enrolledTotal} aria-label={t('Reserved places','已預約名額')}/>
        <span>{t(`${enrolledTotal} booked · ${capacityTotal-enrolledTotal} available · ${classes.length-activeClasses.length} cancelled classes`,`已預約 ${enrolledTotal} 位 · 空位 ${capacityTotal-enrolledTotal} · 已取消 ${classes.length-activeClasses.length} 堂`)}</span>
      </section>}
      {first && <section className="pool-week">
        <div className="heading-actions">
          <button className="outline" disabled={busy} onClick={() => shiftWeek(-7)}>‹ {t('Previous week', '上週')}</button>
          <button className="outline" disabled={busy} onClick={() => shiftWeek(7)}>{t('Next week', '下週')} ›</button>
        </div>
        {week && !phoneCoach ? <div className="pool-days">{Array.from({length:7}, (_, i) => {
          const day = dayAt(i);
          const sessions = classes.filter(c => hkDate(new Date(c.startsAt)) === day && !c.cancelledAt);
          const closed = closures.filter(c => c.date === day);
          return <section key={day}>
            <strong>{weekdays[(new Date(day).getUTCDay()+6)%7]} · {day.slice(5)}</strong>
            {closed.map(c => <p key={c.venueId} className="pool-closed">{c.venueName} · {closureReason(c.reason,t)} · {t('Closed all day', '全日停課')}</p>)}
            {!sessions.length && !closed.length && <p className="muted">{t('No classes', '沒有課堂')}</p>}
            {sessions.map(c => {
              const left = c.capacity - (c.reserved ?? 0);
              const target: Route = {view: 'schedule', classId: c.id};
              const content = <><strong>{hkTime(c.startsAt)}–{hkTime(c.endsAt)}</strong><br/>{c.classTypeName} · {c.level}<br/>{c.venueName}<br/>
                {c.reserved !== undefined && <b>{c.reserved}/{c.capacity} · {left > 0 ? t(`${left} free`, `餘 ${left} 位`) : t('Full', '額滿')}</b>}</>;
              return <div key={c.id} className={left <= 0 ? 'full' : left <= 2 ? 'limited' : ''}>
                {admin || role === 'coach' ? <a href={routePath(target)} onClick={event => follow?.(event,target)}>{content}</a> : content}
                {reserve(c)}
              </div>;
            })}
          </section>;
        })}</div> : closures.map(c => <p key={c.venueId+c.date} className="pool-closed">{c.date} · {c.venueName} · {closureReason(c.reason,t)} · {t('Closed all day', '全日停課')}</p>)}
      </section>}
      <div className="record-list">{classes.map(c => {
        const day = hkDate(new Date(c.startsAt));
        const endDay = hkDate(new Date(c.endsAt));
        const time = hkTime(c.startsAt);
        const label = `${c.classTypeName} ${day} ${time}`;
        const rosterOpen = rosterClassId === c.id;
        const impactOpen = admin && impactClassId === c.id;
        return <Fragment key={c.id}>
          <article className="panel class-card">
            <div className="class-date"><strong>{day}</strong><span>{time}–{day !== endDay && `${endDay} `}{hkTime(c.endsAt)}</span></div>
            <div className="class-description">
              <h2>{c.classTypeName}</h2><p>{c.venueName} · {regions[c.region]}</p>
              <p className="muted">{c.coachName} · {c.level} · {t('Capacity', '名額')} {c.capacity}</p>
              {(role === 'student' || role==='parent') && !week && <>{!c.cancelledAt && c.reserved !== undefined && <p>{t(`${c.capacity-c.reserved} free`,`餘 ${c.capacity-c.reserved} 位`)}</p>}{reserve(c)}</>}
              {c.seriesId && <span className="tag">{t('Weekly series', '每週系列')}</span>}
              {c.cancelledAt && <span className="tag">{t('Cancelled by the school', '學校已取消')}</span>}
            </div>
            {(admin || role === 'coach') && <div className="heading-actions">
              {admin && !c.cancelledAt && <button className="outline" disabled={busy} onClick={() => edit(c)} aria-label={`${t('Edit class', '編輯課堂')} ${label}`}>{t('Edit', '編輯')}</button>}
              {admin && !c.cancelledAt && Date.parse(c.startsAt) > Date.now() && <button className="outline" aria-expanded={substituteClassId === c.id} aria-label={`${t('Substitute coach', '代課教練')} ${label}`}
                onClick={() => setSubstituteClassId(substituteClassId === c.id ? null : c.id)}>{t('Substitute coach', '代課教練')}</button>}
              {admin && <button className="outline" aria-expanded={impactOpen} aria-label={`${t('Review cancellation impact', '檢視取消課堂影響')} ${label}`}
                onClick={() => setImpactClassId(impactOpen ? null : c.id)}>{t('Review cancellation impact', '檢視取消課堂影響')}</button>}
              {!c.cancelledAt && <button type="button" aria-label={`${t('Take attendance', '進入點名表')} ${label}`}
                onClick={() => openAttendanceFor(c.id, c.startsAt)}>{t('Take attendance', '進入點名表')}</button>}
              <button className="outline" aria-expanded={rosterOpen} aria-label={`${t('View roster', '查看名單')} ${label}`}
                onClick={() => setRosterClassId(rosterOpen ? null : c.id)}>{t('View roster', '查看名單')}</button>
            </div>}
          </article>
          {admin && substituteClassId === c.id && <SubstituteCoach lesson={c} coaches={coaches} csrfToken={csrfToken} expired={expired} t={t} onClose={() => setSubstituteClassId(null)}
            onSubstituted={lesson => { setClasses(previous => previous.map(item => item.id === lesson.id ? lesson : item)); setSubstituteClassId(null); setNotice(t(`${lesson.coachName} now teaches this lesson.`, `${lesson.coachName} 現負責此課堂。`)); }}/>}
          {impactOpen && <CancellationImpact classId={c.id} csrfToken={csrfToken} expired={expired} t={t} onCancelled={lesson => setClasses(previous => previous.map(item => item.id === lesson.id ? lesson : item))}/>}
          {rosterOpen && <ClassRoster follow={follow} classId={c.id} csrfToken={csrfToken} expired={expired} t={t}/>}
        </Fragment>;
      })}</div>
      {!classes.length && <p className="panel empty">{t('No classes match these filters. Try another date range or location.', '沒有符合篩選的課堂，請嘗試其他日期或地點。')}</p>}
    </>}
    </>}
    {admin && series.length > 0 && <section className="section-gap"><h2>{t('Weekly series in this date range', '此日期範圍的每週系列')}</h2><div className="record-list">{series.map(s => <details className="panel" key={s.id}><summary>{s.startDate}–{s.endDate} · {weekdays[s.weekday - 1]} · {s.startTime}–{s.endTime}</summary><p className="muted">{t('Individual sessions can be edited in the schedule above.', '可在上方時間表編輯個別課堂。')}</p><ul>{s.sessions.map(c => <li key={c.id}>{hkDate(new Date(c.startsAt))} {hkTime(c.startsAt)}–{hkDate(new Date(c.startsAt)) !== hkDate(new Date(c.endsAt)) ? `${hkDate(new Date(c.endsAt))} ` : ''}{hkTime(c.endsAt)} · {c.classTypeName} · {c.venueName} · {c.coachName}</li>)}</ul></details>)}</div></section>}
  </section>;
}
