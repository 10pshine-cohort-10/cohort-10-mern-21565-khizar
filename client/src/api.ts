import { z } from 'zod';

const userResponse = z.object({
  user: z.object({
    id: z.string().min(1),
    displayName: z.string(),
    email: z.string(),
  }),
});
export type User = z.infer<typeof userResponse>['user'];
const csrfResponse = z.object({ csrfToken: z.string().min(1) });
const messages = {
  ACCOUNT_CHANGED:
    'My signed-in account changed. I need to check which account is active.',
  INVALID_CREDENTIALS: 'I couldn’t sign in with that email and password.',
  CONFLICT: 'I already have an account with this email. I can sign in instead.',
  RATE_LIMITED:
    'I’ve made too many requests. I can try again in a few minutes.',
  INVALID_CSRF: 'My security token changed. Please try again.',
  UNAUTHENTICATED: 'My session expired. I need to sign in again.',
  PAYLOAD_TOO_LARGE:
    'My note is too large. I need to shorten it before saving.',
  VALIDATION_ERROR: 'I need to check the details and try again.',
  UNAVAILABLE: 'I couldn’t reach My Notes. Please try again.',
};

export class ApiError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
  }
}

export function feedback(error: unknown) {
  return error instanceof ApiError ? error.message : messages.UNAVAILABLE;
}

async function request(path: string, init: RequestInit): Promise<unknown> {
  try {
    const response = await fetch('/api/' + path, {
      ...init,
      credentials: 'include',
    });
    if (response.status === 204) return;
    const data: unknown = await response.json();
    if (response.ok) return data;
    const code = z
      .object({ error: z.object({ code: z.string() }) })
      .safeParse(data).data?.error.code;
    throw new ApiError(
      code && Object.hasOwn(messages, code)
        ? (code as keyof typeof messages)
        : 'UNAVAILABLE',
    );
  } catch (error) {
    if (error instanceof ApiError || init.signal?.aborted) throw error;
    throw new ApiError('UNAVAILABLE');
  }
}

export function currentUser(signal: AbortSignal) {
  return request('auth/me', { signal })
    .then((data) => userResponse.parse(data).user)
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED')
        return null;
      throw error;
    });
}

// Every write gets a fresh session token. Never replay a rejected write.
export function submitAuth(
  ...[action, input]:
    | [
        'login' | 'register',
        { email: string; password: string; displayName?: string },
      ]
    | ['logout', User['id']]
) {
  return request('auth/csrf', {})
    .then((data) =>
      request('auth/' + action, {
        method: 'POST',
        headers: {
          'X-CSRF-Token': csrfResponse.parse(data).csrfToken,
          'Content-Type': 'application/json',
          ...(action === 'logout' ? { 'X-Expected-User-Id': input } : {}),
        },
        body: JSON.stringify(action === 'logout' ? {} : input),
      }),
    )
    .then((data) =>
      action === 'logout' ? null : userResponse.parse(data).user,
    );
}

const notePage = z.object({
  items: z.array(
    z.object({
      id: z.string().regex(/^[a-f0-9]{24}$/i),
      title: z.string(),
      preview: z.string(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  hasMore: z.boolean(),
});
export type NoteSummary = z.infer<typeof notePage>['items'][number];
export const pageSize = 6;
export const noteKeys = {
  all: (owner: string) => ['notes', owner] as const,
  page: (owner: string, page: number) =>
    [...noteKeys.all(owner), 'list', page, pageSize] as const,
};
export function listNotes(owner: string, page: number, signal: AbortSignal) {
  return request(`notes?page=${page}&pageSize=${pageSize}`, {
    signal,
    headers: { 'X-Expected-User-Id': owner },
  }).then((data) => notePage.parse(data));
}

export const draftSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'My note needs a title.')
    .max(200, 'My title can have up to 200 characters.'),
  contentHtml: z
    .string()
    .max(50000, 'My formatted note can have up to 50,000 characters.'),
});
export type Draft = z.infer<typeof draftSchema>;
const createdNote = z.object({
  note: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/i) }),
});

export function createNote(owner: string, draft: Draft, signal: AbortSignal) {
  return request('auth/csrf', { signal })
    .then((data) =>
      request('notes', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfResponse.parse(data).csrfToken,
          'X-Expected-User-Id': owner,
        },
        body: JSON.stringify(draft),
      }),
    )
    .then((data) => createdNote.parse(data).note);
}
