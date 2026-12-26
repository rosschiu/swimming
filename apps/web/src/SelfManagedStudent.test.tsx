import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import UserManagement from './UserManagement';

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

it('lets an administrator toggle self_managed on a student account and shows the badge', async () => {
  let student = { id: 'stu1', name: 'Alex Adult', email: 'alex@swim.test', role: 'student', active: true, selfManaged: false, version: 1, invitationPending: false };
  const patchBodies: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/users') && !options?.method) return response({ items: [student] });
    if (path.endsWith('/users/stu1') && options?.method === 'PATCH') {
      const parsed = JSON.parse(String(options.body));
      patchBodies.push(parsed);
      student = { ...student, name: parsed.name, active: parsed.active, selfManaged: Boolean(parsed.selfManaged), version: student.version + 1 };
      return response(student);
    }
    return response({ items: [] });
  }));
  const user = userEvent.setup();
  render(<UserManagement csrfToken="csrf-admin" expired={() => false} t={t} students={[]} />);

  await user.click(await screen.findByRole('button', { name: 'Edit account Alex Adult' }));
  const toggle = screen.getByRole('checkbox', { name: 'Self-managed (Adult student)' });
  expect(toggle).not.toBeChecked();
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: 'Save account' }));

  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Account updated.'));
  expect(patchBodies).toEqual([{ name: 'Alex Adult', active: true, selfManaged: true, version: 1 }]);
  expect(screen.getByText(/Self-managed/)).toBeVisible();
});

it('unlocks ticket management, Packages, Credits, and Lesson changes for a self-managed student', async () => {
  phone(true);
  const amy = { id: 'amy', name: 'Amy Adult', level: 'Intermediate', version: 1 };
  const policy = { expiryEnabled: true, carryForwardEnabled: true, earlyCancellationRetainsCredit: true, lateCancellationRetainsCredit: true, absenceRetainsCredit: true, illnessRetainsCredit: true };
  const home = {
    role: 'student', today: '2030-01-07', classes: [], pendingLessonChanges: 0, unreadNotifications: 0,
    students: [{
      ...amy, upcomingCount: 0, pendingChanges: 0, nextLesson: null,
      credits: { available: 0, reserved: 0, nextExpiry: null, activePackages: [] },
    }],
  };

  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const path = String(input);
    if (path.endsWith('/auth/me')) return response({ user: { id: 'student', name: 'Amy Adult', role: 'student', selfManaged: true }, csrfToken: 'csrf-s' });
    if (path.endsWith('/home')) return response(home);
    if (path.endsWith('/students')) return response({ items: [amy] });
    if (path.endsWith('/settings/credits')) return response({ policy, version: 1 });
    if (path.endsWith('/credit-history')) return response({ items: [], recoveries: [], bookingValidity: { validityRule: 'lesson_end', version: 1 } });
    return response({ items: [], nextCursor: null, unreadCount: 0 });
  }));

  const user = userEvent.setup();
  render(<App />);

  // Self-managed student gets Renew tuition and Buy lessons directly on Classes card.
  expect(await screen.findByRole('link', { name: 'Renew tuition' })).toHaveAttribute('href', '/packages');
  expect(screen.getByRole('link', { name: 'Buy lessons' })).toHaveAttribute('href', '/packages');

  // Direct Profile unlocks Packages & Credits tabs alongside Progress & Lessons.
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  await user.click(within(nav).getByRole('link', { name: 'Profile' }));
  const tablist = await screen.findByRole('tablist', { name: 'Profile sections' });
  expect(within(tablist).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Progress', 'Lessons', 'Packages', 'Credits']);

  // More menu exposes Lesson changes and Packages and payments.
  await user.click(within(nav).getByRole('button', { name: 'More' }));
  const sheet = screen.getByRole('dialog', { name: 'More' });
  expect(within(sheet).getByRole('link', { name: 'Lesson changes' })).toBeVisible();
  expect(within(sheet).getByRole('link', { name: 'Packages and payments' })).toBeVisible();
});
