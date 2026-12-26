import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import Resources from './Resources';

const t = (en: string) => en;
const response = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function phone(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}

beforeEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('gives students Classes, Inbox, Profile, Resources bottom tabs with Card/Week swap and direct Profile progress view', async () => {
  phone(true);
  const amy = { id: 'amy', name: 'Amy Chan', level: 'Beginner', version: 1 };
  const home = {
    role: 'student', today: '2030-01-07', classes: [], pendingLessonChanges: 0, unreadNotifications: 1,
    students: [{
      ...amy, upcomingCount: 1, pendingChanges: 0, nextLesson: null,
      credits: { available: 4, reserved: 2, nextExpiry: '2030-06-30', activePackages: [{ credits: 10, remaining: 6, makeupLeft: 2, expiresOn: '2030-06-30' }] },
    }],
  };
  const milestones = [{
    skill: { id: 's1', name: '踏水', description: 'Tread water 30s', active: true, version: 1 },
    current: { id: 'e1', state: 'achieved', recordedAt: '2030-01-05T00:00:00Z', version: 1, actorName: 'Coach Alex', skillName: '踏水', skillDescription: 'Tread water 30s', skillVersion: 1 },
    canAchieve: false, canRevoke: true, history: [],
  }];
  const notes = [{
    id: 'n1', body: 'Great kick rhythm today!', authorName: 'Coach Alex', createdAt: '2030-01-05T00:00:00Z', version: 1, editable: false,
    media: [{ id: 'm1', kind: 'video', contentType: 'video/mp4', sizeBytes: 1024, url: '/api/v1/students/amy/progress-notes/n1/media/m1' }],
  }];

  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const path = String(input);
    if (path.endsWith('/auth/me')) return response({ user: { id: 'student', name: 'Amy', role: 'student' }, csrfToken: 'csrf' });
    if (path.endsWith('/home')) return response(home);
    if (path.endsWith('/students')) return response({ items: [amy] });
    if (path.endsWith('/students/amy/milestones')) return response({ items: milestones });
    if (path.endsWith('/students/amy/progress-notes')) return response({ items: notes });
    if (path.includes('/notifications')) return response({ items: [], nextCursor: null, unreadCount: 1 });
    return response({ items: [], closures: [] });
  }));

  const user = userEvent.setup();
  render(<App />);

  const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
  await within(nav).findByLabelText('1 unread');
  expect(within(nav).getAllByRole('link').map(l => l.textContent)).toEqual(['Classes', 'Inbox1', 'Profile', 'Resources']);

  // Initial card view + swap to Weekly view
  expect(screen.getByRole('button', { name: 'Card view' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: 'Weekly view' }));
  expect(screen.getByRole('button', { name: 'Weekly view' })).toHaveAttribute('aria-pressed', 'true');

  // Direct Profile skips student selector and shows cycle bar, earned technique, coach video & feedback box
  await user.click(within(nav).getByRole('link', { name: 'Profile' }));
  expect(await screen.findByRole('progressbar', { name: 'Classes achieved in this cycle' })).toHaveAttribute('aria-valuenow', '4');
  expect(screen.queryByLabelText('Search students')).not.toBeInTheDocument();
  expect(screen.getAllByText('踏水').length).toBeGreaterThan(0);
  expect(screen.getByRole('heading', { name: 'Uploaded Technique Videos & Photos' })).toBeVisible();
  expect(screen.getAllByText('Great kick rhythm today!').length).toBeGreaterThan(0);

  // Email preferences live in More menu
  await user.click(within(nav).getByRole('button', { name: 'More' }));
  expect(within(screen.getByRole('dialog', { name: 'More' })).getByRole('link', { name: 'Email shared teaching updates' })).toBeVisible();
});

it('combines Packages inside Guardian Children tab while keeping child search', async () => {
  phone(true);
  const policy = { expiryEnabled: true, carryForwardEnabled: true, earlyCancellationRetainsCredit: true, lateCancellationRetainsCredit: true, absenceRetainsCredit: true, illnessRetainsCredit: true };
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const path = String(input);
    if (path.endsWith('/auth/me')) return response({ user: { id: 'parent', name: 'Mrs Chong', role: 'parent' }, csrfToken: 'csrf' });
    if (path.endsWith('/students')) return response({ items: [{ id: 'amy', name: 'Amy Chan', level: 'Beginner', version: 1 }] });
    if (path.endsWith('/settings/credits')) return response({ policy, version: 1 });
    if (path.endsWith('/package-offers')) return response({ items: [] });
    return response({ items: [], nextCursor: null, unreadCount: 0 });
  }));
  window.history.replaceState(null, '', '/students');
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByLabelText('Search students')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'Packages & payments' }));
  expect(await screen.findByRole('heading', { name: 'Packages and payments' })).toBeVisible();
});

it('shows Dik Wing sub-pages in Resources and allows admins to add and edit resources', async () => {
  const initial = [
    { id: 'r1', category: 'contest_news', title: 'HKGSA Meet', summary: 'Age group meet', body: 'Details', url: 'https://www.dikwing.com.hk/', sortOrder: 10, active: true, version: 1, updatedAt: '2026-12-25T00:00:00Z' },
    { id: 'r2', category: 'pools_districts', title: 'Kowloon Pools', summary: 'Kowloon Park & Mei Foo', body: 'Great for relocation', url: 'https://www.dikwing.com.hk/', sortOrder: 10, active: true, version: 1, updatedAt: '2026-12-25T00:00:00Z' },
  ];
  let store = [...initial];
  const fetchMock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/resources') && options?.method === 'POST') {
      const created = { ...JSON.parse(String(options.body)), id: 'r3', version: 1, updatedAt: '2026-12-25T00:00:00Z' };
      store = [...store, created];
      return response(created, 201);
    }
    return response({ items: store });
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();

  render(<Resources canEdit csrfToken="csrf-admin" expired={() => false} t={t} />);
  expect(await screen.findByText('HKGSA Meet')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'LCSD Pool Hours' }));
  const timetable = screen.getByRole('region', { name: 'LCSD swimming pool opening hours timetable' });
  expect(within(timetable).getByRole('heading', { name: /Shing Mun Valley Swimming Pool/ })).toBeVisible();
  expect(within(timetable).getAllByText('06:30 – 12:00', { selector: 'td' })).toHaveLength(2);
  expect(within(timetable).getByRole('link', { name: /Open official LCSD timetable/ })).toHaveAttribute('href', 'https://www.lcsd.gov.hk/clpss/tc/webApp/Swimming.do?swpId=25');

  await user.click(screen.getByRole('tab', { name: 'Pools & districts' }));
  expect(screen.getByText('Kowloon Pools')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Add resource' }));
  await user.type(screen.getByLabelText('Title'), 'Tsuen Wan Pool');
  await user.click(screen.getByRole('button', { name: 'Save resource' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Resource added.'));
  expect(screen.getByText('Tsuen Wan Pool')).toBeVisible();
});
