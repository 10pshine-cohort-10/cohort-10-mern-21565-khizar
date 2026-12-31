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
  revision: 'a'.repeat(64),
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
    expect(await screen.findByRole('heading', { name: 'New note' })).toBe(
      document.activeElement,
    );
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
      .mockResolvedValueOnce(
        response({
          note: {
            ...note,
            title: 'Earlier note',
            contentHtml: '<p>Original</p>',
          },
        }),
      )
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
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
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

it('moves through formatting with arrows and tabs directly to the note body', async () => {
  try {
    const user = open('/notes/new');
    const title = await screen.findByLabelText('Note title');
    const bold = await screen.findByRole('button', { name: 'Bold' });
    const body = screen.getByRole('textbox', { name: 'Note body' });
    await user.click(title);
    await user.tab();
    expect(document.activeElement).toBe(bold);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Redo' }),
    );
    await user.keyboard('{ArrowRight}{ArrowRight}');
    const italic = screen.getByRole('button', { name: 'Italic' });
    expect(document.activeElement).toBe(italic);
    await user.tab();
    expect(document.activeElement).toBe(body);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(italic);
    await user.keyboard('{End}{Home}');
    expect(document.activeElement).toBe(bold);
  } catch (error) {
    throw new Error('Keyboard formatting failed', { cause: error });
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
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(title.getAttribute('aria-describedby')?.split(' ')).toContain(
      screen.getByRole('alert').id,
    );
    await user.type(title, 'Draft');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(title.getAttribute('aria-invalid')).toBe('false');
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
    await screen.findByText('Note saved.');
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
    await screen.findByText('Note saved.');
    await screen.findByText(note.title);
    expect(
      fetchMock.mock.calls.filter(([path]) => path === '/api/notes'),
    ).toHaveLength(1);
  } catch (error) {
    throw new Error('Pending save recovery failed', { cause: error });
  }
});

const editPath = '/notes/' + note.id + '/edit';
const detail = response({
  note: {
    ...note,
    contentHtml: '<h2>Plans</h2><p>Keep <strong>this</strong></p>',
  },
});
const csrf = response({ csrfToken: 'fresh' });
const missing = response({ error: { code: 'NOT_FOUND' } }, 404);

it('locks the editor throughout sign-out and restores the draft after failure', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      );
    const user = open(editPath);
    const title = await screen.findByDisplayValue(note.title);
    const body = screen.getByRole('textbox', { name: 'Note body' });
    await user.type(title, ' draft');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(title.hasAttribute('disabled')).toBe(true);
    expect(body.getAttribute('contenteditable')).toBe('false');
    for (const name of ['Save changes', 'Delete note', 'Bold']) {
      expect(
        screen.getByRole('button', { name }).hasAttribute('disabled'),
      ).toBe(true);
    }
    await user.type(title, ' lost');
    finish(response({ error: { code: 'RATE_LIMITED' } }, 429));
    await screen.findByRole('alert');
    expect(screen.getByDisplayValue(note.title + ' draft')).toBe(title);
    expect(body.getAttribute('contenteditable')).toBe('true');
    await user.type(title, ' resumed');
    expect(screen.getByDisplayValue(note.title + ' draft resumed')).toBe(title);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } catch (error) {
    throw new Error('Editor sign-out lock failed', { cause: error });
  } finally {
    confirm.mockRestore();
  }
});

it('loads formatting, retains failed edits and patches only the changed title', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(csrf)
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(
        response({ ...empty, items: [{ ...note, title: 'Revised' }] }),
      );
    const user = open(editPath);
    const title = await screen.findByDisplayValue(note.title);
    const body = await screen.findByRole('textbox', { name: 'Note body' });
    expect(body.querySelector('strong')?.textContent).toBe('this');
    expect(body.querySelector('h2')?.textContent).toBe('Plans');
    await user.clear(title);
    await user.type(title, 'Revised');
    const save = screen.getByRole('button', { name: 'Save changes' });
    await user.click(save);
    await screen.findByRole('alert');
    expect(screen.getByDisplayValue('Revised')).toBe(title);
    await user.dblClick(save);
    expect(save.hasAttribute('disabled')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls[5]).toEqual([
      '/api/notes/' + note.id,
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ title: 'Revised' }),
        headers: expect.objectContaining({
          'X-Expected-User-Id': account.id,
          'X-CSRF-Token': 'fresh',
        }),
      }),
    ]);
    finish(response({ note: { ...note, title: 'Revised' } }));
    await screen.findByRole('heading', { name: 'Revised' });
    expect(fetchMock.mock.calls[6][0]).toBe('/api/notes?page=1&pageSize=6');
  } catch (error) {
    throw new Error('Edit retry failed', { cause: error });
  }
});

