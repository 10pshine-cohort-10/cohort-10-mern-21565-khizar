import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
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
    ok: status >= 200 && status < 300,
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
      <RouterProvider
        router={createMemoryRouter([{ path: '*', element: <App /> }], {
          initialEntries: [path],
        })}
      />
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
    await screen.findByRole('heading', { name: 'New note' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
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

it('requires a title and confirms before discarding an unsaved note', async () => {
  try {
    fetchMock.mockResolvedValue(response(empty));
    const user = open('/notes/new?page=3&view=list');
    const title = await screen.findByLabelText('Note title');
    await user.type(title, '   ');
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'needs a title',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.type(title, 'Draft');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByText('Keep writing'));
    expect((title as HTMLInputElement).value.trim()).toBe('Draft');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByText('Discard note'));
    await screen.findByText('No notes on this page');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/notes?page=3&pageSize=6');
  } catch (error) {
    throw new Error('Draft cancellation failed', { cause: error });
  }
});

it('retains a failed draft, prevents duplicate submissions and invalidates cached pages after save', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockResolvedValueOnce(response({ csrfToken: 'first' }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ csrfToken: 'fresh' }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(response({ ...empty, items: [note] }));
    const user = open('/notes/new');
    const title = await screen.findByLabelText('Note title');
    client.setQueryData(noteKeys.page(account.id, 2), empty);
    client.setQueryData(noteKeys.page('other', 2), empty);
    await user.type(title, '  Weekly plan  ');
    const save = screen.getByRole('button', { name: 'Save note' });
    await user.click(save);
    await screen.findByRole('alert');
    expect((title as HTMLInputElement).value.trim()).toBe(note.title);
    await user.dblClick(save);
    expect(save.hasAttribute('disabled')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[4]).toEqual([
      '/api/notes',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({
          'X-CSRF-Token': 'fresh',
          'X-Expected-User-Id': account.id,
        }),
        body: JSON.stringify({ title: note.title, contentHtml: '' }),
      }),
    ]);
    finish(response({ note: { id: note.id } }, 201));
    await screen.findByText(note.title);
    expect(
      client.getQueryState(noteKeys.page(account.id, 2))?.isInvalidated,
    ).toBe(true);
    expect(client.getQueryState(noteKeys.page('other', 2))?.isInvalidated).toBe(
      false,
    );
  } catch (error) {
    throw new Error('Note save failed', { cause: error });
  }
});

it('keeps a private draft through a failed session check only for its original owner', async () => {
  try {
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ user: account }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(
        response({ user: { ...account, id: 'other', displayName: 'Sam' } }),
      );
    const user = open('/notes/new');
    const title = await screen.findByRole('textbox', { name: 'Note title' });
    const body = await screen.findByRole('textbox', { name: 'Note body' });
    await user.type(title, 'My private draft');
    await act(() => client.invalidateQueries({ queryKey: ['session'] }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(account.email)).toBeNull();
    await user.click(retry);
    expect(await screen.findByRole('textbox', { name: 'Note title' })).toBe(
      title,
    );
    expect(screen.getByDisplayValue('My private draft')).toBe(title);
    expect(screen.getByRole('textbox', { name: 'Note body' })).toBe(body);
    await act(() => client.invalidateQueries({ queryKey: ['session'] }));
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText('Sam');
    expect(screen.queryByDisplayValue('My private draft')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Note body' })).not.toBe(body);
  } catch (error) {
    throw new Error('Draft session recovery failed', { cause: error });
  }
});

it('does not abort an in-flight save when a session recheck fails', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockResolvedValueOnce(response({ csrfToken: 'fresh' }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ user: account }))
      .mockResolvedValueOnce(response({ ...empty, items: [note] }));
    const user = open('/notes/new');
    await user.type(await screen.findByLabelText('Note title'), note.title);
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    const signal = fetchMock.mock.calls[2][1]?.signal;
    await act(() => client.invalidateQueries({ queryKey: ['session'] }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(signal?.aborted).toBe(false);
    await user.click(retry);
    await screen.findByRole('button', { name: 'Saving…' });
    finish(response({ note: { id: note.id } }, 201));
    await screen.findByText(note.title);
    expect(
      fetchMock.mock.calls.filter(([path]) => path === '/api/notes'),
    ).toHaveLength(1);
  } catch (error) {
    throw new Error('Pending save recovery failed', { cause: error });
  }
});
