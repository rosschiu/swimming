import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import ChangePassword from './ChangePassword';
import Resources from './Resources';
import { sanitizeResourceHtml } from './richText';

const t = (en: string) => en;
const response = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.unstubAllGlobals();
});

it('validates and updates password for a signed-in account', async () => {
  const writes: Array<{ path: string; body: unknown }> = [];
  let attempt = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/auth/change-password') && options?.method === 'POST') {
      attempt++;
      writes.push({ path, body: JSON.parse(String(options.body)) });
      if (attempt === 1) {
        return response({ error: { code: 'invalid_current_password', message: 'Current password is incorrect' } }, 400);
      }
      return response(null, 204);
    }
    return response({});
  }));

  const user = userEvent.setup();
  render(<ChangePassword name="Coach Alex" csrfToken="csrf-1" expired={() => false} t={t} />);

  // Mismatch validation
  await user.type(screen.getByLabelText('Current password'), 'Old-Password-123!');
  await user.type(screen.getByLabelText('New password'), 'New-Password-2026!');
  await user.type(screen.getByLabelText('Confirm new password'), 'Different-2026!!');
  await user.click(screen.getByRole('button', { name: 'Update password' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('New password and confirmation do not match.');
  expect(writes).toHaveLength(0);

  // Incorrect current password returns 400
  await user.clear(screen.getByLabelText('Confirm new password'));
  await user.type(screen.getByLabelText('Confirm new password'), 'New-Password-2026!');
  await user.click(screen.getByRole('button', { name: 'Update password' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect.');

  // Valid update succeeds and clears fields
  await user.clear(screen.getByLabelText('Current password'));
  await user.type(screen.getByLabelText('Current password'), 'Swim-test-2026!');
  await user.click(screen.getByRole('button', { name: 'Update password' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Password updated. Other active sessions have been signed out.');
  expect(screen.getByLabelText('Current password')).toHaveValue('');
  expect(screen.getByLabelText('New password')).toHaveValue('');
  expect(writes[1]).toEqual({
    path: '/api/v1/auth/change-password',
    body: { currentPassword: 'Swim-test-2026!', newPassword: 'New-Password-2026!' },
  });
});

it('sanitizes rich text HTML and lets admins author formatted links and colors in Resources CMS', async () => {
  const safe = sanitizeResourceHtml('<p><strong style="color: rgb(0, 150, 199)">Notice</strong> <a href="https://dikwing.com.hk/" onclick="evil()">Read more</a><script>alert(1)</script></p>');
  expect(safe).toContain('style="color:#0096c7"');
  expect(safe).toContain('href="https://dikwing.com.hk/"');
  expect(safe).toContain('target="_blank"');
  expect(safe).not.toContain('script');
  expect(safe).not.toContain('onclick');

  let store = [
    {
      id: 'r-rich',
      category: 'contest_news',
      title: 'Spring Championship',
      summary: 'Formatted CMS notice',
      body: '<p><span style="color:#0096c7"><strong>Registration open</strong></span> — <a href="https://dikwing.com.hk/" target="_blank" rel="noopener noreferrer">Entry form</a></p>',
      url: '',
      sortOrder: 10,
      active: true,
      version: 1,
      updatedAt: '2026-12-27T00:00:00Z',
    },
  ];
  const savedPayloads: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/resources') && options?.method === 'POST') {
      const payload = JSON.parse(String(options.body));
      savedPayloads.push(payload);
      const created = { ...payload, id: 'r-new', version: 1, updatedAt: '2026-12-27T00:00:00Z' };
      store = [...store, created];
      return response(created, 201);
    }
    return response({ items: store });
  }));

  const user = userEvent.setup();
  render(<Resources canEdit csrfToken="csrf-admin" expired={() => false} t={t} />);

  // Existing rich-text card renders formatted link and colored span
  const richLink = await screen.findByRole('link', { name: 'Entry form' });
  expect(richLink).toHaveAttribute('href', 'https://dikwing.com.hk/');
  expect(screen.getByText('Registration open')).toBeVisible();

  // Admin creates a new CMS resource using toolbar hyperlink insertion
  await user.click(screen.getByRole('button', { name: 'Add resource' }));
  await user.type(screen.getByLabelText('Title'), 'Summer Gala Rules');
  await user.click(screen.getByRole('button', { name: 'Link' }));
  const linkBar = screen.getByRole('region', { name: 'Insert hyperlink' });
  await user.type(within(linkBar).getByLabelText('Link label'), 'LCSD Pool Timetable');
  await user.clear(within(linkBar).getByLabelText('Link URL (https://…)'));
  await user.type(within(linkBar).getByLabelText('Link URL (https://…)'), 'https://www.lcsd.gov.hk/clpss/tc/webApp/Swimming.do?swpId=25');
  await user.click(within(linkBar).getByRole('button', { name: 'Insert link' }));

  await user.click(screen.getByRole('button', { name: 'Save resource' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Resource added.'));
  expect(savedPayloads).toHaveLength(1);
  expect(String(savedPayloads[0].body)).toContain('https://www.lcsd.gov.hk/clpss/tc/webApp/Swimming.do?swpId=25');
  expect(String(savedPayloads[0].body)).toContain('LCSD Pool Timetable');
  expect(screen.getByRole('link', { name: 'LCSD Pool Timetable' })).toHaveAttribute('href', 'https://www.lcsd.gov.hk/clpss/tc/webApp/Swimming.do?swpId=25');
});
