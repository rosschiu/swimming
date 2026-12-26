import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { hkDate } from './scheduling';

type Role = 'admin' | 'coach' | 'parent' | 'student';
const amy = { id: 'amy', name: 'Amy Chan', level: 'Beginner', version: 1 };
const ben = { ...amy, id: 'ben', name: 'Ben Lee' };
const bookingValidity = { validityRule: 'lesson_end', version: 1 };
const session = (role: Role) => ({ user: { id: role, name: role, role }, csrfToken: `csrf-${role}` });
const response = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const radio = (value: string) => document.querySelector<HTMLInputElement>(`input[type=radio][value="${value}"]`);
function deferred() { let resolve!: (value: Response) => void; const promise = new Promise<Response>(r => { resolve = r; }); return { promise, resolve }; }
type Override = (path: string, options?: RequestInit) => Response | Promise<Response> | undefined;
function api(role: Role, override?: Override) {
 const mock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
  const path = String(input); const custom = override?.(path, options); if (custom !== undefined) return custom;
  if (path.endsWith('/auth/me') || path.endsWith('/auth/login')) return response(session(role));
  if (path.endsWith('/auth/logout')) return response(null, 204);
  if (path.endsWith('/home')) return response({ role, today: '2030-01-07', students: [], classes: [], pendingLessonChanges: 0, unreadNotifications: 0 });
  if (path.endsWith('/credit-history')) return response({ items: [], recoveries: [], bookingValidity });
  if (path.endsWith('/admin/action-queue')) return response({ purchasesAwaitingExpiry: 0, failedEmailDeliveries: 0, pendingLessonChanges: 0, classesMissingAttendance: 0 });
 if (path.endsWith('/students/amy')) return response(amy);
  if (path.endsWith('/students/ben')) return response(ben);
  if (path.endsWith('/students')) return response({ items: [amy, ben] });
  if (path.endsWith('/settings/credits')) return response({ policy: {expiryEnabled:true,carryForwardEnabled:true,earlyCancellationRetainsCredit:true,lateCancellationRetainsCredit:true,absenceRetainsCredit:true,illnessRetainsCredit:true}, version:1 });
  if (path.endsWith('/settings/scheduling')) return response({ travelGapMinutes: 30, version: 1 });
  if (path.endsWith('/settings/availability')) return response({ lockHours: 24, version: 1 });
  if (path.endsWith('/settings/lessons')) return response({ parentChangeCutoffHours: 24, attendanceOpenMinutes: 15, correctionWindowDays: 3, version: 1 });
  if (path.endsWith('/settings/booking-validity')) return response(bookingValidity);
  if (path.endsWith('/settings/fixed-enrolment')) return response({ allocationPolicy: 'all_or_none', renewalPolicy: 'same_offer', version: 1 });
  if (path.endsWith('/notification-preferences')) return response({ emailEnabled: false, serviceEmailEnabled: true, emailAddress: 'parent@swim.test', emailDeliveryAvailable: false });
  return response({ items: [], nextCursor: null, unreadCount: 0 });
 }); vi.stubGlobal('fetch', mock); return mock;
}
function at(path: string) { window.history.replaceState(null, '', path); }
function pop(path: string, state: unknown = null) { act(() => { window.history.pushState(state, '', path); window.dispatchEvent(new PopStateEvent('popstate', { state })); }); }
beforeEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); at('/students'); });

