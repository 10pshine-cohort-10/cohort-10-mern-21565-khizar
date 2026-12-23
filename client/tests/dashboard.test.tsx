import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../src/App';
import { noteKeys } from '../src/api';

const originalFetch = globalThis.fetch;
const fetchMock = jest.fn<typeof fetch>();
const account = { id: 'abc', displayName: 'Jamie', email: 'jamie@example.com' };
const note = {
  id: '1'.repeat(24),
  title: 'Weekly plan',
  preview: '<img src=x onerror=alert(1)>',
  createdAt: '2026-10-01T09:00:00.000Z',
  updatedAt: '2026-10-10T10:00:00.000Z',
};
function response(body: unknown, status = 200) {
  return {
    status,
    ok: status === 200,
    json: () => Promise.resolve(body),
  } as Response;
}
const empty = { items: [], page: 1, pageSize: 6, hasMore: false };
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  globalThis.fetch = fetchMock
    .mockReset()
    .mockResolvedValueOnce(response({ user: account }));
});
afterEach(() => {
  cleanup();
  client.clear();
  globalThis.fetch = originalFetch;
});

function open(path = '/notes') {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

it('shows loading, a private empty dashboard and the create destination', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValue(response(empty));
    const user = open();
    await screen.findByText('Loading my notes…');
    finish(response(empty));
    await screen.findByText('No notes yet');
    expect(screen.getByText(account.email)).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    await user.click(screen.getByRole('link', { name: /New note/ }));
    expect(await screen.findByText(/editor is coming soon/)).toBeTruthy();
    await user.click(screen.getByText('Back to my notes'));
    await screen.findByText('No notes yet');
  } catch (error) {
    throw new Error('Empty dashboard failed', { cause: error });
  }
});

it('renders plain text and timestamps, with separate pages and return navigation', async () => {
  try {
    const first = response({ ...empty, items: [note], hasMore: true });
    const second = response({
      ...empty,
      page: 2,
      items: [{ ...note, title: 'Earlier note', preview: '' }],
    });
    fetchMock
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(second)
      .mockResolvedValue(first);
    const user = open();
    expect(
      (await screen.findByText(note.preview)).querySelector('img'),
    ).toBeNull();
    expect(screen.getByText(/^Updated /).getAttribute('datetime')).toBe(
      note.updatedAt,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/notes?page=1&pageSize=6',
      expect.objectContaining({
        credentials: 'include',
        headers: { 'X-Expected-User-Id': account.id },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'List view' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Earlier note');
    expect(screen.getByText('No preview text')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(fetchMock.mock.calls[2][0]).toBe('/api/notes?page=2&pageSize=6');
    expect(client.getQueryData(noteKeys.page(account.id, 1))).toBeDefined();
    expect(client.getQueryData(noteKeys.page(account.id, 2))).toBeDefined();
    await user.click(screen.getByRole('link', { name: /Edit Earlier note/ }));
    await screen.findByRole('heading', { name: 'Edit note' });
    await user.click(screen.getByText('Back to my notes'));
    await screen.findByText('Page 2');
    expect(
      screen
        .getByRole('button', { name: 'List view' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await screen.findByText(note.title);
  } catch (error) {
    throw new Error('Dashboard pagination failed', { cause: error });
  }
});

it('recovers from a failed request and handles an empty later page', async () => {
  try {
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ ...empty, page: 2 }))
      .mockResolvedValueOnce(response(empty));
    const user = open('/notes?page=2');
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    await user.click(await screen.findByText('Back to the first page'));
    await screen.findByText('No notes yet');
    expect(fetchMock.mock.calls[2][0]).toEqual(fetchMock.mock.calls[1][0]);
  } catch (error) {
    throw new Error('Dashboard recovery failed', { cause: error });
  }
});

it('rechecks the session and isolates results after an account switch', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(
        response({ error: { code: 'ACCOUNT_CHANGED' } }, 409),
      )
      .mockResolvedValueOnce(
        response({ user: { ...account, id: 'def', displayName: 'Robin' } }),
      )
      .mockResolvedValueOnce(response({ ...empty, items: [note] }));
    open();
    await screen.findByText(note.title);
    expect(screen.getByText('Robin')).toBeTruthy();
    expect(client.getQueryData(noteKeys.page(account.id, 1))).toBeUndefined();
    expect(client.getQueryData(noteKeys.page('def', 1))).toBeDefined();
  } catch (error) {
    throw new Error('Dashboard account reconciliation failed', {
      cause: error,
    });
  }
});
