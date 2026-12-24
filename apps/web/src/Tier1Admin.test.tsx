import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import UserManagement from './UserManagement';
import Packages from './Packages';
import { canView } from './navigation';

const t = (en: string) => en;
const response = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.unstubAllGlobals();
});

it('allows Tier 1 Administrator operational routes while restricting Super Admin routes', () => {
  expect(canView({ view: 'home' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'schedule' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'schedule', classId: 'c1' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'students' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'packages' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'availability' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'lesson-changes' }, 'tier1_admin')).toBe(true);
  expect(canView({ view: 'missing-attendance' }, 'tier1_admin')).toBe(true);

  expect(canView({ view: 'accounts' }, 'tier1_admin')).toBe(false);
  expect(canView({ view: 'setup' }, 'tier1_admin')).toBe(false);
  expect(canView({ view: 'audit' }, 'tier1_admin')).toBe(false);
  expect(canView({ view: 'deliveries' }, 'tier1_admin')).toBe(false);
});

it('lets Super Admin view active seat counts and share coaches across Tier 1 Administrators', async () => {
  const users = [
    { id: 'admin', name: 'Super Admin', email: 'admin@swim.test', role: 'admin', active: true, version: 1, invitationPending: false },
    { id: 't1', name: 'Tier 1 Admin #1', email: 't1@swim.test', role: 'tier1_admin', active: true, version: 1, invitationPending: false },
    { id: 't2', name: 'Tier 1 Admin #2', email: 't2@swim.test', role: 'tier1_admin', active: true, version: 1, invitationPending: false },
    { id: 'c1', name: 'Coach Alex', email: 'alex@swim.test', role: 'coach', active: true, version: 1, invitationPending: false },
  ];
  let assignments = [{ adminUserId: 't1', coachUserId: 'c1', assignedAt: '2026-12-24T00:00:00Z' }];
  const fetchMock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/users')) return response({ items: users });
    if (path.endsWith('/invitations')) return response({ items: [] });
    if (path.endsWith('/admin-coach-assignments')) {
      return response({ items: assignments, activeSeats: { admin: 1, tier1_admin: 2, coach: 1, parent: 0, student: 0, total: 4 } });
    }
    if (path.endsWith('/admin-coach-assignments/t2/c1') && options?.method === 'PUT') {
      assignments = [...assignments, { adminUserId: 't2', coachUserId: 'c1', assignedAt: '2026-12-24T00:00:00Z' }];
      return response(assignments[1], 200);
    }
    if (path.endsWith('/admin-coach-assignments/t1/c1') && options?.method === 'DELETE') {
      assignments = assignments.filter(a => !(a.adminUserId === 't1' && a.coachUserId === 'c1'));
      return response(null, 204);
    }
    return response({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();

  render(<UserManagement csrfToken="csrf-super" expired={() => false} t={t} students={[]} />);
  expect(await screen.findByText('Active accounts (per-account billing)')).toBeVisible();

  await user.click(screen.getByRole('tab', { name: 'Coach teams' }));
  const teamsPanel = screen.getByRole('tabpanel', { name: 'Coach teams' });
  expect(await within(teamsPanel).findByText('Tier 1 Admin #1')).toBeVisible();
  await waitFor(() => expect(within(teamsPanel).getAllByRole('checkbox')[0]).toBeChecked());
  const checkboxes = within(teamsPanel).getAllByRole('checkbox');
  expect(checkboxes).toHaveLength(2);
  expect(checkboxes[1]).not.toBeChecked();

  // Share Coach Alex with Tier 1 Admin #2 as well.
  await user.click(checkboxes[1]);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Assigned Coach Alex to Tier 1 Admin #2.'));
  expect(within(teamsPanel).getAllByRole('checkbox')[0]).toBeChecked();
  expect(within(teamsPanel).getAllByRole('checkbox')[1]).toBeChecked();
});

it('lets Tier 1 Administrator assign a package and manage purchases without editing club package catalogue', async () => {
  const policy = { expiryEnabled: true, carryForwardEnabled: true, earlyCancellationRetainsCredit: true, lateCancellationRetainsCredit: true, absenceRetainsCredit: true, illnessRetainsCredit: true };
  const offer = { id: 'offer-1', name: '10 Lesson Pack', credits: 10, priceMinor: 180000, currency: 'HKD', active: true, version: 1, validityDays: 60 };
  const purchase = {
    id: 'p1', studentId: 'amy', createdBy: 't1', offerId: offer.id, offerVersion: 1, offerName: offer.name,
    credits: 10, priceMinor: 180000, currency: 'HKD', policy, policyVersion: 1, validityDays: 60,
    status: 'pending_payment', version: 1, createdAt: '2026-12-24T00:00:00Z', attempts: [],
  };
  const fetchMock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/package-offers')) return response({ items: [offer] });
    if (path.endsWith('/settings/credits')) return response({ policy, version: 1 });
    if (path.endsWith('/students')) return response({ items: [{ id: 'amy', name: 'Amy Chan', level: 'Beginner', version: 1 }] });
    if (path.includes('/purchases?') || path.endsWith('/purchases')) return response({ items: [purchase] });
    if (path.endsWith('/students/amy/purchases') && options?.method === 'POST') return response(purchase, 201);
    if (path.endsWith('/students/amy/purchases')) return response({ items: [purchase] });
    if (path.endsWith('/students/amy/credits')) return response({ items: [] });
    return response({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();

  render(<Packages role="tier1_admin" csrfToken="csrf-t1" expired={() => false} t={t} />);
  expect(await screen.findByLabelText('Purchase queue')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add package offer' })).not.toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Choose student for credit history'), 'amy');
  await user.selectOptions(await screen.findByLabelText('Package offer'), 'offer-1');
  await user.click(screen.getByRole('button', { name: 'Assign package' }));
  await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/students/amy/purchases') && init?.method === 'POST')).toBe(true));
});