const routes: [string, Role[], (role: Role) => string][] = [
 ['/students', ['admin','coach','parent','student'], r => r === 'parent' ? 'Your swimmers' : r === 'student' ? 'Your profile' : 'Your students'],
 ['/students/amy', ['admin','coach','parent','student'], () => 'Amy Chan'],
 ['/schedule', ['admin','coach','parent','student'], r => r === 'admin' ? 'Class schedule' : r === 'coach' ? 'Your teaching schedule' : 'Class catalogue'],
 ['/availability', ['admin','coach'], () => 'Available time slots'],
 ['/packages', ['admin','parent'], () => 'Packages and payments'],
 ['/accounts', ['admin'], () => 'Accounts & invitations'], ['/setup', ['admin'], () => 'School setup'], ['/audit', ['admin'], () => 'Audit history'],
 ['/notification-deliveries', ['admin'], () => 'Notification deliveries'], ['/notifications', ['parent','student','coach'], () => 'Notifications'],
];
for (const [path, roles, heading] of routes) for (const role of roles) {
 it(`${role} restores ${path} on direct entry, remount, and sign-in`, async () => {
  at(path); api(role); let app = render(<App />);
  await screen.findByRole('heading', { name: heading(role) }); app.unmount();
  app = render(<App />); await screen.findByRole('heading', { name: heading(role) }); app.unmount();
  api(role, p => p.endsWith('/auth/me') ? response({}, 401) : undefined); render(<App />); const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), `${role}@swim.test`); await user.type(screen.getByLabelText('Password'), 'password'); await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('heading', { name: heading(role) }); expect(window.location.pathname).toBe(path);
 });
}
for (const [path, roles] of routes) for (const role of ['admin','coach','parent','student'] as const) if (!roles.includes(role)) {
 it(`${role} cannot mount or request ${path}`, async () => {
  at(path); const mock = api(role); render(<App />); await screen.findByRole('heading', { name: /unavailable/i });
  const paths = mock.mock.calls.map(([p]) => String(p));
  expect(paths.every(p => p.endsWith('/auth/me') || p.endsWith('/students') || p.endsWith('/notifications?limit=1'))).toBe(true);
  expect(window.location.pathname).toBe(path);
 });
}
it.each(['/unknown','/students/%E0%A4%A','/students/amy/extra','/students/amy%2Fnotes','/students/amy%5Cnotes'])('rejects malformed/unknown route %s without profile fetch', async path => {
 at(path); const mock = api('admin'); render(<App />); await screen.findByRole('heading', { name: /unavailable/i });
 expect(mock.mock.calls.some(([p]) => String(p).includes('/students/'))).toBe(false);
});
it('uses pathname over forged history state and preserves native links and focus', async () => {
 api('admin'); render(<App />); const user = userEvent.setup(); const link = await screen.findByRole('link', { name: /Amy Chan/ }); expect(link).toHaveAttribute('href', '/students/amy');
 // Observe React's handling before stopping jsdom's unsupported native document navigation.
 for (const modifier of ['ctrlKey','metaKey','shiftKey','altKey']) { const e = new MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }); let intercepted = true; document.addEventListener('click', event => { intercepted = event.defaultPrevented; event.preventDefault(); }, { once: true }); act(() => { link.dispatchEvent(e); }); expect(intercepted).toBe(false); expect(window.location.pathname).toBe('/students'); }
 link.focus(); await user.keyboard('{Enter}'); await screen.findByRole('heading', { name: 'Amy Chan' }); expect(window.location.pathname).toBe('/students/amy');
 await user.click(screen.getByRole('link', { name: 'Schedule' })); await screen.findByRole('heading', { name: 'Class schedule' });
 const workspace = screen.getByRole('main');
 expect(workspace).toHaveFocus();
 expect(workspace).toContainElement(screen.getByRole('heading', { name: 'Class schedule' }));
 expect(workspace).not.toContainElement(screen.getByRole('navigation', { name: 'Main navigation' }));
 pop('/students/ben', { view: 'audit' }); await screen.findByRole('heading', { name: 'Ben Lee' }); expect(screen.queryByRole('heading', { name: 'Audit history' })).not.toBeInTheDocument();
 expect(workspace).toHaveFocus();
 expect(JSON.stringify(window.history.state)).not.toContain('Amy Chan');
});
it.each([403,404])('does not reveal a profile after scoped endpoint returns %i', async status => {
 at('/students/amy'); api('parent', p => p.endsWith('/students/amy') ? response({}, status) : undefined); render(<App />);
 await screen.findByRole('heading', { name: /unavailable/i }); expect(screen.queryByRole('heading', { name: 'Amy Chan' })).not.toBeInTheDocument();
});
it('retries a transient profile failure and translates unavailable routes', async () => {
 at('/students/amy'); let fail = true; api('parent', p => p.endsWith('/students/amy') && fail ? response({}, 500) : undefined); render(<App />); const user = userEvent.setup();
 await screen.findByRole('button', { name: /Retry/i }); fail = false; await user.click(screen.getByRole('button', { name: /Retry/i })); await screen.findByRole('heading', { name: 'Amy Chan' });
 pop('/unknown'); await screen.findByRole('heading', { name: /unavailable/i }); await user.click(screen.getByRole('button', { name: '繁體中文' })); expect(document.documentElement.lang).toBe('zh-Hant-HK'); expect(screen.queryByRole('heading', { name: /unavailable/i })).not.toBeInTheDocument();
});
it.each([200,401,500])('ignores obsolete profile response %i after moving to another ID', async status => {
 const old = deferred(); at('/students/amy'); const mock = api('admin', p => p.endsWith('/students/amy') ? old.promise : undefined); render(<App />);
 await waitFor(() => expect(mock).toHaveBeenCalledWith('/api/v1/students/amy', expect.anything())); expect(screen.getByText('Loading student profile…')).toBeVisible(); expect(screen.queryByRole('button', { name: 'Add student' })).not.toBeInTheDocument(); pop('/students/ben'); await screen.findByRole('heading', { name: 'Ben Lee' });
 await act(async () => { old.resolve(response(amy, status)); }); expect(screen.getByRole('heading', { name: 'Ben Lee' })).toBeVisible(); expect(screen.queryByRole('heading', { name: 'Amy Chan' })).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
});
it.each([200,401,500])('ignores save completion %i after navigation without claiming server rollback', async status => {
 const old = deferred(); at('/students/amy'); const mock = api('admin', (p,o) => p.endsWith('/students/amy') && o?.method === 'PATCH' ? old.promise : undefined); render(<App />); const user = userEvent.setup();
 await user.click(await screen.findByRole('button', { name: 'Edit student' })); await user.click(screen.getByRole('button', { name: 'Save student' }));
 await waitFor(() => expect(mock.mock.calls.some(([,o]) => o?.method === 'PATCH')).toBe(true)); await user.click(screen.getByRole('link', { name: 'Schedule' })); await screen.findByRole('heading', { name: 'Class schedule' });
 await act(async () => { old.resolve(response(amy, status)); }); expect(window.location.pathname).toBe('/schedule'); expect(screen.getByRole('heading', { name: 'Class schedule' })).toBeVisible(); expect(screen.queryByRole('heading', { name: 'Amy Chan' })).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
});
it('does not let a previous account profile response or 401 affect the replacement session', async () => {
 const old = deferred(); let first = true; at('/students/amy'); api('parent', p => { if (p.endsWith('/students/amy') && first) return old.promise; if (p.endsWith('/auth/login')) return response({ ...session('parent'), user: { id: 'other-parent', name: 'Other Parent', role: 'parent' } }); if (p.endsWith('/students') && !first) return response({ items: [ben] }); return undefined; }); render(<App />); const user = userEvent.setup();
 await screen.findByRole('button', { name: 'Sign out' }); pop('/students'); await user.click(screen.getByRole('button', { name: 'Sign out' })); first = false;
 await user.type(await screen.findByLabelText('Email'), 'other@swim.test'); await user.type(screen.getByLabelText('Password'), 'password'); await user.click(screen.getByRole('button', { name: 'Sign in' })); await screen.findByRole('link', { name: /Ben Lee/ });
 await act(async () => { old.resolve(response({},401)); }); expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible(); expect(window.location.pathname).toBe('/students');
});
it('creation selects the saved URL and cancellation keeps the current profile URL', async () => {
 api('admin', (p,o) => p.endsWith('/students') && o?.method === 'POST' ? response(ben,201) : undefined); render(<App />); const user = userEvent.setup();
 await user.click(await screen.findByRole('button',{name:'Add student'})); await user.type(screen.getByLabelText('Student name'),'Ben Lee'); await user.type(screen.getByLabelText('Swimming level'),'Beginner'); await user.click(screen.getByRole('button',{name:'Save student'}));
 await screen.findByRole('heading',{name:'Ben Lee'}); expect(window.location.pathname).toBe('/students/ben'); await user.click(screen.getByRole('button',{name:'Edit student'})); await user.click(screen.getByRole('button',{name:'Cancel'})); expect(window.location.pathname).toBe('/students/ben'); expect(screen.getByRole('heading',{name:'Ben Lee'})).toBeVisible();
});
it.each(['/accept-invitation','/reset-password'])('preserves access-link precedence and token stripping at %s', async path => {
 at(`${path}?token=synthetic-token`); const mock=api('admin', (p,o) => p.includes('/auth/') && o?.method==='POST' ? response({},200) : undefined); render(<App />); const user=userEvent.setup();
 await user.type(await screen.findByLabelText('New password'),'A-long-password-2026!'); await user.type(screen.getByLabelText('Confirm password'),'A-long-password-2026!'); expect(window.location.search).toBe(''); expect(JSON.stringify(window.history.state)).not.toContain('synthetic-token');
 await user.click(screen.getByRole('button',{name:'Save password'})); await screen.findByText('Your password has been saved. Sign in to continue.'); expect(mock.mock.calls.some(([,o])=>o?.body && JSON.parse(String(o.body)).token==='synthetic-token')).toBe(true);
 await user.click(screen.getByRole('button',{name:'Back to sign in'})); await screen.findByRole('button',{name:'Sign in'});
});

