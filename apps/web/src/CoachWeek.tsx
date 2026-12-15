import { useRef, useState, type MouseEvent } from 'react';
import ClassRoster from './ClassRoster';
import { closureReason, hkDate, hkTime, type ClassSession, type PoolClosure } from './scheduling';
import type { ProtectedProps } from './useProtectedRequest';
import type { Route } from './navigation';

type Props = ProtectedProps & {
  days: string[];
  classes: ClassSession[];
  closures: PoolClosure[];
  shiftWeek: (offset: number) => void;
  follow?: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
};

export default function CoachWeek({ days, classes, closures, shiftWeek, follow, ...props }: Props) {
  const { t } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef(0);
  const [selected, setSelected] = useState<ClassSession>();
  const [level, setLevel] = useState('');
  const [available, setAvailable] = useState(false);
  const sessions = classes.filter(c => !c.cancelledAt && (!level || c.level === level)
    && (!available || (c.reserved !== undefined && c.reserved < c.capacity)))
    .map(c => ({ c, day: hkDate(new Date(c.startsAt)), time: hkTime(c.startsAt) }));
  const times = [...new Set(sessions.map(s => s.time))].sort();
  const weekday = new Intl.DateTimeFormat(t('en', 'zh-HK'), { weekday: 'short', timeZone: 'Asia/Hong_Kong' });
  const date = new Intl.DateTimeFormat(t('en-GB','zh-HK'), { day:'numeric', month:'short', timeZone:'Asia/Hong_Kong' });
  const closed = (day: string) => closures.some(x => x.date === day) && !classes.some(c => !c.cancelledAt && hkDate(new Date(c.startsAt)) === day);
  const levels = [...new Set(classes.map(c => c.level))];
  const pools = [...new Set([...classes.map(c => c.venueName), ...closures.map(c => c.venueName)])];
  const shortLevel = (value: string) => {
    switch (value.toLowerCase()) {
      case 'elementary': case '初級': case '初班': return t('Elem','初');
      case 'advanced': case '高級': case '高班': return t('Adv','高');
      case 'beginner': return t('Beg','入門');
      default: return value.slice(0, 3);
    }
  };
  return <section className="coach-week">
    <div className="week-nav">
      <button aria-label={t('Previous week','上週')} onClick={() => shiftWeek(-7)}>‹</button>
      <strong>{date.format(Date.parse(days[0]))} – {date.format(Date.parse(days[6]))}</strong>
      <button aria-label={t('Next week','下週')} onClick={() => shiftWeek(7)}>›</button>
    </div>
    <div className="week-options">
      <select aria-label={t('Class level','班別')} value={level} onChange={e => setLevel(e.target.value)}>
        <option value="">{t('All levels','所有級別')}</option>
        {levels.map(l => <option key={l}>{l}</option>)}
      </select>
      <button aria-pressed={available} onClick={() => setAvailable(!available)}>{t('Vacancies only','只顯示有空位')}</button>
    </div>
    <p className="week-key">{pools.length === 1 && <strong>{pools[0]} · </strong>}{t('Free seats / capacity','空位／名額')}</p>
    <table aria-label={t('Weekly vacancies','每週空位')} onTouchStart={e => {touch.current = e.touches[0].clientX;}}
      onTouchEnd={e => {const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx)>90) shiftWeek(dx<0 ? 7 : -7);}}>
      <thead><tr><th scope="col">HKT</th>{days.map(day => <th scope="col" key={day} className={closed(day) ? 'shut' : day === hkDate() ? 'today' : ''}>
        {weekday.format(Date.parse(day))}<strong>{Number(day.slice(-2))}</strong></th>)}</tr></thead>
      <tbody>{(times.length ? times : ['—']).map(time => <tr key={time}><th scope="row">{time}</th>
        {days.map(day => {
          const matches = sessions.filter(s => s.day === day && s.time === time);
          return <td key={day} className={closed(day) ? 'shut' : ''}>
            {closed(day) ? t('Off','停') : !matches.length ? '–' : matches.map(({c}) => {
              const left = c.reserved === undefined ? undefined : c.capacity - c.reserved;
              const free = left === undefined ? '?' : left;
              return <button key={c.id} className={left === 0 ? 'sold' : left !== undefined && left <= 2 ? 'low' : ''}
                aria-label={`${day} ${time} · ${c.classTypeName} · ${c.level} · ${c.venueName} · ${free}/${c.capacity} ${t('free','空位')}`}
                onClick={() => {setSelected(c); dialog.current?.showModal();}}>
                {shortLevel(c.level)}<strong>{free}/{c.capacity}</strong>
              </button>;
            })}
          </td>;
        })}</tr>)}</tbody>
    </table>
    {!sessions.length && <p>{t('No matching sessions','沒有符合的課堂')}</p>}
    <div className="seat-key"><span>{t('3+ free','尚餘3位或以上')}</span><span>{t('1–2 free','尚餘1–2位')}</span><span>{t('Full','額滿')}</span><span>{t('Closed','停課')}</span></div>
    {closures.map(c => <p className="pool-closed" key={c.venueId+c.date}><strong>{date.format(Date.parse(c.date))} · {closureReason(c.reason,t)}</strong><br/>{c.venueName} · {t('Closed all day','全日停課')}</p>)}
    <dialog ref={dialog} aria-label={t('Session details','課堂詳情')} onClose={() => setSelected(undefined)}>
      <div className="week-nav"><strong>{selected?.classTypeName}</strong><button aria-label={t('Close','關閉')} onClick={() => dialog.current?.close()}>×</button></div>
      {selected && <><p>{date.format(Date.parse(selected.startsAt))} · {hkTime(selected.startsAt)}–{hkTime(selected.endsAt)} · {selected.venueName}</p>
        <ClassRoster {...props} follow={follow} classId={selected.id}/></>}
    </dialog>
  </section>;
}
