import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import AccountAccess, { readAccessLink } from './AccountAccess';
import Availability from './Availability';
import Schedule from './Schedule';
import SchoolSetup from './SchoolSetup';
import UserManagement from './UserManagement';
import Relationships from './Relationships';
import AuditViewer from './AuditViewer';
import ProgressNotes from './ProgressNotes';
import Notifications from './Notifications';
import NotificationDeliveries from './NotificationDeliveries';
import Packages from './Packages';
import CreditHistory from './CreditHistory';
import StudentMilestones from './StudentMilestones';
import LessonChanges, { LessonChangeDetail } from './LessonChanges';
import MissingAttendance, { RosterPage } from './MissingAttendance';
import StudentBookings from './StudentBookings';
import BookingDetail from './BookingDetail';
import Announcements from './Announcements';
import Home from './Home';
import BrandLogo from './BrandLogo';
import Resources from './Resources';
import EmailPreferences from './EmailPreferences';
import ChangePassword from './ChangePassword';
import StudentProgressOverview from './StudentProgressOverview';
import RefreshButton from './RefreshButton';
import Navigation, { useCompactLayout } from './Navigation';
import ProfileSections from './ProfileSections';
import { APIError, request, type Session, type Student } from './api';
import { canView, isLocalNavigation, parseRoute, routePath, type Route, type View } from './navigation';

const demoRoles = [
  ['admin', 'Administrator', '管理員'],
  ['coach', 'Coach', '教練'],
  ['parent', 'Guardian', '監護人'],
  ['student', 'Student', '學員'],
] as const;

