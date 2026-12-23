import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../src/App';

const account = { id: '1', displayName: 'Alex', email: 'alex@example.com' };
const originalFetch = globalThis.fetch;
const fetchMock = jest.fn<typeof fetch>();
let client: QueryClient;
function response(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}
const anonymous = response(401, { error: { code: 'UNAUTHENTICATED' } });
const authenticated = response(200, { user: account });
const token = response(200, { csrfToken: 'fresh' });

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  fetchMock.mockReset();
  globalThis.fetch = (url, init) =>
    String(url).startsWith('/api/notes?')
      ? Promise.resolve(
          response(200, { items: [], page: 1, pageSize: 6, hasMore: false }),
        )
      : fetchMock(url, init);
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
async function fill(user: ReturnType<typeof userEvent.setup>) {
  try {
    await user.type(
      await screen.findByLabelText('Email address'),
      account.email,
    );
    await user.type(screen.getByLabelText('Password'), 'long enough password');
  } catch (error) {
    throw new Error('Could not fill form', { cause: error });
  }
}

it('waits for session restoration before deciding whether to redirect', async () => {
  try {
    fetchMock.mockResolvedValueOnce(authenticated);
    open('/login');
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(await screen.findByText(account.displayName)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  } catch (error) {
    throw new Error('Session restore failed', { cause: error });
  }
});

it('protects the workspace and validates fields before requesting a token', async () => {
  try {
    fetchMock.mockResolvedValueOnce(anonymous);
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/valid email address/)).toBeTruthy();
    expect(screen.getByText(/at least 12/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } catch (error) {
    throw new Error('Form validation failed', { cause: error });
  }
});

it('registers, then signs in with a new CSRF token and no extra fields', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(anonymous)
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(authenticated)
      .mockResolvedValueOnce(response(200, { csrfToken: 'new' }))
      .mockResolvedValueOnce(authenticated);
    const user = open();
    await user.click(
      await screen.findByRole('link', { name: 'Create an account' }),
    );
    await user.type(
      await screen.findByLabelText('Display name'),
      account.displayName,
    );
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/account is ready/)).toBeTruthy();
    expect(fetchMock.mock.calls[2][0]).toBe('/api/auth/register');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(account.displayName)).toBeTruthy();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
        headers: expect.objectContaining({ 'X-CSRF-Token': 'new' }),
        body: JSON.stringify({
          email: account.email,
          password: 'long enough password',
        }),
      }),
    );
    expect(localStorage.length).toBe(0);
  } catch (error) {
    throw new Error('Registration or login failed', { cause: error });
  }
});

it('shows safe feedback for a failed login without replaying credentials', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(anonymous)
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(
        response(401, {
          error: { code: 'INVALID_CREDENTIALS', message: 'internal detail' },
        }),
      );
    const user = open();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'couldn’t sign in',
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  } catch (error) {
    throw new Error('Login feedback failed', { cause: error });
  }
});

it('clears private data on logout only after server confirmation', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(authenticated)
      .mockResolvedValueOnce(token)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(response(204));
    const user = open();
    const logout = await screen.findByRole('button', { name: 'Sign out' });
    client.setQueryData(['notes'], ['private']);
    await user.click(logout);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(client.getQueryData(['notes'])).toBeDefined();
    await user.click(logout);
    expect(await screen.findByLabelText('Password')).toBeTruthy();
    expect(client.getQueryData(['notes'])).toBeUndefined();
    expect(fetchMock.mock.calls[3][0]).toBe('/api/auth/logout/csrf');
    expect(fetchMock.mock.calls[4][0]).toBe('/api/auth/logout');
  } catch (error) {
    throw new Error('Logout failed', { cause: error });
  }
});

it('removes cached notes on account changes and reports an expired session', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(authenticated)
      .mockResolvedValueOnce(
        response(200, { user: { ...account, id: '2', displayName: 'Sam' } }),
      )
      .mockResolvedValueOnce(anonymous);
    open();
    await screen.findByText('Alex');
    client.setQueryData(['notes'], ['private']);
    await act(() => client.invalidateQueries());
    expect(await screen.findByText('Sam')).toBeTruthy();
    expect(client.getQueryData(['notes'])).toBeUndefined();
    client.setQueryData(['notes'], ['other']);
    await act(() => client.invalidateQueries());
    expect(await screen.findByText(/session expired/)).toBeTruthy();
    expect(screen.queryByText('Sam')).toBeNull();
    expect(client.getQueryData(['notes'])).toBeUndefined();
  } catch (error) {
    throw new Error('Session change failed', { cause: error });
  }
});

it('keeps the workspace hidden when restoration fails and lets me retry', async () => {
  try {
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(authenticated);
    const user = open();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByText('Alex')).toBeNull();
    await user.click(retry);
    expect(await screen.findByText('Alex')).toBeTruthy();
  } catch (error) {
    throw new Error('Session retry failed', { cause: error });
  }
});

it('does not submit registration when the token request fails', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(anonymous)
      .mockResolvedValueOnce(
        response(429, { error: { code: 'RATE_LIMITED' } }),
      );
    const user = open('/register');
    await user.type(await screen.findByLabelText('Display name'), 'Alex');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'too many requests',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } catch (error) {
    throw new Error('Registration failure check failed', { cause: error });
  }
});

it('discards a delayed initial session response after a cross-tab logout', async () => {
  const original = globalThis.BroadcastChannel;
  const channel = { onmessage: () => {}, close: jest.fn() };
  Object.assign(globalThis, { BroadcastChannel: jest.fn(() => channel) });
  try {
    let release: (value: Response) => void = () => {};
    const delayed = new Promise<Response>((resolve) => {
      release = resolve;
    });
    fetchMock.mockReturnValueOnce(delayed).mockResolvedValueOnce(anonymous);
    open();
    const signal = fetchMock.mock.calls[0][1]?.signal;
    act(() => channel.onmessage());
    expect(signal?.aborted).toBe(true);
    await screen.findByLabelText('Password');
    await act(() => {
      release(authenticated);
      return delayed.then(() => {});
    });
    expect(screen.queryByText('Alex')).toBeNull();
    expect(client.getQueryData(['session'])).toMatchObject({ user: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } catch (error) {
    throw new Error('Cross-tab session refresh failed', { cause: error });
  } finally {
    globalThis.BroadcastChannel = original;
  }
});

it('binds logout to the displayed account and refreshes without replay on conflict', async () => {
  try {
    fetchMock
      .mockResolvedValueOnce(authenticated)
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(
        response(409, { error: { code: 'ACCOUNT_CHANGED' } }),
      )
      .mockResolvedValueOnce(
        response(200, { user: { ...account, id: '2', displayName: 'Sam' } }),
      );
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Sam')).toBeTruthy();
    expect(fetchMock.mock.calls[2]).toEqual([
      '/api/auth/logout',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Expected-User-Id': account.id,
          'X-CSRF-Token': 'fresh',
        }),
        body: '{}',
      }),
    ]);
    expect(fetchMock.mock.calls[3][0]).toEqual('/api/auth/me');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } catch (error) {
    throw new Error('Logout identity conflict failed', { cause: error });
  }
});
