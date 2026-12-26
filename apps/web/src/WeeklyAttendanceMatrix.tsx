import { useState, type MouseEvent } from 'react';
import { APIError } from './api';
import { routePath, type Route } from './navigation';
import { classVacancy, hkDate, hkTime, vacancyLabel, type ClassSession, type ClassStudent } from './scheduling';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Outcome = 'present' | 'absent' | 'ill';
type Selection = '' | Outcome;
export type AttendanceMatrixUpdate = { classId: string; bookingId: string; status: Outcome };

export default function WeeklyAttendanceMatrix({ classes, selectedClassId, onSelectClass, csrfToken, expired, t, follow, onOpenRoster, onSaved }: ProtectedProps & {
  classes: ClassSession[];
  selectedClassId: string;
  onSelectClass: (classId: string) => void;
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
  const selectedSession = sessions.find(session => session.id === selectedClassId);

  const cellKey = (classId: string, bookingId: string) => `${classId}:${bookingId}`;
  const currentValue = (classId: string, student: ClassStudent): Selection =>
    student.attendanceStatus ?? draft[cellKey(classId, student.bookingId)] ?? '';

  function selectClass(classId: string) {
    setError('');
    setNotice('');
    onSelectClass(classId);
  }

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

  function resetSelectedClassDraft(session: ClassSession) {
    setDraft(previous => {
      const next = { ...previous };
      for (const student of session.students ?? []) {
        delete next[cellKey(session.id, student.bookingId)];
      }
      return next;
    });
    setError('');
    setNotice('');
  }

  const selectedStudents = selectedSession
    ? [...(selectedSession.students ?? [])].sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId.localeCompare(b.studentId))
    : [];

  const pendingEntries: Array<{ classId: string; bookingId: string; studentName: string; status: Outcome }> = [];
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalIll = 0;
  let totalOpen = 0;

  if (selectedSession) {
    for (const student of selectedStudents) {
      const value = currentValue(selectedSession.id, student);
      if (value === 'present') totalPresent++;
      else if (value === 'absent') totalAbsent++;
      else if (value === 'ill') totalIll++;
      else totalOpen++;
      if (!student.attendanceStatus && value) {
        pendingEntries.push({ classId: selectedSession.id, bookingId: student.bookingId, studentName: student.studentName, status: value });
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

  const selectedVacancy = selectedSession ? classVacancy(selectedSession) : undefined;
  const selectedDay = selectedSession ? hkDate(new Date(selectedSession.startsAt)) : '';
  const selectedTime = selectedSession ? `${hkTime(selectedSession.startsAt)}–${hkTime(selectedSession.endsAt)}` : '';
  const selectedHasOpen = selectedStudents.some(student => !student.attendanceStatus);

  return <section className="panel section-gap weekly-attendance-matrix" aria-label={t('Attendance matrix table', '出席點名表')}>
    <div className="attendance-class-picker" aria-label={t('Select class for attendance', '選擇點名課堂')}>
      <div className="attendance-picker-head">
        <div>
          <h2>{t('Take attendance', '課堂點名')}</h2>
          <p className="muted">{t('Select a specific class first, then mark each student’s attendance.', '請先選擇指定課堂，再為學員進行點名。')}</p>
        </div>
      </div>
      <label htmlFor="attendance-class-select">{t('Class to mark', '選擇課堂')}</label>
      <select
        id="attendance-class-select"
        value={selectedSession ? selectedSession.id : ''}
        onChange={event => selectClass(event.target.value)}
      >
        <option value="">{t('— Select a class —', '— 請選擇課堂 —')}</option>
        {sessions.map(session => {
          const day = hkDate(new Date(session.startsAt));
          const time = `${hkTime(session.startsAt)}–${hkTime(session.endsAt)}`;
          const booked = session.students?.length ?? session.reserved ?? 0;
          const unmarked = (session.students ?? []).filter(st => !st.attendanceStatus).length;
          return <option key={session.id} value={session.id}>
            {`${day} ${time} · ${session.classTypeName} (${session.venueName}) · ${t(`${booked} booked`, `${booked} 人`)}${unmarked > 0 ? ` · ${t(`${unmarked} open`, `${unmarked} 未點名`)}` : ''}`}
          </option>;
        })}
      </select>
    </div>

    {!selectedSession ? <div className="attendance-select-grid" role="list" aria-label={t('Available classes for attendance', '可點名課堂列表')}>
      {sessions.map(session => {
        const day = hkDate(new Date(session.startsAt));
        const time = `${hkTime(session.startsAt)}–${hkTime(session.endsAt)}`;
        const booked = session.students?.length ?? session.reserved ?? 0;
        const unmarked = (session.students ?? []).filter(st => !st.attendanceStatus).length;
        const vacancy = classVacancy(session);
        return <button
          key={session.id}
          type="button"
          role="listitem"
          className="attendance-class-card"
          onClick={() => selectClass(session.id)}
        >
          <span className="attendance-class-when"><strong>{day}</strong><span>{time}</span></span>
          <span className="attendance-class-meta">
            <strong>{session.classTypeName}</strong>
            <span className="muted">{session.venueName} · {session.level}</span>
          </span>
          <span className="attendance-class-badges">
            <span className="count-pill">{t(`${booked} booked`, `${booked} 人`)}</span>
            {unmarked > 0 && <span className="chip">{t(`${unmarked} open`, `${unmarked} 待點名`)}</span>}
            {vacancy && <span className={`tag tag-vacancy-${vacancy.status}`}>{vacancyLabel(vacancy, t)}</span>}
          </span>
        </button>;
      })}
    </div> : <>
      <div className="matrix-toolbar attendance-selected-bar">
        <div>
          <h3>{selectedSession.classTypeName}</h3>
          <p className="muted">{selectedDay} · {selectedTime} · {selectedSession.venueName} · {selectedSession.coachName}</p>
          <div className="matrix-col-tools attendance-selected-tools">
            {selectedVacancy && <span className={`tag tag-vacancy-${selectedVacancy.status}`}>{vacancyLabel(selectedVacancy, t)}</span>}
            {selectedHasOpen && <>
              <button type="button" className="matrix-mini-btn" disabled={saving} aria-label={`${t('Mark all present for', '全部標記出席')} ${selectedSession.classTypeName} ${selectedDay} ${hkTime(selectedSession.startsAt)}`} onClick={() => markAllInSession(selectedSession, 'present')}>
                {t('All ✓', '全 ✓')}
              </button>
              <button type="button" className="matrix-mini-btn" disabled={saving} aria-label={`${t('Reset open for', '全部重設未點名')} ${selectedSession.classTypeName} ${selectedDay} ${hkTime(selectedSession.startsAt)}`} onClick={() => markAllInSession(selectedSession, '')}>
                {t('Open ○', '全 ○')}
              </button>
            </>}
            <button type="button" className="text-button matrix-roster-btn" onClick={() => onOpenRoster(selectedSession.id)}>
              {t('View roster', '查看名單')}
            </button>
          </div>
        </div>
        <div className="matrix-actions">
          <button type="button" className="outline" disabled={saving || pendingEntries.length === 0} onClick={() => resetSelectedClassDraft(selectedSession)}>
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

      {selectedStudents.length === 0 ? (
        <p className="panel empty section-gap">{t('No reserved students in this class yet.', '此課堂暫無已報名學員。')}</p>
      ) : <>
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
          <table className="matrix-table attendance-sheet-table">
            <thead>
              <tr>
                <th scope="col" className="matrix-student-col">{t('Student', '學員')}</th>
                <th scope="col">{t('Attendance', '出席狀態')}</th>
              </tr>
            </thead>
            <tbody>
              {selectedStudents.map(student => {
                const profile: Route = { view: 'students', studentId: student.studentId };
                const saved = student.attendanceStatus;
                const value = currentValue(selectedSession.id, student);
                const cellLabel = `${student.studentName} ${selectedSession.classTypeName} ${selectedDay} ${hkTime(selectedSession.startsAt)}`;
                return <tr key={student.bookingId}>
                  <th scope="row" className="matrix-student-col">
                    <div className="attendance-student-cell">
                      {follow ? (
                        <a className="roster-student-link" href={routePath(profile)} onClick={event => follow(event, profile)}>
                          {student.studentName}
                        </a>
                      ) : <span>{student.studentName}</span>}
                      <span className={`tag matrix-kind-tag ${student.isMakeup ? 'tag-makeup' : 'tag-regular'}`}>
                        {student.isMakeup ? t('Make-up', '補堂') : t('Regular', '原班')}
                      </span>
                    </div>
                  </th>
                  <td className={`matrix-cell matrix-cell-${value || 'open'}`}>
                    <div className="matrix-cell-inner attendance-controls-inline">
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
                              onClick={() => setCell(selectedSession.id, student.bookingId, 'present')}
                            >✓</button>
                            <button
                              type="button"
                              className={`matrix-mark-btn matrix-mark-cross${value === 'absent' ? ' active' : ''}`}
                              aria-pressed={value === 'absent'}
                              aria-label={`${t('Cross absent', '標記缺席')} ${cellLabel}`}
                              disabled={saving}
                              onClick={() => setCell(selectedSession.id, student.bookingId, 'absent')}
                            >✕</button>
                            <button
                              type="button"
                              className={`matrix-mark-btn matrix-mark-open${value === '' ? ' active' : ''}`}
                              aria-pressed={value === ''}
                              aria-label={`${t('Open unmarked', '設為未點名')} ${cellLabel}`}
                              disabled={saving}
                              onClick={() => setCell(selectedSession.id, student.bookingId, '')}
                            >○</button>
                          </div>
                          <select
                            className="matrix-select"
                            aria-label={`${t('Attendance status for', '出席狀態')} ${cellLabel}`}
                            value={value}
                            disabled={saving}
                            onChange={event => setCell(selectedSession.id, student.bookingId, event.target.value as Selection)}
                          >
                            <option value="">{t('○ Open', '○ 未點名')}</option>
                            <option value="present">{t('✓ Present', '✓ 出席')}</option>
                            <option value="absent">{t('✕ Absent', '✕ 缺席')}</option>
                            <option value="ill">{t('Ill', '病假')}</option>
                          </select>
                        </>
                      )}
                    </div>
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </>}
    </>}
  </section>;
}