it.each(['/accept-invitation','/reset-password'])('keeps missing-token access UI at %s', async path => { at(path); api('admin'); render(<App />); await screen.findByText('This link is missing its access token. Please use the complete link sent by your school.'); expect(screen.queryByRole('heading',{name:/unavailable/i})).not.toBeInTheDocument(); });
it('an older save cannot clear the busy state of a later profile save', async () => {
 const old=deferred(), current=deferred(); at('/students/amy'); const mock=api('admin',(p,o)=>o?.method==='PATCH' ? p.endsWith('/amy') ? old.promise : current.promise : undefined); render(<App />); const user=userEvent.setup();
 await user.click(await screen.findByRole('button',{name:'Edit student'})); await user.click(screen.getByRole('button',{name:'Save student'}));
 await waitFor(()=>expect(mock.mock.calls.some(([,o])=>o?.method==='PATCH')).toBe(true)); pop('/students/ben');
 await user.click(await screen.findByRole('button',{name:'Edit student'})); await user.click(screen.getByRole('button',{name:'Save student'}));
 await waitFor(()=>expect(mock.mock.calls.filter(([,o])=>o?.method==='PATCH')).toHaveLength(2));
 await act(async()=>{old.resolve(response(amy));}); expect(screen.getByRole('button',{name:'Saving…'})).toBeDisabled(); expect(screen.getByLabelText('Student name')).toHaveValue('Ben Lee');
 await act(async()=>{current.resolve(response({...ben,version:2}));}); await screen.findByRole('heading',{name:'Ben Lee'}); expect(window.location.pathname).toBe('/students/ben');
});
it('does not steal focus on directory refresh or validation errors', async()=>{
 api('admin');render(<App/>);const user=userEvent.setup();await screen.findByRole('link',{name:/Amy Chan/});
 const refresh=screen.getByRole('button',{name:'Refresh'});await user.click(refresh);await screen.findByRole('link',{name:/Amy Chan/});expect(refresh).toHaveFocus();
 await user.click(screen.getByRole('button',{name:'Add student'})); const name=screen.getByLabelText('Student name');await user.type(name,'   ');await user.type(screen.getByLabelText('Swimming level'),'Beginner');const save=screen.getByRole('button',{name:'Save student'});await user.click(save);await screen.findByRole('alert');expect(save).toHaveFocus();
});
it('encodes decoded profile IDs as one API path segment',async()=>{
 at('/students/a%3Fb%23c');const mock=api('admin',p=>p==='/api/v1/students/a%3Fb%23c'?response({},404):undefined);render(<App/>);
 await screen.findByRole('heading',{name:'Student profile unavailable'});expect(mock).toHaveBeenCalledWith('/api/v1/students/a%3Fb%23c',expect.anything());
 expect(mock.mock.calls.some(([p])=>String(p).includes('/students/a?b'))).toBe(false);
});
it('cancel after a version conflict refetches the scoped profile without changing URL',async()=>{
 let changed=false;at('/students/amy');api('admin',(p,o)=>{if(p.endsWith('/students/amy')&&o?.method==='PATCH'){changed=true;return response({},409);}if(p.endsWith('/students/amy')&&changed)return response({...amy,level:'Advanced',version:2});return undefined;});render(<App/>);const user=userEvent.setup();
 await user.click(await screen.findByRole('button',{name:'Edit student'}));await user.click(screen.getByRole('button',{name:'Save student'}));await screen.findByRole('alert');await user.click(screen.getByRole('button',{name:'Cancel'}));
 await screen.findByText('Advanced');expect(window.location.pathname).toBe('/students/amy');expect(screen.queryByRole('button',{name:'Add student'})).not.toBeInTheDocument();
});

