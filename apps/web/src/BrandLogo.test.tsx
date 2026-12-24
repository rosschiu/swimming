import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import BrandLogo from './BrandLogo';

const t = (en: string, _zh: string) => en;
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.unstubAllGlobals();
});

it('renders a non-editable brand link for non-admin users without fetching', () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  render(<BrandLogo editable={false} expired={() => false} t={t} />);
  expect(screen.getByRole('link', { name: 'SwimCoach Pro' })).toHaveAttribute('href', '/');
  expect(screen.queryByRole('button', { name: 'Edit school logo' })).not.toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('lets an administrator upload a logo and reset to the default icon', async () => {
  const fetchMock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    const path = String(input);
    if (path === '/api/v1/branding') return response({ hasLogo: false, logoUrl: '/api/v1/branding/logo?v=default', version: 'default' });
    if (path === '/api/v1/branding/logo' && options?.method === 'PUT') {
      return response({ hasLogo: true, logoUrl: '/api/v1/branding/logo?v=abc123', version: 'abc123' });
    }
    if (path === '/api/v1/branding/logo' && options?.method === 'DELETE') {
      return response({ hasLogo: false, logoUrl: '/api/v1/branding/logo?v=default', version: 'default' });
    }
    return response({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();

  render(<BrandLogo editable csrfToken="csrf-admin" expired={() => false} t={t} />);
  const editButton = screen.getByRole('button', { name: 'Edit school logo' });
  await user.click(editButton);
  expect(await screen.findByRole('dialog', { name: 'School logo' })).toBeVisible();

  const fileInput = screen.getByLabelText('Choose logo image');
  const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'club-logo.png', { type: 'image/png' });
  await user.upload(fileInput, pngFile);
  await user.click(screen.getByRole('button', { name: 'Save logo' }));

  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('School logo updated.'));
  const putCall = fetchMock.mock.calls.find(([url, init]) => String(url) === '/api/v1/branding/logo' && init?.method === 'PUT');
  expect(putCall?.[1]?.headers).toEqual({ 'Content-Type': 'image/png', 'X-CSRF-Token': 'csrf-admin' });

  const headerImg = editButton.querySelector('img');
  expect(headerImg).toHaveAttribute('src', '/api/v1/branding/logo?v=abc123');

  await user.click(screen.getByRole('button', { name: 'Reset to default icon' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Restored the default icon.'));
  expect(editButton.querySelector('img')).toHaveAttribute('src', '/api/v1/branding/logo?v=default');
});

it('rejects oversized logo files on the client before uploading', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response({ hasLogo: false, logoUrl: '/api/v1/branding/logo?v=default', version: 'default' })));
  const user = userEvent.setup();
  render(<BrandLogo editable csrfToken="csrf-admin" expired={() => false} t={t} />);
  await user.click(screen.getByRole('button', { name: 'Edit school logo' }));
  const huge = new File([new Uint8Array(2 * 1024 * 1024 + 10)], 'huge.png', { type: 'image/png' });
  await user.upload(screen.getByLabelText('Choose logo image'), huge);
  expect(screen.getByRole('alert')).toHaveTextContent('Logo image must be 2 MB or smaller.');
  expect(screen.getByRole('button', { name: 'Save logo' })).toBeDisabled();
});