it('requires confirmation, permits cancellation and retries a failed deletion only on request', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(csrf)
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(response(empty));
    const user = open(editPath);
    const remove = await screen.findByRole('button', { name: 'Delete note' });
    await user.click(remove);
    await user.click(await screen.findByRole('button', { name: 'Keep note' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await user.click(
      await screen.findByRole('button', { name: 'Delete note' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Delete permanently' }),
    );
    await screen.findByRole('alert');
    expect(screen.getByDisplayValue(note.title)).toBeTruthy();
    await user.click(
      await screen.findByRole('button', { name: 'Delete note' }),
    );
    const confirm = await screen.findByRole('button', {
      name: 'Delete permanently',
    });
    await user.dblClick(confirm);
    expect(confirm.hasAttribute('disabled')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls[5]).toEqual([
      '/api/notes/' + note.id,
      expect.objectContaining({
        method: 'DELETE',
        body: undefined,
        headers: expect.objectContaining({
          'X-Expected-Revision': note.revision,
        }),
      }),
    ]);
    finish(response(undefined, 204));
    await screen.findByText('Note deleted.');
    await screen.findByText('No notes yet');
    expect(screen.queryByDisplayValue(note.title)).toBeNull();
  } catch (error) {
    throw new Error('Delete confirmation failed', { cause: error });
  }
});

it('offers a way back when a requested note is missing after retry', async () => {
  try {
    let finish: (value: Response) => void = () => {};
    fetchMock
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce(response(empty));
    const user = open(editPath);
    await screen.findByLabelText('Loading my note');
    finish(response({ error: { code: 'DATABASE_UNAVAILABLE' } }, 503));
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText('Note unavailable');
    expect(screen.queryByLabelText('Note title')).toBeNull();
    await user.click(screen.getByText('Back to my notes'));
    await screen.findByText('No notes yet');
  } catch (error) {
    throw new Error('Missing note recovery failed', { cause: error });
  }
});

it('preserves the draft and prevents another stale deletion after a conflict', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(
        response({ error: { code: 'NOTE_CHANGED' } }, 409),
      );
    const user = open(editPath);
    await user.type(await screen.findByDisplayValue(note.title), ' draft');
    const remove = screen.getByRole('button', { name: 'Delete note' });
    await user.click(remove);
    await user.click(
      await screen.findByRole('button', { name: 'Delete permanently' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('reopen');
    expect(screen.getByDisplayValue(note.title + ' draft')).toBeTruthy();
    expect(remove.hasAttribute('disabled')).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Save changes' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } catch (error) {
    throw new Error('Stale deletion recovery failed', { cause: error });
  }
});

it('keeps local changes readable when another session removes the note', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(missing);
    const user = open(editPath);
    const title = await screen.findByDisplayValue(note.title);
    await user.type(title, ' updated');
    const pageKey = noteKeys.page(account.id, 1);
    client.setQueryData(pageKey, empty);
    const save = screen.getByRole('button', { name: 'Save changes' });
    await user.click(save);
    expect((await screen.findByRole('alert')).textContent).toContain('deleted');
    expect(client.getQueryState(pageKey)?.isInvalidated).toBe(true);
    expect(
      client.getQueryState(noteKeys.detail(account.id, note.id))?.isInvalidated,
    ).toBe(false);
    fetchMock.mockResolvedValueOnce(missing);
    await act(() =>
      client.refetchQueries({
        queryKey: noteKeys.all(account.id),
        type: 'active',
        stale: true,
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(screen.getByDisplayValue(note.title + ' updated')).toBeTruthy();
    expect(save.hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByText('Keep writing'));
    expect(screen.getByDisplayValue(note.title + ' updated')).toBeTruthy();
  } catch (error) {
    throw new Error('Concurrent removal failed', { cause: error });
  }
});

it('rechecks expired authentication before returning to login', async () => {
  try {
    const expired = response({ error: { code: 'UNAUTHENTICATED' } }, 401);
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(expired);
    const user = open(editPath);
    await user.type(await screen.findByDisplayValue(note.title), ' updated');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/session expired/);
    await screen.findByLabelText('Password');
    expect(
      client.getQueryData(noteKeys.detail(account.id, note.id)),
    ).toBeUndefined();
  } catch (error) {
    throw new Error('Session expiry handling failed', { cause: error });
  }
});

it('requires a fresh review and confirmation after a conflicting delete, then clears the workspace on logout', async () => {
  try {
    const latest = {
      ...note,
      title: 'Revised elsewhere',
      revision: 'b'.repeat(64),
    };
    const page = (item: typeof note) => response({ ...empty, items: [item] });
    fetchMock
      .mockResolvedValueOnce(page(note))
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(response({ error: { code: 'NOTE_CHANGED' } }, 409))
      .mockResolvedValueOnce(page(latest))
      .mockResolvedValueOnce(
        response({ note: { ...latest, contentHtml: '<p>New text</p>' } }),
      )
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(response(undefined, 204))
      .mockResolvedValueOnce(response(empty))
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(response(undefined, 204));

    const user = open();
    const deletes = () =>
      fetchMock.mock.calls.filter(
        ([, options]) => options?.method === 'DELETE',
      );
    await user.click(
      await screen.findByRole('link', { name: 'Edit ' + note.title }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Delete note' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Delete permanently' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('reopen');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await user.click(
      await screen.findByRole('link', { name: 'Edit ' + latest.title }),
    );
    await screen.findByText('New text');
    await user.click(
      await screen.findByRole('button', { name: 'Delete note' }),
    );
    expect((await screen.findByRole('dialog')).textContent).toContain(
      latest.title,
    );
    expect(deletes()).toHaveLength(1);
    await user.click(
      await screen.findByRole('button', { name: 'Delete permanently' }),
    );
    await screen.findByText('No notes yet');
    expect(deletes().map(([, options]) => options?.headers)).toEqual(
      [note, latest].map(({ revision }) =>
        expect.objectContaining({ 'X-Expected-Revision': revision }),
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByLabelText('Password');
    expect(
      client.getQueriesData({ queryKey: noteKeys.all(account.id) }),
    ).toHaveLength(0);
  } catch (error) {
    throw new Error('Conflict and logout journey failed', { cause: error });
  }
});

it('refuses a mismatched note response and retries the requested ID without showing other content', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(
        response({
          note: {
            ...note,
            id: '2'.repeat(24),
            contentHtml: '<p>Unexpected private text</p>',
          },
        }),
      )
      .mockResolvedValueOnce(detail);
    const user = open(editPath);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByText('Unexpected private text')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
    await user.click(retry);
    await screen.findByDisplayValue(note.title);
    expect(fetchMock.mock.calls.slice(1).map(([url]) => url)).toEqual(
      Array(2).fill('/api/notes/' + note.id),
    );
  } catch (error) {
    throw new Error('Detail recovery failed', { cause: error });
  }
});

it('avoids a write for whitespace-only edits and saves the corrected title on retry', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(csrf)
      .mockResolvedValueOnce(response({ note: { id: note.id } }))
      .mockResolvedValueOnce(
        response({ ...empty, items: [{ ...note, title: 'Corrected' }] }),
      );
    const user = open(editPath);
    const title = await screen.findByDisplayValue(note.title);
    await user.type(title, '  ');
    const save = screen.getByRole('button', { name: 'Save changes' });
    await user.click(save);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'no changes',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await user.clear(title);
    await user.type(title, 'Corrected');
    await user.click(save);
    await screen.findByText('Corrected');
    expect(fetchMock.mock.calls[3][1]?.body).toBe(
      JSON.stringify({ title: 'Corrected' }),
    );
  } catch (error) {
    throw new Error('No-op edit recovery failed', { cause: error });
  }
});