export default function App() {
  const [language, setLanguage] = useState<'en' | 'zh'>(() => window.localStorage.getItem('language') === 'zh' ? 'zh' : 'en');
  const t = (en: string, zh: string) => language === 'en' ? en : zh;
  const hostname = window.location.hostname;
  const showDemoAccounts = hostname === 'swimmer.bsoltest.com' ||
    (hostname === 'localhost' && import.meta.env.DEV && import.meta.env.VITE_TEST_DEMO_LOGIN === 'true');
  const generation = useRef(0);
  const profileGeneration = useRef(0);
  const routeGeneration = useRef(0);
  const directoryGeneration = useRef(0);
  const main = useRef<HTMLElement>(null);
  const compact = useCompactLayout();
  const focusDestination = useRef(false);
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [startupError, setStartupError] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<Student | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [birthYearMonth, setBirthYearMonth] = useState('');
  const [gender, setGender] = useState('');
  const [query, setQuery] = useState('');
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname, window.location.search));
  const view = route.view;
  const studentId = route.view === 'students' && !route.bookingId ? route.studentId : undefined;
  const [profileState, setProfileState] = useState<'loading' | 'unavailable' | 'error' | null>(studentId ? 'loading' : null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bookingRevision, setBookingRevision] = useState(0);
  const [childrenSection, setChildrenSection] = useState<'children' | 'packages'>('children');
  function changeRoute(next: Route) {
    routeGeneration.current++; profileGeneration.current++; directoryGeneration.current++;
    setRoute(next); setSelected(null); setEditing(false); setName(''); setLevel(''); setMobile(''); setEmail(''); setBirthYearMonth(''); setGender('');
    setError(''); setNotice(''); setBusy(false); setLoading(false); setLoadError(false);
    setProfileState(next.view === 'students' && next.studentId ? 'loading' : null);
    if (next.view === 'students' && !next.studentId) setChildrenSection('children');
    focusDestination.current = true;
  }
  function navigate(next: Route) {
    window.history.pushState(null, '', routePath(next));
    changeRoute(next);
  }
  function follow(event: MouseEvent<HTMLAnchorElement>, next: Route) {
    if (!isLocalNavigation(event)) return;
    event.preventDefault(); navigate(next);
  }
  useEffect(() => {
    const restore = () => { setAccessLink(readAccessLink()); setForgot(false); changeRoute(parseRoute(window.location.pathname, window.location.search)); };
    window.addEventListener('popstate', restore); return () => window.removeEventListener('popstate', restore);
  }, []);
  const [accessLink, setAccessLink] = useState(readAccessLink);
  const [forgot, setForgot] = useState(false);
  useEffect(() => { if (accessLink) window.history.replaceState(null, '', window.location.pathname); }, [accessLink]);
  function backToLogin() {
    if (accessLink) { window.history.replaceState(null, '', '/'); changeRoute(parseRoute('/')); }
    setAccessLink(null); setForgot(false); clearSession();
  }


  function clearSession() {
    generation.current++; profileGeneration.current++; directoryGeneration.current++;
    setSession(null); setStudents([]); setSelected(null); setEditing(false);
    setName(''); setLevel(''); setMobile(''); setEmail(''); setBirthYearMonth(''); setGender(''); setQuery(''); setProfileState(studentId ? 'loading' : null); setUnreadCount(0); setNotice(''); setError('');
    setBusy(false); setLoading(false); setLoadError(false); setChecking(false); setStartupError(false);
  }
  function expired(e: unknown) {
    if (e instanceof APIError && e.status === 401) { clearSession(); return true; }
    return false;
  }
  useEffect(() => { document.documentElement.lang = language === 'zh' ? 'zh-Hant-HK' : 'en'; window.localStorage.setItem('language', language); }, [language]);
  async function checkSession() {
    const current = generation.current;
    setChecking(true); setStartupError(false);
    try { const restored = await request<Session>('/auth/me'); if (current === generation.current) setSession(restored); }
    catch (e) { if (current === generation.current && !(e instanceof APIError && e.status === 401)) setStartupError(true); }
    finally { if (current === generation.current) setChecking(false); }
  }
  useEffect(() => { void checkSession(); }, []);
  async function loadStudents() {
    const current = generation.current;
    const directoryRequest = ++directoryGeneration.current;
    const relevant = () => current === generation.current && directoryRequest === directoryGeneration.current;
    setLoading(true); setLoadError(false);
    try { const result = await request<{ items: Student[] }>('/students'); if (relevant()) setStudents(result.items); }
    catch (e) { if (relevant() && !expired(e)) setLoadError(true); }
    finally { if (relevant()) setLoading(false); }
  }
  useEffect(() => {
    if (!session || accessLink || forgot) return;
    const currentRole = session.user.role;
    const isStaff = currentRole === 'coach' || currentRole === 'admin' || currentRole === 'tier1_admin';
    if ((isStaff && window.location.pathname === '/') || (currentRole === 'coach' && route.view === 'home')) {
      window.history.replaceState(null, '', '/schedule');
      setRoute({ view: 'schedule' });
    }
  }, [session?.user.role, accessLink, forgot, route.view]);
  useEffect(() => { if (session && !accessLink && !forgot && canView(route, session.user.role, Boolean(session.user.role === 'student' && session.user.selfManaged)) && (view === 'accounts' || route.view === 'students' && !route.studentId)) void loadStudents(); }, [session, route, accessLink, forgot]);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); clearSession(); setBusy(true);
    const current = generation.current;
    const data = new FormData(e.currentTarget);
    try {
      const restored = await request<Session>('/auth/login', { method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) });
      if (current === generation.current) {
        const nextRole = restored.user.role;
        const nextSelfManaged = Boolean(nextRole === 'student' && restored.user.selfManaged);
        const isStaff = nextRole === 'coach' || nextRole === 'admin' || nextRole === 'tier1_admin';
        const defaultRoute: Route = isStaff ? { view: 'schedule' } : { view: 'home' };
        if (window.location.pathname === '/' || (nextRole === 'coach' && route.view === 'home') || !canView(route, nextRole, nextSelfManaged)) {
          window.history.replaceState(null, '', routePath(defaultRoute));
          setRoute(defaultRoute);
        }
        setSession(restored); setNotice(''); focusDestination.current = true;
      }
    }
    catch { if (current === generation.current) setError(t('Unable to sign in. Check your email and password, then try again.', '無法登入。請檢查電郵及密碼後再試。')); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function logout() {
    const current = generation.current;
    setBusy(true); setError('');
    try { await request('/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': session!.csrfToken } }); if (current === generation.current) clearSession(); }
    catch (e) { if (current !== generation.current || expired(e)) return; setError(t('Sign out failed. Please try again.', '登出失敗，請再試。')); }
    finally { if (current === generation.current) setBusy(false); }
  }
  function openStudent(student: Pick<Student, 'id'>) { navigate({ view: 'students', studentId: student.id }); }
  async function loadProfile(id: string) {
    const current = generation.current;
    const routeRequest = routeGeneration.current;
    const profileRequest = ++profileGeneration.current;
    const relevant = () => current === generation.current && routeRequest === routeGeneration.current && profileRequest === profileGeneration.current;
    setSelected(null); setProfileState('loading'); setError('');
    try {
      const profile = await request<Student>(`/students/${encodeURIComponent(id)}`);
      if (relevant()) { setSelected(profile); setProfileState(null); }
    } catch (e) {
      if (!relevant() || expired(e)) return;
      setProfileState(e instanceof APIError && (e.status === 403 || e.status === 404) ? 'unavailable' : 'error');
    }
  }
  useEffect(() => {
    if (session && !accessLink && !forgot && studentId && canView(route, session.user.role, Boolean(session.user.role === 'student' && session.user.selfManaged))) void loadProfile(studentId);
  }, [session, route, accessLink, forgot]);
  useEffect(() => {
    if (focusDestination.current && !checking) { main.current?.focus(); focusDestination.current = false; }
  });
  function edit(student: Student | null) { profileGeneration.current++; setSelected(student); setName(student?.name || ''); setLevel(student?.level || ''); setMobile(student?.mobile || ''); setEmail(student?.email || ''); setBirthYearMonth(student?.birthYearMonth || ''); setGender(student?.gender || ''); setEditing(true); setError(''); setNotice(''); }
  async function save(e: FormEvent) {
    const current = generation.current;
    const routeRequest = routeGeneration.current;
    const profileRequest = ++profileGeneration.current;
    const relevant = () => current === generation.current && routeRequest === routeGeneration.current && profileRequest === profileGeneration.current;
    e.preventDefault(); setError('');
    if (!name.trim() || !level.trim()) { setError(t('Enter a name and swimming level.', '請填寫姓名及游泳程度。')); return; }
    setBusy(true);
    try {
      const saved = await request<Student>(selected ? `/students/${encodeURIComponent(selected.id)}` : '/students', { method: selected ? 'PATCH' : 'POST', headers: { 'X-CSRF-Token': session!.csrfToken }, body: JSON.stringify({ name: name.trim(), level: level.trim(), mobile: mobile.trim(), email: email.trim(), birthYearMonth: birthYearMonth.trim(), gender: gender.trim(), ...(selected ? { version: selected.version } : {}) }) });
      if (!relevant()) return;
      if (!selected) navigate({ view: 'students', studentId: saved.id });
      else { setSelected(saved); setEditing(false); setBusy(false); }
      setNotice(t('Student record saved.', '已儲存學員資料。'));
    } catch (e) { if (!relevant() || expired(e)) return; setError(e instanceof APIError && e.status === 409 ? t('Someone updated this record. Cancel and reopen the profile to load the latest version before saving.', '此資料已被更新。請取消並重新開啟資料，載入最新版本後再儲存。') : e instanceof APIError && e.status === 422 ? e.message : t('Could not save. Your entries are preserved; please try again.', '未能儲存。已保留輸入內容，請再試。')); }
    finally { if (relevant()) setBusy(false); }
  }
  useEffect(() => {
    if (view === 'notifications' || !session || accessLink || forgot || !canView(route, session.user.role, Boolean(session.user.role === 'student' && session.user.selfManaged)) || (session.user.role !== 'parent' && session.user.role !== 'student' && session.user.role !== 'coach')) return;
    const controller = new AbortController();
    const current = generation.current;
    request<{ unreadCount: number }>('/notifications?limit=1', { signal: controller.signal }).then(result => { if (!controller.signal.aborted && current === generation.current) setUnreadCount(result.unreadCount); }).catch(e => { if (!controller.signal.aborted && current === generation.current) expired(e); });
    return () => controller.abort();
  }, [session, route, accessLink, forgot, bookingRevision]);
  const role = session?.user.role;
  const selfManaged = Boolean(role === 'student' && session?.user.selfManaged);
  const isAdmin = role === 'admin' || role === 'tier1_admin';
  const roles = { admin: t('Super Administrator', '超級管理員'), tier1_admin: t('Tier 1 Administrator', '一級管理員'), parent: t('Parent', '家長'), coach: t('Coach', '教練'), student: selfManaged ? t('Adult Student', '自主學員') : t('Student', '學員') };
  const allowed = !!session && canView(route, session.user.role, selfManaged);
  function navLink(destination: View, label: string) {
    const next: Route = { view: destination };
    return <a href={routePath(next)} className={view === destination ? 'nav-active' : 'nav-item'} aria-current={view === destination ? 'page' : undefined} onClick={event => follow(event, next)}>{label}</a>;
  }
  const navigation = session && <Navigation role={session.user.role} selfManaged={selfManaged} name={session.user.name} roleLabel={roles[session.user.role]} unread={unreadCount} view={route.view} compact={compact} busy={busy} t={t} follow={follow} onLanguage={() => setLanguage(language === 'en' ? 'zh' : 'en')} onSignOut={logout}/>;
  const genderLabels: Record<string, string> = { male: t('Male', '男'), female: t('Female', '女'), other: t('Other', '其他'), prefer_not_to_say: t('Prefer not to say', '不願透露') };
  const visible = students.filter(s => `${s.name} ${s.level} ${s.mobile ?? ''} ${s.email ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const activeStudent = selected ?? (role === 'student' && !studentId && !editing && students.length > 0 ? students[0] : null);
  const isSelfStudent = role === 'student' && !studentId;
  return <div className="app"><a className="skip" href="#main" onClick={event => { if (isLocalNavigation(event)) { event.preventDefault(); main.current?.focus(); } }}>{t('Skip to content', '跳至內容')}</a><header className="topbar"><BrandLogo editable={role === 'admin'} csrfToken={session?.csrfToken} expired={expired} t={t}/>{(!session || !compact) && <div className="header-actions"><button className="text-button" onClick={() => setLanguage(language === 'en' ? 'zh' : 'en')}>{t('繁體中文', 'English')}</button>{session && <button className="outline" onClick={logout} disabled={busy}>{t('Sign out', '登出')}</button>}</div>}</header>
    <div className="app-content">
      {!session || accessLink || forgot || checking || startupError ? <main id="main" ref={main} tabIndex={-1}>{accessLink || forgot ? <AccountAccess link={accessLink} t={t} onBack={backToLogin}/> : checking ? <p role="status" className="loading">{t('Checking your session…', '正在檢查登入狀態…')}</p> : startupError ? <section className="login-card"><h1>{t('Unable to connect', '未能連線')}</h1><p>{t('We could not check your session. Please try again.', '未能檢查登入狀態，請再試。')}</p><button onClick={checkSession}>{t('Retry', '重試')}</button></section> : <div className="login-layout"><section className="welcome"><p className="eyebrow">SWIMCOACH PRO</p><h1>{t('A clear view of every swimmer.', '掌握每位學員的成長。')}</h1><p>{t('Your swimming school, connected. Sign in to access the student records assigned to you.', '連繫你的游泳學校。登入以查看獲授權的學員資料。')}</p><div className="water-lines" aria-hidden="true">≈<br/>≈<br/>≈</div></section><section className="login-card"><p className="eyebrow">{t('WELCOME BACK', '歡迎回來')}</p><h2>{t('Sign in', '登入')}</h2><p className="muted">{t('Use the account provided by your school.', '請使用學校提供的帳戶。')}</p><form onSubmit={login}>
        {showDemoAccounts && <details className="demo-accordion">
          <summary>{t('Demo accounts', '示範帳戶')}</summary>
          <fieldset className="demo-accounts">
            <legend className="sr-only">{t('Demo accounts', '示範帳戶')}</legend>
            {demoRoles.map(([role, en, zh]) => <button key={role} type="button" className="outline" disabled={busy} onClick={event => {
              const form = event.currentTarget.form!;
              const email = form.elements.namedItem('email') as HTMLInputElement;
              const password = form.elements.namedItem('password') as HTMLInputElement;
              email.value = `${role}@swim.test`;
              password.value = 'Swim-test-2026!';
              setError('');
              email.focus();
            }}>{t(en, zh)}</button>)}
          </fieldset>
        </details>}
        <label htmlFor="email">{t('Email', '電郵')}</label><input id="email" name="email" type="email" autoComplete="username" required/><label htmlFor="password">{t('Password', '密碼')}</label><input id="password" name="password" type="password" autoComplete="current-password" required/>{error && <p role="alert" className="error">{error}</p>}<button className="full" disabled={busy}>{busy ? t('Signing in…', '登入中…') : t('Sign in', '登入')}</button></form><button className="text-button full" onClick={() => { setForgot(true); setError(''); }}>{t('Forgot password?', '忘記密碼？')}</button></section></div>}</main> : <div className="workspace">{!compact && navigation}<main id="main" ref={main} tabIndex={-1} className="workspace-main">{!allowed ? <section className="panel"><h1>{t('Page unavailable', '無法開啟此頁面')}</h1><p>{t('This page does not exist or is unavailable for your account.', '此頁面不存在，或你的帳戶無法存取。')}</p><a className="text-button" href={role === 'coach' || isAdmin ? '/schedule' : '/home'} onClick={event => follow(event, { view: role === 'coach' || isAdmin ? 'schedule' : 'home' })}>{role === 'coach' || isAdmin ? t('Go to schedule', '返回時間表') : t('Go to classes', '返回課堂')}</a></section> : view === 'home' ? <><Announcements key={'news'+session.user.id} admin={role==='admin'} csrfToken={session.csrfToken} expired={expired} t={t}/><Home key={session.user.id} csrfToken={session.csrfToken} selfManaged={selfManaged} expired={expired} t={t} name={session.user.name} follow={follow}/></> : view === 'resources' ? <Resources key={session.user.id} category={route.resourceCategory} canEdit={isAdmin} csrfToken={session.csrfToken} expired={expired} t={t} onCategoryChange={cat => window.history.replaceState(null, '', routePath({ view: 'resources', resourceCategory: cat }))}/> : view === 'email-preferences' && (role === 'parent' || role === 'student') ? <EmailPreferences key={session.user.id} csrfToken={session.csrfToken} expired={expired} t={t}/> : view === 'change-password' ? <ChangePassword key={session.user.id} name={session.user.name} csrfToken={session.csrfToken} expired={expired} t={t}/> : route.view === 'students' && route.studentId && route.bookingId ? <BookingDetail key={JSON.stringify([session.user.id, route.studentId, route.bookingId])} studentId={route.studentId} bookingId={route.bookingId} expired={expired} t={t} follow={follow}/> : route.view === 'lesson-changes' && route.studentId && route.lessonChangeId ? <LessonChangeDetail key={route.lessonChangeId} studentId={route.studentId} changeId={route.lessonChangeId} standalone coachCsrfToken={role === 'coach' ? session.csrfToken : undefined} expired={expired} t={t}/> : view === 'lesson-changes' && (isAdmin || role === 'coach' || role === 'parent' || selfManaged) ? <LessonChanges key={`${session.user.id}:${route.lessonChangeStatus ?? ''}`} initialPending={route.lessonChangeStatus === 'pending'} follow={follow} role={selfManaged ? 'parent' : role as 'parent' | 'coach' | 'admin' | 'tier1_admin'} csrfToken={session.csrfToken} expired={expired} t={t}/> : view === 'packages' && (isAdmin || role === 'parent' || selfManaged) ? <Packages key={session.user.id} csrfToken={session.csrfToken} selfManaged={selfManaged} expired={expired} t={t} role={session.user.role}/> : view === 'notifications' && (role === 'parent' || role === 'student' || role === 'coach') ? <>{role !== 'coach' && <Announcements key={'inbox-news'+session.user.id} admin={false} csrfToken={session.csrfToken} expired={expired} t={t}/>}<Notifications key={session.user.id} csrfToken={session.csrfToken} expired={expired} t={t} coach={role === 'coach'} onUnreadCount={setUnreadCount} follow={follow}/>{error && <p role="alert" className="error">{error}</p>}</> : view === 'deliveries' && role === 'admin' ? <NotificationDeliveries key={`${session.user.id}:${route.deliveryStatus ?? ''}`} status={route.deliveryStatus} onStatusChange={status => navigate({ view: 'deliveries', deliveryStatus: status || undefined })} csrfToken={session.csrfToken} expired={expired} t={t}/> : view === 'availability' && (isAdmin || role === 'coach') ? <Availability key={session.user.id} csrfToken={session.csrfToken} expired={expired} t={t} role={session.user.role}/> : view === 'missing-attendance' && isAdmin ? <MissingAttendance key={session.user.id} expired={expired} t={t} follow={follow}/> : view === 'schedule' && route.classId ? <RosterPage key={`${session.user.id}:${route.classId}`} classId={route.classId} admin={isAdmin} csrfToken={session.csrfToken} expired={expired} t={t} follow={follow}/> : view === 'schedule' ? <Schedule key={session.user.id} initialTab={route.scheduleTab} initialAttendanceClassId={route.attendanceClassId} csrfToken={session.csrfToken} expired={expired} t={t} role={session.user.role} follow={follow}/> : view === 'setup' && role === 'admin' ? <SchoolSetup key={session.user.id} section={route.setupSection} csrfToken={session.csrfToken} expired={expired} t={t}/> : view === 'accounts' && role === 'admin' ? <UserManagement key={session.user.id} csrfToken={session.csrfToken} expired={expired} t={t} students={students}/> : view === 'audit' && role === 'admin' ? <AuditViewer key={JSON.stringify([session.user.id, route.auditEntityId])} initialEntity={route.auditEntityId} onFilterChange={entity => navigate({ view: 'audit', auditEntityId: entity || undefined })} csrfToken={session.csrfToken} expired={expired} t={t}/> : <><div className={role === 'student' || activeStudent ? 'page-heading page-heading-compact' : 'page-heading'}><div className="heading-with-info-wrap"><div className="heading-with-info"><h1>{t(role === 'parent' ? 'Your swimmers' : role === 'student' ? 'Your profile' : 'Your students', role === 'parent' ? '你的子女' : role === 'student' ? '你的資料' : '你的學員')}</h1><details className="heading-info"><summary aria-label={t('More information', '說明')} title={t('More information', '說明')}><span aria-hidden="true">i</span></summary><p className="muted heading-info-body">{t(role === 'student' ? 'Track your achieved techniques, cycle progress, coach videos, and feedback.' : 'Keep each swimmer’s information up to date.', role === 'student' ? '追蹤已掌握泳術、今期課堂進度、教練影片及評語。' : '掌握每位學員的最新資料。')}</p></details></div></div>{role === 'admin' && !studentId && <button onClick={() => edit(null)} disabled={busy}>{t('Add student', '新增學員')}</button>}</div>{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status" className="success">{notice}</p>}
      {role === 'parent' && !studentId && !editing && <div className="week-tabs" role="tablist" aria-label={t('Children sections', '子女及套票分類')}>
        <button type="button" role="tab" aria-selected={childrenSection === 'children'} aria-pressed={childrenSection === 'children'} onClick={() => setChildrenSection('children')}>{t('Children', '子女名單')}</button>
        <button type="button" role="tab" aria-selected={childrenSection === 'packages'} aria-pressed={childrenSection === 'packages'} onClick={() => setChildrenSection('packages')}>{t('Packages & payments', '套票及付款')}</button>
      </div>}
      {role === 'parent' && !studentId && !editing && childrenSection === 'packages' ? <Packages key={`combined-pkg:${session.user.id}`} csrfToken={session.csrfToken} expired={expired} t={t} role={session.user.role}/> : !editing && studentId && profileState ? <section className="panel">{profileState === 'loading' ? <p role="status">{t('Loading student profile…', '正在載入學員資料…')}</p> : <><h2>{profileState === 'unavailable' ? t('Student profile unavailable', '無法開啟學員資料') : t('Could not load student profile', '未能載入學員資料')}</h2><p>{profileState === 'unavailable' ? t('This student does not exist or is unavailable for your account.', '此學員不存在，或你的帳戶無法存取。') : t('Please try again.', '請再試。')}</p><button className="outline" onClick={() => void loadProfile(studentId)}>{t('Retry', '重試')}</button><a className="text-button" href="/students" onClick={event => follow(event, { view: 'students' })}>{t('Back to directory', '返回名單')}</a></>}</section> : editing ? <section className="panel editor"><h2>{selected ? t('Edit student', '編輯學員') : t('New student', '新增學員')}</h2><form onSubmit={save} className="field-grid"><div><label htmlFor="student-name">{t('Student name', '學員姓名')}</label><input id="student-name" value={name} onChange={e => setName(e.target.value)} required maxLength={100}/></div><div><label htmlFor="student-level">{t('Swimming level', '游泳程度')}</label><input id="student-level" value={level} onChange={e => setLevel(e.target.value)} required maxLength={100}/></div><div><label htmlFor="student-mobile">{t('Mobile', '手機號碼')}</label><input id="student-mobile" type="tel" value={mobile} onChange={e => setMobile(e.target.value)} placeholder={t('e.g. 9123 4567', '例如：9123 4567')} maxLength={30}/></div><div><label htmlFor="student-email">{t('Email', '電郵')}</label><input id="student-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t('e.g. swimmer@example.com', '例如：swimmer@example.com')} maxLength={254}/></div><div><label htmlFor="student-birth-ym">{t('Birth year and month', '出生年月')}</label><input id="student-birth-ym" type="month" value={birthYearMonth} min="1900-01" max="2100-12" onChange={e => setBirthYearMonth(e.target.value)}/></div><div><label htmlFor="student-gender">{t('Gender', '性別')}</label><select id="student-gender" value={gender} onChange={e => setGender(e.target.value)}><option value="">{t('Not specified', '未填寫')}</option><option value="male">{t('Male', '男')}</option><option value="female">{t('Female', '女')}</option><option value="other">{t('Other', '其他')}</option><option value="prefer_not_to_say">{t('Prefer not to say', '不願透露')}</option></select></div><div className="form-actions full-row"><button disabled={busy}>{busy ? t('Saving…', '儲存中…') : t('Save student', '儲存學員')}</button><button type="button" className="outline" disabled={busy} onClick={() => { profileGeneration.current++; setEditing(false); setError(''); setBusy(false); if (studentId) void loadProfile(studentId); }}>{t('Cancel', '取消')}</button></div></form></section> : activeStudent ? <section className="panel profile profile-compact">{!isSelfStudent && <a className="text-button profile-back-link" href="/students" onClick={event => follow(event, { view: 'students' })}>← {t('Back to directory', '返回名單')}</a>}<div className="profile-inline-head"><span className="avatar profile-avatar-sm" aria-hidden="true">{activeStudent.name.slice(0, 1)}</span><h2>{activeStudent.name}</h2><span className="profile-level-pill"><span className="profile-level-label">{t('Swimming level', '游泳程度')}</span><strong>{activeStudent.level}</strong></span>{role === 'admin' && <button className="outline profile-edit-btn" onClick={() => edit(activeStudent)}>{t('Edit student', '編輯學員')}</button>}</div>{(activeStudent.mobile || activeStudent.email || activeStudent.birthYearMonth || activeStudent.gender) && <div className="profile-contact-meta" aria-label={t('Student contact and birth details', '學員聯絡及出生資料')}>{activeStudent.gender && <span className="profile-meta-chip"><span className="profile-level-label">{t('Gender', '性別')}</span><strong>{genderLabels[activeStudent.gender] ?? activeStudent.gender}</strong></span>}{activeStudent.mobile && <span className="profile-meta-chip"><span className="profile-level-label">{t('Mobile', '手機')}</span><a href={`tel:${activeStudent.mobile.replace(/\s+/g, '')}`}>{activeStudent.mobile}</a></span>}{activeStudent.email && <span className="profile-meta-chip"><span className="profile-level-label">{t('Email', '電郵')}</span><a href={`mailto:${activeStudent.email}`}>{activeStudent.email}</a></span>}{activeStudent.birthYearMonth && <span className="profile-meta-chip"><span className="profile-level-label">{t('Birth', '出生年月')}</span><strong>{activeStudent.birthYearMonth}</strong></span>}</div>}{role === 'admin' && <Relationships key={activeStudent.id} studentId={activeStudent.id} csrfToken={session.csrfToken} expired={expired} t={t}/>}{route.view === 'students' && route.lessonChangeId && <LessonChangeDetail key={route.lessonChangeId} studentId={activeStudent.id} changeId={route.lessonChangeId} expired={expired} t={t}/>}<ProfileSections key={`${activeStudent.id}:${role}`} compact={compact} initial={role === 'student' ? 'progress' : undefined} label={t('Profile sections', '資料分類')} sections={[
        ...(role === 'student' ? [
          { id: 'progress', label: t('Progress', '進度'), content: <><StudentProgressOverview key={`overview:${activeStudent.id}`} studentId={activeStudent.id} studentName={activeStudent.name} studentLevel={activeStudent.level} expired={expired} t={t}/><StudentMilestones key={`milestones:${session.user.id}:${activeStudent.id}`} studentId={activeStudent.id} role={session.user.role} csrfToken={session.csrfToken} expired={expired} t={t}/><ProgressNotes key={`notes:${session.user.id}:${activeStudent.id}`} studentId={activeStudent.id} role={session.user.role} csrfToken={session.csrfToken} expired={expired} t={t}/></> },
          { id: 'lessons', label: t('Lessons', '課堂'), content: <StudentBookings key={`bookings:${session.user.id}:${activeStudent.id}`} student={activeStudent} role={role} selfManaged={selfManaged} follow={follow} csrfToken={session.csrfToken} expired={expired} t={t} onBooked={() => setBookingRevision(previous => previous + 1)}/> },
          ...(selfManaged ? [
            { id: 'packages', label: t('Packages', '套票'), content: <Packages key={`self-pkg:${session.user.id}`} csrfToken={session.csrfToken} selfManaged expired={expired} t={t} role="student"/> },
            { id: 'credits', label: t('Credits', '堂數'), content: <CreditHistory key={`credits:${session.user.id}:${activeStudent.id}`} revision={bookingRevision} studentId={activeStudent.id} role={session.user.role} selfManaged csrfToken={session.csrfToken} expired={expired} t={t}/> },
          ] : []),
        ] : [
          ...(isAdmin || role === 'parent' ? [{ id: 'lessons', label: t('Lessons', '課堂'), content: <StudentBookings key={`bookings:${session.user.id}:${activeStudent.id}`} student={activeStudent} role={role} follow={follow} csrfToken={session.csrfToken} expired={expired} t={t} onBooked={() => setBookingRevision(previous => previous + 1)}/> }] : []),
          { id: 'credits', label: t('Credits', '堂數'), content: <CreditHistory key={`credits:${session.user.id}:${activeStudent.id}`} revision={bookingRevision} studentId={activeStudent.id} role={session.user.role} csrfToken={session.csrfToken} expired={expired} t={t}/> },
          { id: 'progress', label: t('Progress', '進度'), content: <>{role === 'parent' && <StudentProgressOverview key={`overview:${activeStudent.id}`} studentId={activeStudent.id} studentName={activeStudent.name} studentLevel={activeStudent.level} expired={expired} t={t}/>}<StudentMilestones key={`milestones:${session.user.id}:${activeStudent.id}`} studentId={activeStudent.id} role={session.user.role} csrfToken={session.csrfToken} expired={expired} t={t}/><ProgressNotes key={`notes:${session.user.id}:${activeStudent.id}`} studentId={activeStudent.id} role={session.user.role} csrfToken={session.csrfToken} expired={expired} t={t}/></> },
        ]),
      ]}/></section> : <><div className="directory-tools"><div><label htmlFor="search">{t('Search students', '搜尋學員')}</label><input id="search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Name or swimming level', '姓名或游泳程度')}/></div><RefreshButton label={t('Refresh', '重新載入')} loading={loading} onClick={loadStudents}/></div>{loading ? <p role="status">{t('Loading students…', '載入學員中…')}</p> : loadError ? <div className="panel"><p role="alert">{t('Could not load the directory.', '未能載入學員名單。')}</p><button onClick={loadStudents}>{t('Retry', '重試')}</button></div> : <><p className="result-count" role="status">{visible.length} {t('students', '位學員')}</p><div className="student-grid">{visible.map(student => <a className="student-card" key={student.id} href={routePath({ view: 'students', studentId: student.id })} onClick={event => follow(event, { view: 'students', studentId: student.id })}><span className="avatar" aria-hidden="true">{student.name.slice(0, 1)}</span><span><strong>{student.name}</strong><span className="muted">{student.level}</span></span><span className="arrow" aria-hidden="true">↗</span></a>)}</div>{!visible.length && <div className="panel empty"><h2>{t('No students to display', '沒有可顯示的學員')}</h2><p>{query ? t('Try another name or level.', '請嘗試其他姓名或程度。') : t('Your school will link student records to your account.', '學校會將相關學員資料連結至你的帳戶。')}</p></div>}</>}</>}
    </>}</main>{compact && navigation}</div>}
    </div>{!(session && compact) && <footer>SwimCoach Pro <span>•</span> {t('Connected school, confident swimmers.', '連繫學校，培育自信泳手。')}</footer>}</div>;
}