it.each(['admin', 'parent', 'student', 'coach'] as const)('loads read-only lessons only for an eligible %s profile', async role => {
  at('/students/amy');
  const booking = {
    id: 'b1', studentId: amy.id, createdAt: '2026-11-17T00:00:00Z', status: 'reserved', class: {
      id: 'class1', classTypeVersion: 1, classTypeId: 'type', coachId: 'alex', venueId: 'pool',
      capacity: 6, version: 1, region: 'hk-island', level: 'Beginner', seriesId: null,
      classTypeName: 'Booked youth lesson', startsAt: '2026-11-18T15:30:00Z', endsAt: '2026-11-18T16:30:00Z',
      venueName: 'Harbour Pool', coachName: 'Coach Alex',
    },
  };
  const mock = api(role, path => path.includes('/bookings?') ? response({ items: [booking] }) : undefined);
  render(<App />);
  await screen.findByRole('heading', { name: 'Amy Chan' });
  if (role === 'coach') {
    expect(screen.queryByRole('heading', { name: 'Booked lessons' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enrol in weekly lessons' })).not.toBeInTheDocument();
    expect(mock.mock.calls.some(([path]) => String(path).includes('/bookings'))).toBe(false);
    return;
  }
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'List' }));
  expect(await screen.findByText('Booked youth lesson')).toBeVisible();
  if (role === 'student') {
    expect(screen.queryByRole('button', { name: 'Book a lesson' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enrol in weekly lessons' })).not.toBeInTheDocument();
  } else {
    expect(screen.getByRole('button', { name: 'Book a lesson' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enrol in weekly lessons' })).toBeVisible();
  }
  expect(screen.getByText('2026-11-18 23:30')).toBeVisible();
  expect(screen.getByText('2026-11-19 00:30')).toBeVisible();
  expect(mock).toHaveBeenCalledWith(expect.stringMatching(/\/students\/amy\/bookings\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/), expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(mock.mock.calls.filter(([path]) => String(path).includes('/bookings')).every(([, options]) => !options?.method)).toBe(true);
});

it('discards a pending child read after navigation and lets the guardian retry the current child', async () => {
  at('/students/amy');
  const old = deferred();
  let unavailable = true;
  const mock = api('parent', path => {
    if (path.includes('/amy/bookings?')) return old.promise;
    if (path.includes('/ben/bookings?')) return unavailable ? response({}, 500) : response({ items: [] });
  });
  render(<App />);
  await screen.findByText('Loading booked lessons…');
  pop('/students/ben');
  expect(await screen.findByText('Could not load booked lessons.')).toHaveAttribute('role', 'alert');
  unavailable = false;
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Retry booked lessons' }));
  expect(await screen.findByText('No booked lessons on these dates.')).toBeVisible();
  await act(async () => old.resolve(response({}, 401)));
  expect(screen.getByRole('heading', { name: 'Ben Lee' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const oldSignal = mock.mock.calls.find(([path]) => String(path).includes('/amy/bookings?'))?.[1]?.signal;
  expect(oldSignal?.aborted).toBe(true);
});

it.each(['parent', 'admin'] as const)('books with explicit confirmation and refreshes scoped reads for %s', async role => {
  at('/students/amy');
  const day = hkDate(new Date(Date.now() + 3 * 86400000));
  const startsAt = new Date(`${day}T${role === 'parent' ? '09:30' : '23:30'}:00+08:00`).toISOString();
  const endsAt = new Date(Date.parse(startsAt) + 3600000).toISOString();
  const lesson = {
    id: 'c1', classTypeId: 't1', classTypeVersion: 3, version: 2, classTypeName: 'Lesson to reserve',
    level: role === 'admin' ? 'Advanced' : amy.level, startsAt, endsAt, venueName: 'Harbour Pool', coachName: 'Alex',
  };
  const bookedLesson = { id: 'b1', status: 'reserved', class: lesson };
  const pack = { id: 'pack-recovered', expiresOn: null, available: 1, reserved: 0, consumed: 0, expired: 0, movements: [] };
  const writes: Record<string, unknown>[] = [];
  let booked = false;
  let confirmed = false;
  const oldBadge = deferred();
  const mock = api(role, (path, options) => {
    if (path === '/api/v1/notifications?limit=1') return confirmed ? response({ unreadCount: 4 }) : oldBadge.promise;
    if (path.includes('/classes?')) return response({ items: [lesson, { ...lesson, id: 'c2', level: 'Expert' }] });
    if (path.endsWith('/credit-history')) return response({ items: [{ ...pack, available: booked ? 0 : 1, reserved: booked ? 1 : 0 }], recoveries: [], bookingValidity });
    if (path.includes('/bookings?')) return response({ items: booked ? [bookedLesson] : [] });
    if (path.endsWith('/bookings') && options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      booked = true;
      if (writes.length === 1) return response({}, 500);
      confirmed = true;
      return response(bookedLesson);
    }
  });
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Book a lesson' }));
  const shownTime = role === 'parent' ? `${day} 09:30–10:30` : `${day} 23:30–${hkDate(new Date(endsAt))} 00:30`;
  await screen.findByRole('group', { name: 'Class to book' });
  await user.click(radio('c1')!);
  expect(radio(pack.id)).toBeChecked();
  if (role === 'admin') {
    expect(screen.getByRole('radio', { name: /Lesson to reserve.*Advanced/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Review booking' })).toBeDisabled();
    await user.type(screen.getByLabelText('Level override reason'), 'Coach assessment');
  } else {
    expect(screen.queryByLabelText('Level override reason')).not.toBeInTheDocument();
    expect(radio('c2')).toBeNull();
  }
  await user.click(screen.getByRole('button', { name: 'Review booking' }));
  expect(screen.getByText(new RegExp(`Amy Chan · ${shownTime}`))).toBeVisible();
  expect(writes).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
  const retry = await screen.findByRole('button', { name: 'Retry same booking' });
  await user.click(retry);
  await screen.findByText('Lesson booked. One place and one credit are reserved.');
  await user.click(screen.getByRole('button', { name: 'List' }));
  await screen.findByText('Lesson to reserve');
  if (role === 'parent') {
    const badge = await screen.findByRole('link', { name: 'Notifications (4)' });
    const counts = mock.mock.calls.filter(([path]) => path === '/api/v1/notifications?limit=1');
    expect(counts).toHaveLength(2);
    expect(counts[0][1]?.signal?.aborted).toBe(true);
    await act(async () => oldBadge.resolve(response({ unreadCount: 3 })));
    expect(badge).toHaveTextContent('Notifications (4)');
    expect(window.location.pathname).toBe('/students/amy');
  } else {
    expect(mock.mock.calls.some(([path]) => path === '/api/v1/notifications?limit=1')).toBe(false);
  }
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0]).toEqual({
    classId: lesson.id, classVersion: 2, classTypeVersion: 3, creditPackageId: pack.id, bookingValidityVersion: 1, idempotencyKey: expect.any(String),
    ...(role === 'admin' ? { overrideReason: 'Coach assessment' } : {}),
  });
  expect(mock).toHaveBeenCalledWith('/api/v1/students/amy/bookings', expect.objectContaining({ headers: expect.objectContaining({ 'X-CSRF-Token': `csrf-${role}` }) }));
  expect(await screen.findByText(/Available 0 · Reserved 1/)).toBeVisible();
});

it.each([
  ['version_conflict', 'The class changed. Choose from the refreshed options.'],
  ['booking_validity_changed', 'The school’s booking validity rule changed. Review the refreshed options and confirm again.'],
])('refreshes stale choices after %s and requires fresh confirmation', async (code, message) => {
  at('/students/amy');
  const startsAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const endsAt = new Date(Date.parse(startsAt) + 3600000).toISOString();
  const writes: Record<string, unknown>[] = [];
  const mock = api('parent', (path, options) => {
    if (path.includes('/classes?')) return response({ items: [{
      id: 'c1', classTypeVersion: writes.length + 1, version: 1, classTypeName: 'Updated lesson',
      level: amy.level, startsAt, endsAt, venueName: 'Harbour Pool', coachName: 'Alex',
    }] });
    if (path.endsWith('/credit-history')) return response({
      items: [{ id: 'pack', available: 1, expiresOn: null, reserved: 0, consumed: 0, expired: 0, credits: 1, movements: [], sourcePackageId: null }],
      recoveries: [],
      bookingValidity: { validityRule: writes.length ? 'lesson_start' : 'lesson_end', version: writes.length + 1 },
    });
    if (path.endsWith('/bookings') && options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return response({ error: { code } }, 409);
    }
  });
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Book a lesson' }));
  async function chooseAndConfirm() {
    await screen.findByRole('group', { name: 'Class to book' });
    await user.click(radio('c1')!);
    expect(radio('pack')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Review booking' }));
    expect(screen.getByText(writes.length ? 'The credit must be valid when the lesson starts.' : 'The credit must be valid through the end of the lesson.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
  }
  await chooseAndConfirm();
  expect(await screen.findByText(message)).toHaveAttribute('role', 'alert');
  await screen.findByRole('group', { name: 'Class to book' });
  expect(radio('c1')).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Review booking' })).toBeDisabled();
  expect(writes).toHaveLength(1);
  await chooseAndConfirm();
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes.map(body => body.classTypeVersion)).toEqual([1, 2]);
  expect(writes.map(body => body.bookingValidityVersion)).toEqual([1, 2]);
  expect(writes[0].idempotencyKey).not.toBe(writes[1].idempotencyKey);
  expect(mock.mock.calls.filter(([path]) => String(path).includes('/classes?')).length).toBeGreaterThan(1);
});

const detailLesson = {
  startsAt: '2025-01-01T15:30:00Z', endsAt: '2025-01-01T16:30:00Z',
  classTypeName: 'Confirmation lesson', venueName: 'Harbour', coachName: 'Alex',
};

it.each([
  ['parent', 'A lesson was booked.', 'Unread', 'Mark read', 'Read', 'View booking', 'Booking details', 'Notifications'],
  ['student', '已預約課堂。', '未讀', '標記已讀', '已讀', '查看預約', '預約詳情', '通知'],
] as const)('shows %s a booking alert, updates the badge, and opens the exact booking', async (role, message, unread, markRead, read, openBooking, title, badge) => {
  at('/notifications');
  if (role === 'student') window.localStorage.setItem('language', 'zh');
  const item = {
    id: 'new-booking', kind: 'booking.created', sourceId: 'booking', sourceVersion: 1,
    studentId: 'amy', studentName: amy.name, createdAt: '2030-01-01T00:00:00Z', readAt: null,
  };
  let unreadCount = 1;
  const mock = api(role, (path, options) => {
    if (path === '/api/v1/notifications/new-booking/read' && options?.method === 'PUT') {
      unreadCount = 0;
      return response({ ...item, readAt: '2030-01-02T00:00:00Z' });
    }
    if (path === '/api/v1/students/amy/bookings/booking') return response({ id: 'booking', studentName: amy.name, class: detailLesson });
    if (path.startsWith('/api/v1/notifications?')) return response({ items: [item], nextCursor: null, unreadCount });
  });
  render(<App />);
  const user = userEvent.setup();
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByRole('link', { name: `${badge} (1)` })).toBeVisible();
  expect(screen.getByText(unread, { exact: false })).toBeVisible();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: markRead }));
  expect(await screen.findByRole('link', { name: `${badge} (0)` })).toBeVisible();
  expect(screen.getByText(new RegExp(`^· ${read}$`))).toBeVisible();
  expect(screen.queryByRole('button', { name: markRead })).not.toBeInTheDocument();
  expect(mock).toHaveBeenCalledWith('/api/v1/notifications/new-booking/read', expect.objectContaining({
    method: 'PUT', headers: expect.objectContaining({ 'X-CSRF-Token': `csrf-${role}` }),
  }));
  const booking = screen.getByRole('link', { name: openBooking });
  expect(booking).toHaveAttribute('href', '/students/amy/bookings/booking');
  await user.click(booking);
  expect(await screen.findByRole('heading', { name: title })).toBeVisible();
  expect(await screen.findByRole('heading', { name: amy.name })).toBeVisible();
  expect(await screen.findByText(/Confirmation lesson/)).toBeVisible();
  expect(mock).toHaveBeenCalledWith('/api/v1/students/amy/bookings/booking', expect.anything());
  expect(mock.mock.calls.some(([path]) => /\/(credit|purchases)/.test(String(path)))).toBe(false);
});

it('drops the previous booking response after navigating to a different student and booking', async () => {
  at('/students/amy/bookings/old');
  const old = deferred();
  const mock = api('parent', path => {
    if (path.endsWith('/amy/bookings/old')) return old.promise;
    if (path.endsWith('/ben/bookings/current')) return response({ class: { ...detailLesson, classTypeName: 'Current lesson' } });
  });
  render(<App />);
  await waitFor(() => expect(mock).toHaveBeenCalledWith('/api/v1/students/amy/bookings/old', expect.anything()));
  pop('/students/ben/bookings/current');
  expect(await screen.findByText(/Current lesson/)).toBeVisible();
  await act(async () => old.resolve(response({ class: { ...detailLesson, classTypeName: 'Previous lesson' } })));
  expect(screen.queryByText(/Previous lesson/)).not.toBeInTheDocument();
  expect(screen.getByText(/Current lesson/)).toBeVisible();
});

it.each([
  ['lesson_end', false],
  ['lesson_start', true],
] as const)('filters credit packages against Hong Kong midnight with %s', async (validityRule, permitsOvernight) => {
  at('/students/amy');
  const expiresOn = hkDate(new Date(Date.now() + 3 * 86400000));
  const end = Date.parse(`${expiresOn}T23:30:00+08:00`) + 30 * 60_000;
  const lesson = {
    id: 'midnight', classTypeVersion: 1, version: 1, classTypeName: 'Midnight lesson',
    level: amy.level, startsAt: new Date(end - 30 * 60_000).toISOString(),
    endsAt: new Date(end).toISOString(), venueName: 'Harbour Pool', coachName: 'Alex',
  };
  const pack = { available: 1, reserved: 0, consumed: 0, expired: 0, movements: [] };
  api('parent', path => {
    if (path.includes('/classes?')) return response({ items: [
      lesson,
      { ...lesson, id: 'overnight', endsAt: new Date(end).toISOString().replace('.000Z', '.000001Z') },
      { ...lesson, id: 'next-day', startsAt: new Date(end).toISOString(), endsAt: new Date(end + 60_000).toISOString() },
    ] });
    if (path.endsWith('/credit-history')) return response({
      items: [{ ...pack, id: 'expiring', expiresOn }, { ...pack, id: 'perpetual', expiresOn: null }],
      recoveries: [],
      bookingValidity: { validityRule, version: 1 },
    });
  });
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Book a lesson' }));
  await screen.findByRole('group', { name: 'Class to book' });
  await user.click(radio('midnight')!);
  // The package expiring first is chosen by default; the guardian can still pick another.
  expect(radio('expiring')).toBeChecked();
  await user.click(radio('perpetual')!);
  expect(radio('perpetual')).toBeChecked();
  await user.click(radio('overnight')!);
  expect(Boolean(radio('expiring'))).toBe(permitsOvernight);
  expect(radio(permitsOvernight ? 'expiring' : 'perpetual')).toBeChecked();
  await user.click(radio('next-day')!);
  expect(radio('expiring')).toBeNull();
  expect(radio('perpetual')).toBeChecked();
});

it('opens both current work queues from the administrator landing summary', async () => {
  at('/home');
  const delivery = { id: 'd1', recipientName: 'Amy’s guardian', status: 'failed', version: 2, createdAt: '2030-01-01T00:00:00Z' };
  const mock = api('admin', path => {
    if (path.endsWith('/admin/action-queue')) return response({ purchasesAwaitingExpiry: 7, failedEmailDeliveries: 3, pendingLessonChanges: 0, classesMissingAttendance: 0 });
    if (path.endsWith('status=failed')) return response({ items: [delivery], nextCursor: null });
  });
  render(<App />);
  const user = userEvent.setup();
  const purchase = await screen.findByRole('link', { name: 'Purchases awaiting expiry' });
  expect(purchase.closest('li')).toHaveTextContent('7');
  await user.click(purchase);
  expect(await screen.findByLabelText('Purchase queue')).toHaveValue('awaiting_expiry');
  expect(mock).toHaveBeenCalledWith('/api/v1/purchases?status=awaiting_expiry', expect.anything());

  pop('/home');
  const failure = await screen.findByRole('link', { name: 'Failed email deliveries' });
  expect(failure.closest('li')).toHaveTextContent('3');
  expect(failure).toHaveAttribute('href', '/notification-deliveries?status=failed');
  await user.click(failure);
  expect(screen.getByLabelText('Delivery status')).toHaveValue('failed');
  await user.click(await screen.findByRole('button', { name: 'Review retry' }));
  expect(screen.getByLabelText('Reason for retry')).toBeVisible();
  expect(mock).toHaveBeenCalledWith('/api/v1/notification-deliveries?limit=25&status=failed', expect.anything());
  await user.click(screen.getByRole('link', { name: 'Notification deliveries' }));
  expect(screen.getByLabelText('Delivery status')).toHaveValue('');
  expect(window.location.search).toBe('');
});

it('restores the failed delivery filter directly and through browser history', async () => {
  at('/notification-deliveries?status=failed');
  const mock = api('admin', path => {
    if (path.startsWith('/api/v1/notification-deliveries?')) return response({ items: [], nextCursor: null });
  });
  render(<App />);
  await screen.findByRole('heading', { name: 'Notification deliveries' });
  const user = userEvent.setup();
  async function expectDeliveryFilter(status: string, requestCount: number) {
    const url = '/api/v1/notification-deliveries?limit=25' + (status ? `&status=${status}` : '');
    await waitFor(() => {
      expect(window.location.search).toBe(status ? `?status=${status}` : '');
      expect(screen.getByLabelText('Delivery status')).toHaveValue(status);
      expect(mock.mock.calls.filter(([path]) => path === url)).toHaveLength(requestCount);
      expect(screen.getByText('No deliveries match this filter.')).toBeVisible();
      expect(screen.getByLabelText('Delivery status')).toBeEnabled();
    });
  }
  await expectDeliveryFilter('failed', 1);
  await user.selectOptions(screen.getByLabelText('Delivery status'), 'sent');
  await expectDeliveryFilter('sent', 1);
  await user.selectOptions(screen.getByLabelText('Delivery status'), '');
  await expectDeliveryFilter('', 1);
  act(() => window.history.back());
  await expectDeliveryFilter('sent', 2);
  act(() => window.history.back());
  await expectDeliveryFilter('failed', 2);
});

it('retries a failed administrator summary and shows a translated empty queue', async () => {
  at('/home');
  const failed = deferred();
  let attempts = 0;
  api('admin', path => path.endsWith('/admin/action-queue') ? ++attempts === 1 ? failed.promise : response({ purchasesAwaitingExpiry: 0, failedEmailDeliveries: 0, pendingLessonChanges: 0, classesMissingAttendance: 0 }) : undefined);
  window.localStorage.setItem('language', 'zh');
  render(<App />);
  expect(await screen.findByText('正在載入待辦事項…')).toHaveAttribute('role', 'status');
  await act(async () => failed.resolve(response({}, 500)));
  expect(screen.getByText('未能載入待辦事項。')).toHaveAttribute('role', 'alert');
  await userEvent.setup().click(screen.getByRole('button', { name: '重試載入待辦事項' }));
  expect(await screen.findByText('目前沒有待處理事項。')).toBeVisible();
});

it.each([
  ['parent', '/students'], ['student', '/students'], ['coach', '/students'], ['admin', '/students/amy'],
] as const)('does not fetch the summary for %s at %s', async (role, path) => {
  at(path);
  const mock = api(role);
  render(<App />);
  if (path.endsWith('/amy') || role === 'student') await screen.findByRole('heading', { name: 'Amy Chan' });
  else await screen.findByRole('link', { name: /Amy Chan/ });
  expect(screen.queryByRole('heading', { name: 'Action queue' })).not.toBeInTheDocument();
  expect(mock.mock.calls.some(([url]) => String(url).endsWith('/admin/action-queue'))).toBe(false);
});

it('opens the pending lesson change queue and restores it without stale history', async () => {
  at('/home');
  const first = deferred();
  let pendingLoads = 0;
  const mock = api('admin', path => {
    if (path.endsWith('/admin/action-queue')) return response({ purchasesAwaitingExpiry: 0, failedEmailDeliveries: 0, pendingLessonChanges: 31, classesMissingAttendance: 0 });
    if (path.endsWith('/lesson-changes?status=pending')) return ++pendingLoads === 1 ? first.promise : response({ items: [], nextCursor: null });
    if (path.endsWith('/lesson-changes')) return response({ items: [], nextCursor: null });
  });
  render(<App />);
  const user = userEvent.setup();
  const pending = await screen.findByRole('link', { name: 'Pending lesson change requests' });
  expect(pending.closest('li')).toHaveTextContent('31');
  expect(pending).toHaveAttribute('href', '/lesson-changes?status=pending');
  expect(screen.queryByText('No items need attention.')).not.toBeInTheDocument();
  await user.click(pending);
  await user.click(screen.getByRole('link', { name: 'View all lesson changes' }));
  await screen.findByText('No lesson change requests for this view.');
  await act(async () => first.resolve(response({}, 500)));
  expect(screen.queryByText('Could not load lesson changes.')).not.toBeInTheDocument();
  act(() => window.history.back());
  await screen.findByText('No pending lesson change requests.');
  expect(mock).toHaveBeenCalledWith('/api/v1/lesson-changes?status=pending', expect.anything());
  await user.click(screen.getByRole('button', { name: '繁體中文' }));
  expect(screen.getByText('沒有待處理的調課申請。')).toBeVisible();
});

it('loads paged missing attendance and opens the exact roster with browser history', async () => {
  at('/home');
  const first = { id: 'night-class', startsAt: '2026-10-02T15:30:00Z', endsAt: '2026-10-02T17:00:00Z',
    classTypeName: 'Night group', venueName: 'Kowloon pool', coachName: 'Coach Chan', unmarkedBookings: 2 };
  const older = { ...first, id: 'older', classTypeName: 'Older group' };
  let attempts = 0;
  const mock = api('admin', path => {
    if (path.endsWith('/admin/action-queue')) return response({
      purchasesAwaitingExpiry: 0, failedEmailDeliveries: 0, pendingLessonChanges: 0, classesMissingAttendance: 2,
    });
    if (path.endsWith('/admin/missing-attendance')) return ++attempts === 1
      ? response({}, 500) : response({ items: [first], nextCursor: 'opaque+cursor' });
    if (path.endsWith('cursor=opaque%2Bcursor')) return response({ items: [older], nextCursor: null });
    if (path.endsWith('/classes/night-class')) return response(first);
    if (path.endsWith('/classes/night-class/roster')) return response({ classId: first.id, items: [] });
  });
  render(<App />);
  const user = userEvent.setup();
  const link = await screen.findByRole('link', { name: 'Classes with missing attendance' });
  expect(link).toHaveAccessibleDescription('2');
  await user.click(link);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load missing attendance.');
  await user.click(screen.getByRole('button', { name: 'Retry report' }));
  expect(await screen.findByText(/2026-10-02 23:30–2026-10-03 01:00/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Load more classes' }));
  expect(await screen.findByText(/Older group/)).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Open roster' })).toHaveLength(2);
  await user.click(screen.getAllByRole('link', { name: 'Open roster' })[0]);
  expect(window.location.pathname).toBe('/schedule/night-class/roster');
  expect(await screen.findByRole('region', { name: 'Class roster' })).toBeVisible();
  expect(mock).toHaveBeenCalledWith('/api/v1/classes/night-class/roster', expect.anything());
  pop('/missing-attendance');
  expect(await screen.findByRole('heading', { name: 'Classes with missing attendance' })).toBeVisible();
});

it.each(['parent', 'student', 'coach'] as const)('guards the missing attendance report for %s', async role => {
  at('/missing-attendance');
  const mock = api(role);
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Page unavailable' })).toBeVisible();
  expect(mock.mock.calls.some(([path]) => String(path).includes('/admin/missing-attendance'))).toBe(false);
});

it('moves the booking week forwards and back without going before today', async () => {
  at('/students/amy');
  const today = hkDate();
  const next = hkDate(new Date(Date.parse(`${today}T12:00:00+08:00`) + 7 * 86400000));
  const mock = api('parent', path => {
    if (path.includes('/classes?')) return response({ items: [] });
    if (path.endsWith('/credit-history')) return response({ items: [], recoveries: [], bookingValidity });
  });
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Book a lesson' }));
  expect(await screen.findByText('No eligible classes on these dates. Try the next week.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous week' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Next week' }));
  await waitFor(() => expect(mock.mock.calls.some(([path]) => String(path).includes(`/classes?from=${next}`))).toBe(true));
  expect(screen.getByLabelText('Show classes from')).toHaveValue(next);
  await user.click(screen.getByRole('button', { name: 'Previous week' }));
  await waitFor(() => expect(screen.getByLabelText('Show classes from')).toHaveValue(today));
  expect(screen.getByRole('button', { name: 'Previous week' })).toBeDisabled();
});

it('opens a school setup section from its link and keeps the chosen section in the address', async () => {
  at('/setup?section=lessons'); api('admin'); render(<App />);
  const lessons = await screen.findByRole('tab', { name: 'Lessons' });
  expect(lessons).toHaveAttribute('aria-selected', 'true');
  expect(await screen.findByLabelText('Parent change cutoff (hours)')).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByRole('tab', { name: 'Skills' }));
  expect(window.location.pathname + window.location.search).toBe('/setup?section=skills');
  expect(screen.getByRole('tab', { name: 'Skills' })).toHaveFocus();
  expect(screen.getByLabelText('Parent change cutoff (hours)')).not.toBeVisible();
});

it('opens the first school setup section for an unknown section', async () => {
  at('/setup?section=nope'); api('admin'); render(<App />);
  expect(await screen.findByRole('tab', { name: 'Places' })).toHaveAttribute('aria-selected', 'true');
});
