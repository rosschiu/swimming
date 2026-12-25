import { useEffect, useState } from 'react';
import type { components } from './generated/api';
import { NoteMediaList } from './NoteMedia';
import { isAborted, useProtectedRequest, type ProtectedProps } from './useProtectedRequest';

type Milestone = components['schemas']['StudentMilestone'];
type ProgressNote = components['schemas']['ProgressNote'];
type HomeSummary = components['schemas']['Home'];

type Props = Pick<ProtectedProps, 'expired' | 't'> & {
  studentId: string;
  studentName: string;
  studentLevel: string;
};

export default function StudentProgressOverview({ studentId, studentName, studentLevel, expired, t }: Props) {
  const api = useProtectedRequest(expired);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [notes, setNotes] = useState<ProgressNote[]>([]);
  const [cycle, setCycle] = useState<{ total: number; completed: number; remaining: number; makeupLeft: number; expiresOn?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      try {
        const [ms, pn, home] = await Promise.all([
          api<{ items: Milestone[] }>(`/students/${encodeURIComponent(studentId)}/milestones`).catch(() => ({ items: [] as Milestone[] })),
          api<{ items: ProgressNote[] }>(`/students/${encodeURIComponent(studentId)}/progress-notes`).catch(() => ({ items: [] as ProgressNote[] })),
          api<HomeSummary>('/home').catch(() => null),
        ]);
        if (!alive) return;
        setMilestones(ms.items ?? []);
        setNotes(pn.items ?? []);
        const match = home?.students?.find(st => st.id === studentId);
        const activePack = match?.credits?.activePackages?.[0];
        if (activePack && activePack.credits > 0) {
          const completed = Math.max(0, activePack.credits - activePack.remaining);
          setCycle({
            total: activePack.credits,
            completed,
            remaining: activePack.remaining,
            makeupLeft: activePack.makeupLeft,
            expiresOn: activePack.expiresOn,
          });
        } else {
          setCycle(null);
        }
      } catch (e) {
        if (!isAborted(e) && alive) setCycle(null);
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, [api, studentId]);

  if (loading) return <p role="status">{t('Loading progress overview…', '正在載入進度總覽…')}</p>;

  const achieved = milestones.filter(item => item.current?.state === 'achieved');
  const inProgress = milestones.filter(item => item.current?.state !== 'achieved' && item.skill.active);
  const mediaEntries = notes.flatMap(note =>
    (note.media ?? []).map(media => ({ note, media }))
  );
  const feedbackNotes = notes.filter(note => note.body.trim().length > 0);
  const cyclePercent = cycle && cycle.total > 0 ? Math.min(100, Math.round((cycle.completed / cycle.total) * 100)) : 0;

  return (
    <div className="progress-dashboard">
      {/* Teaching Cycle Progress Bar */}
      <section className="home-card progress-cycle-card" aria-labelledby="cycle-progress-heading">
        <div className="week-detail-bar">
          <div>
            <p className="eyebrow">{t('CURRENT TEACHING CYCLE', '今期課程進度')}</p>
            <h3 id="cycle-progress-heading">{studentName} · {studentLevel}</h3>
          </div>
          {cycle && <span className="count-pill">{t(`${cycle.completed} / ${cycle.total} classes`, `已完成 ${cycle.completed} / ${cycle.total} 堂`)}</span>}
        </div>
        {cycle ? (
          <>
            <div className="cycle-bar-track" role="progressbar" aria-valuenow={cycle.completed} aria-valuemin={0} aria-valuemax={cycle.total} aria-label={t('Classes achieved in this cycle', '今期已完成堂數')}>
              <div className="cycle-bar-fill" style={{ width: `${cyclePercent}%` }} />
            </div>
            <p className="muted cycle-meta">
              {t(`${cyclePercent}% achieved · ${cycle.remaining} remaining · ${cycle.makeupLeft} makeups left`, `進度 ${cyclePercent}% · 尚餘 ${cycle.remaining} 堂 · 可調堂 ${cycle.makeupLeft} 次`)}
              {cycle.expiresOn ? ` · ${t('Expires', '到期')} ${cycle.expiresOn}` : ''}
            </p>
          </>
        ) : (
          <p className="muted">{t('No active lesson cycle package yet. Subscribe to a package to track cycle progress.', '暫未有進行中的課程套票。訂閱套票後即可追蹤今期進度。')}</p>
        )}
      </section>

      {/* Earned Techniques Badges */}
      <section className="home-card" aria-labelledby="earned-techniques-heading">
        <div className="week-detail-bar">
          <div>
            <p className="eyebrow">{t('TECHNIQUES EARNED', '已掌握泳術')}</p>
            <h3 id="earned-techniques-heading">{t('Earned Milestones & Skills', '已獲得技能徽章')}</h3>
          </div>
          <span className="tag tag-vacancy-open">{t(`${achieved.length} earned`, `已獲得 ${achieved.length} 項`)}</span>
        </div>
        {achieved.length > 0 ? (
          <div className="technique-grid">
            {achieved.map(item => (
              <div className="technique-badge" key={item.skill.id}>
                <span className="technique-medal" aria-hidden="true">★</span>
                <strong>{item.skill.name}</strong>
                {item.current?.recordedAt && (
                  <span className="muted">{new Date(item.current.recordedAt).toLocaleDateString(t('en-GB', 'zh-HK'), { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'short' })}</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">{t('Techniques achieved (such as 踏水, 游泳入門) will appear here once recorded by your coach.', '教練記錄達標後，已掌握的泳術（例如：踏水、游泳入門）會在此以徽章顯示。')}</p>
        )}
        {inProgress.length > 0 && (
          <div className="technique-next">
            <span className="muted">{t('Next skills:', '下階段目標：')}</span>
            {inProgress.slice(0, 4).map(item => (
              <span className="tag" key={item.skill.id}>{item.skill.name}</span>
            ))}
          </div>
        )}
      </section>

      {/* Coach Uploaded Videos & Media */}
      <section className="home-card" aria-labelledby="coach-videos-heading">
        <p className="eyebrow">{t('COACH VIDEOS & MEDIA', '教練教學影片')}</p>
        <h3 id="coach-videos-heading">{t('Uploaded Technique Videos & Photos', '相關訓練影片及相片')}</h3>
        {mediaEntries.length > 0 ? (
          <div className="coach-media-gallery">
            {mediaEntries.map(({ note, media }) => (
              <div className="coach-media-card" key={media.id}>
                <NoteMediaList media={[media]} t={t} />
                <p className="muted coach-media-caption">
                  {note.authorName} · {new Date(note.createdAt).toLocaleDateString(t('en-GB', 'zh-HK'), { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">{t('Technique videos or photos uploaded by your coach will appear here.', '教練上載的動作示範影片或相片會顯示於此。')}</p>
        )}
      </section>

      {/* Coach Comments & Feedback Box */}
      <section className="home-card coach-feedback-box" aria-labelledby="coach-feedback-heading">
        <p className="eyebrow">{t('COACH FEEDBACK', '教練評語及建議')}</p>
        <h3 id="coach-feedback-heading">{t('Comments from Your Coach', '教練課堂評語')}</h3>
        {feedbackNotes.length > 0 ? (
          <div className="feedback-list">
            {feedbackNotes.slice(0, 3).map(note => (
              <blockquote className="feedback-item" key={note.id}>
                <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.body}</p>
                <footer>
                  — <strong>{note.authorName}</strong> · <time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleDateString(t('en-GB', 'zh-HK'), { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'short', year: 'numeric' })}</time>
                </footer>
              </blockquote>
            ))}
          </div>
        ) : (
          <p className="muted">{t('No coach comments shared yet. Feedback after lessons will appear in this box.', '暫未有教練評語。課堂後的建議及鼓勵會顯示於此方框。')}</p>
        )}
      </section>
    </div>
  );
}
