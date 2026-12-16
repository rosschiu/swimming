import { useState, type MouseEvent } from 'react';
import type { components } from './generated/api';
import { routePath, type Route } from './navigation';
import { hkDate, hkTime } from './scheduling';
import type { Translate } from './useProtectedRequest';

type Entry = components['schemas']['RosterEntry'];
type Lesson = NonNullable<NonNullable<Entry['lessons']>[number]>;

export default function AttendanceMatrix({ items, classId, follow, t }: {
  items: Entry[]; classId: string; t: Translate;
  follow?: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
}) {
  const [selected, setSelected] = useState<{ booking: string; index: number }>();
  const count = Math.max(...items.map(item => item.lessons?.length ?? 0));
  if (!count) return null;
  const labels = {
    present: t('Attended', '出席'), absent: t('Absent', '缺席'), ill: t('Ill', '病假'),
    booked: t('Upcoming', '待上課'), unmarked: t('Unmarked', '未記錄'),
  };
  const marks = { present: '✓', absent: '×', ill: t('I','病'), booked: t('B','預'), unmarked: '?' };
  const status = (l: Lesson) => l.status === 'unmarked' && Date.parse(l.startsAt) > Date.now() ? 'booked' : l.status;
  const makeup = (item: Entry, l: Lesson) => item.makeups?.some(m => m.classId === l.classId);
  const codes = Array.from({ length: count }, (_, i) => i);
  const student = items.find(item => item.bookingId === selected?.booking);
  const lesson = selected && student?.lessons?.[selected.index];
  const target: Route = { view: 'schedule', classId: lesson?.classId };
  const makeupLabel = t('Makeup', '補堂');
  return <details className="attendance-matrix">
    <summary>{t('Attendance matrix', '出席紀錄表')}</summary>
    <p>{t('Each row shows one student’s booked lessons in date order for this package. Tap a cell for details.', '每行按日期列出學員本期已報名的課堂。點選格子查看詳情。')}</p>
    <div className="matrix-scroll">
      <table aria-label={t('Student attendance', '學員出席紀錄')}>
        <thead><tr><th scope="col">{t('Student','學員')}</th>{codes.map(i => <th scope="col" key={i}>#{i+1}</th>)}</tr></thead>
        <tbody>{items.map(item => <tr key={item.bookingId}>
          <th scope="row">{item.studentName}<small>{item.attended}/{item.credits} {t('attended','已出席')}</small></th>
          {codes.map(i => {
            const l = item.lessons?.[i];
            if (!l) return <td key={i}>{l === null ? t('Private','受限') : '–'}</td>;
            const key = status(l);
            const isMakeup = makeup(item,l);
            return <td key={i}><button type="button" className={key}
              aria-label={`${item.studentName} #${i+1} · ${labels[key]}${isMakeup ? ' · '+makeupLabel : ''}`}
              aria-pressed={item === student && i === selected?.index}
              onClick={() => setSelected({booking:item.bookingId,index:i})}>
              {marks[key]}{isMakeup && <sup>{t('M','補')}</sup>}
            </button></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {student && lesson && <p role="status" className="matrix-detail">
      <strong>{student.studentName} · {labels[status(lesson)]}{makeup(student,lesson) && ' · '+makeupLabel}</strong><br/>
      {hkDate(new Date(lesson.startsAt))} {hkTime(lesson.startsAt)} HKT · {lesson.classId === classId ? t('This class','本課堂') :
        <a href={routePath(target)} onClick={event => follow?.(event,target)}>{t('Open roster','查看名單')} →</a>}
    </p>}
    <div className="matrix-key">{(Object.keys(labels) as (keyof typeof labels)[]).map(k => <span key={k}>{marks[k]} {labels[k]}</span>)}
      <span>{t('M','補')} {makeupLabel}</span><span>– {t('No booking','未報名')}</span>
    </div>
  </details>;
}
