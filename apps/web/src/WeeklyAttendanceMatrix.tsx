import { useState, type MouseEvent } from 'react';
import { APIError } from './api';
import { routePath, type Route } from './navigation';
import { classVacancy, hkDate, hkTime, vacancyLabel, type ClassSession, type ClassStudent } from './scheduling';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Outcome = 'present' | 'absent' | 'ill';
type Selection = '' | Outcome;
export type AttendanceMatrixUpdate = { classId: string; bookingId: string; status: Outcome };

export default function WeeklyAttendanceMatrix({ classes, csrfToken, expired, t, follow, onOpenRoster, onSaved }: ProtectedProps & {
  classes: ClassSession[];
  follow?: (event: MouseEvent<HTMLAnchorElement>, next: Route) => void;
  onOpenRoster: (classId: string) => void;
  onSaved: (updates: AttendanceMatrixUpdate[]) => void;
}) {
  const api = useProtectedRequest(expired);
  const [draft, setDraft] = useState<Record<string, Selection>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const sessions = classes.filter(c => !c.cancelledAt);
  const studentMap = new Map<string, { studentId: string; studentName: string; byClass: Map<string, ClassStudent> }>();
  for (const session of sessions) {
    for (const student of session.students ?? []) {
      let row = studentMap.get(student.studentId);
      if (!row) {
        row = { studentId: student.studentId, studentName: student.studentName, byClass: new Map() };
        studentMap.set(student.studentId, row);
      }
      row.byClass.set(session.id, student);
    }
  }
  const rows = [...studentMap.values()].sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId.localeCompare(b.studentId));

  const cellKey = (classId: string, bookingId: string) => `${classId}:${bookingId}`;
  const currentValue = (classId: string, student: ClassStudent): Selection =>
    student.attendanceStatus ?? draft[cellKey(classId, student.bookingId)] ?? '';

  function setCell(classId: string, bookingId: string, value: Selection) {
    setError('');
    setNotice('');
    setDraft(previous => {
      const next = { ...previous };
      const key = cellKey(classId, bookingId);
      if (!value) delete next[key];
      else next[key] = value;
      return next;
    });
  }

  function markAllInSession(session: ClassSession, value: Selection) {
    setError('');
    setNotice('');
    setDraft(previous => {
      const next = { ...previous };
      for (const student of session.students ?? []) {
        if (student.attendanceStatus) continue;
        const key = cellKey(session.id, student.bookingId);
        if (!value) delete next[key];
        else next[key] = value;
      }
      return next;
    });
  }

  const pendingEntries: Array<{ classId: string; bookingId: string; studentName: string; status: Outcome }> = [];
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalIll = 0;
  let totalOpen = 0;

  for (const session of sessions) {
    for (const student of session.students ?? []) {
      const value = currentValue(session.id, student);
      if (value === 'present') totalPresent++;
      else if (value === 'absent') totalAbsent++;
      else if (value === 'ill') totalIll++;
      else totalOpen++;
      if (!student.attendanceStatus && value) {
        pendingEntries.push({ classId: session.id, bookingId: student.bookingId, studentName: student.studentName, status: value });
      }
    }
  }

  async function saveAll() {
    if (saving || pendingEntries.length === 0) return;
    setSaving(true);
    setError('');
    setNotice('');
    const succeeded: AttendanceMatrixUpdate[] = [];
    const failedMessages: string[] = [];

    for (const entry of pendingEntries) {
      try {
        await api(`/classes/${encodeURIComponent(entry.classId)}/roster/${encodeURIComponent(entry.bookingId)}/attendance`, {
          method: 'PUT',
          headers: { 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({ status: entry.status }),
        });
        succeeded.push({ classId: entry.classId, bookingId: entry.bookingId, status: entry.status });
      } catch (cause) {
        if (isAborted(cause)) {
          setSaving(false);
          return;
        }
        const code = cause instanceof APIError ? cause.code : undefined;
        const reason = code === 'attendance_not_open'
          ? t('attendance is not open yet', '出席尚未開放')
          : code === 'credit_unavailable'
            ? t('reserved credit unavailable', '預留堂數無法使用')
            : t('could not save', '未能儲存');
        failedMessages.push(`${entry.studentName} (${reason})`);
      }
    }

    if (succeeded.length > 0) {
      onSaved(succeeded);
      setDraft(previous => {
        const next = { ...previous };
        for (const item of succeeded) delete next[cellKey(item.classId, item.bookingId)];
        return next;
      });
      setNotice(t(`Saved attendance for ${succeeded.length} booking(s).`, `已儲存 ${succeeded.length} 筆出席記錄。`));
    }
    if (failedMessages.length > 0) {
      setError(t(`Could not save: ${failedMessages.join(', ')}.`, `以下記錄未能儲存：${failedMessages.join('、')}。`));
    }
    setSaving(false);
  }

  if (sessions.length === 0) {
    return <p className="panel empty section-gap">{t('No active classes in this date range to mark attendance.', '此日期範圍內沒有可點名的課堂。')}</p>;
  }
  if (rows.length === 0) {
    return <p className="panel empty section-gap">{t('No reserved students in the loaded classes yet.', '目前載入的課堂尚無已報名學員。')}</p>;
  }

  return <section className="panel section-gap weekly-attendance-matrix" aria-label={t('Attendance matrix table', '出席點名矩陣表')}>
    <div className="matrix-toolbar">
      <div>
        <h2>{t('Attendance matrix', '出席點名表')}</h2>
        <p className="muted">{t('Select ✓ Tick (present), ✕ Cross (absent), ○ Open (unmarked), or choose Ill from the menu, then save.', '在表格內點選 ✓（出席）、✕（缺席）、○（未點名）或於選單選擇病假，然後按儲存。')}</p>
      </div>
      <div className="matrix-actions">
        <button type="button" className="outline" disabled={saving || pendingEntries.length === 0} onClick={() => { setDraft({}); setError(''); setNotice(''); }}>
          {t('Reset unsaved', '重設未儲存')}
        </button>
        <button type="button" disabled={saving || pendingEntries.length === 0} onClick={() => void saveAll()}>
          {saving
            ? t('Saving…', '儲存中…')
            : pendingEntries.length > 0
              ? t(`Save attendance (${pendingEntries.length})`, `儲存點名 (${pendingEntries.length})`)
              : t('Save attendance', '儲存點名')}
        </button>
      </div>
    </div>

    <div className="matrix-summary" role="status">
      <span className="tag matrix-pill-present">✓ {t('Present', '出席')} {totalPresent}</span>
      <span className="tag matrix-pill-absent">✕ {t('Absent', '缺席')} {totalAbsent}</span>
      {totalIll > 0 && <span className="tag matrix-pill-ill">{t('Ill', '病假')} {totalIll}</span>}
      <span className="tag matrix-pill-open">○ {t('Open', '未點名')} {totalOpen}</span>
      {pendingEntries.length > 0 && <span className="tag">{t(`${pendingEntries.length} unsaved`, `${pendingEntries.length} 項未儲存`)}</span>}
    </div>

    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="success">{notice}</p>}

    <div className="matrix-table-wrap">
      <table className="matrix-table">
        <thead>
          <tr>
            <th scope="col" className="matrix-student-col">{t('Student', '學員')}</th>
            {sessions.map(session => {
              const vacancy = classVacancy(session);
              const day = hkDate(new Date(session.startsAt));
              const time = hkTime(session.startsAt);
              const hasOpen = (session.students ?? []).some(st => !st.attendanceStatus);
              return <th scope="col" key={session.id} className="matrix-session-col">
                <div className="matrix-col-head">
                  <strong>{session.classTypeName}</strong>
                  <span>{day} · {time}</span>
                  <span className="muted">{session.venueName}</span>
                  {vacancy && <span className={`tag tag-vacancy-${vacancy.status}`}>{vacancyLabel(vacancy, t)}</span>}
                  <div className="matrix-col-tools">
                    {hasOpen && <>
                      <button type="button" className="matrix-mini-btn" disabled={saving} aria-label={`${t('Mark all present for', '全部標記出席')} ${session.classTypeName} ${day} ${time}`} onClick={() => markAllInSession(session, 'present')}>
                        {t('All ✓', '全 ✓')}
                      </button>
                      <button type="button" className="matrix-mini-btn" disabled={saving} aria-label={`${t('Reset open for', '全部重設未點名')} ${session.classTypeName} ${day} ${time}`} onClick={() => markAllInSession(session, '')}>
                        {t('Open ○', '全 ○')}
                      </button>
                    </>}
                    <button type="button" className="text-button matrix-roster-btn" onClick={() => onOpenRoster(session.id)}>
                      {t('Roster', '名單')}
                    </button>
                  </div>
                </div>
              </th>;
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const profile: Route = { view: 'students', studentId: row.studentId };
            return <tr key={row.studentId}>
              <th scope="row" className="matrix-student-col">
                <a className="roster-student-link" href={routePath(profile)} onClick={event => follow?.(event, profile)}>
                  {row.studentName}
                </a>
              </th>
              {sessions.map(session => {
                const student = row.byClass.get(session.id);
                if (!student) {
                  return <td key={session.id} className="matrix-empty-cell" aria-label={t('Not booked', '未報名')}>—</td>;
                }
                const saved = student.attendanceStatus;
                const value = currentValue(session.id, student);
                const day = hkDate(new Date(session.startsAt));
                const time = hkTime(session.startsAt);
                const cellLabel = `${row.studentName} ${session.classTypeName} ${day} ${time}`;
                return <td key={session.id} className={`matrix-cell matrix-cell-${value || 'open'}`}>
                  <div className="matrix-cell-inner">
                    <span className={`tag matrix-kind-tag ${student.isMakeup ? 'tag-makeup' : 'tag-regular'}`}>
                      {student.isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}
                    </span>
                    {saved ? (
                      <span className={`matrix-saved-badge matrix-pill-${saved}`}>
                        {saved === 'present' ? `✓ ${t('Present', '出席')}` : saved === 'absent' ? `✕ ${t('Absent', '缺席')}` : t('Ill', '病假')}
                      </span>
                    ) : (
                      <>
                        <div className="matrix-tri-group" role="group" aria-label={`${t('Attendance choice for', '出席選擇')} ${cellLabel}`}>
                          <button
                            type="button"
                            className={`matrix-mark-btn matrix-mark-tick${value === 'present' ? ' active' : ''}`}
                            aria-pressed={value === 'present'}
                            aria-label={`${t('Tick present', '勾選出席')} ${cellLabel}`}
                            disabled={saving}
                            onClick={() => setCell(session.id, student.bookingId, 'present')}
                          >✓</button>
                          <button
                            type="button"
                            className={`matrix-mark-btn matrix-mark-cross${value === 'absent' ? ' active' : ''}`}
                            aria-pressed={value === 'absent'}
                            aria-label={`${t('Cross absent', '標記缺席')} ${cellLabel}`}
                            disabled={saving}
                            onClick={() => setCell(session.id, student.bookingId, 'absent')}
                          >✕</button>
                          <button
                            type="button"
                            className={`matrix-mark-btn matrix-mark-open${value === '' ? ' active' : ''}`}
                            aria-pressed={value === ''}
                            aria-label={`${t('Open unmarked', '設為未點名')} ${cellLabel}`}
                            disabled={saving}
                            onClick={() => setCell(session.id, student.bookingId, '')}
                          >○</button>
                        </div>
                        <select
                          className="matrix-select"
                          aria-label={`${t('Attendance status for', '出席狀態')} ${cellLabel}`}
                          value={value}
                          disabled={saving}
                          onChange={event => setCell(session.id, student.bookingId, event.target.value as Selection)}
                        >
                          <option value="">{t('○ Open', '○ 未點名')}</option>
                          <option value="present">{t('✓ Present', '✓ 出席')}</option>
                          <option value="absent">{t('✕ Absent', '✕ 缺席')}</option>
                          <option value="ill">{t('Ill', '病假')}</option>
                        </select>
                      </>
                    )}
                  </div>
                </td>;
              })}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}
