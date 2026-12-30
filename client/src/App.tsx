import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router';
import { Alert, Button } from '@mui/material';
import Loading from './Loading';
import { currentUser, feedback, type User } from './api';
import Account from './Account';
import Dashboard from './Dashboard';

const NoteEditor = lazy(() => import('./NoteEditor'));
const AuthForm = lazy(() => import('./AuthForm'));
const key = ['session'];
type Session = { user: User | null; notice?: string };

export default function App({ name = 'My Notes' }: { name?: string }) {
  const client = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);
  const leaveDraftRef = useRef<null | (() => boolean)>(null);
  const updates = useRef<BroadcastChannel | null>(null);
  const session = useQuery({
    queryKey: key,
    retry: false,
    networkMode: 'always',
    queryFn: async ({ signal }): Promise<Session> => {
      try {
        const user = await currentUser(signal);
        signal.throwIfAborted();
        const prior = client.getQueryData<Session>(key);
        if (prior?.user?.id !== user?.id) clearPrivateData();
        if (!user && prior?.user)
          return {
            user,
            notice: 'My session expired. I need to sign in again.',
          };
        return { user, notice: user ? undefined : prior?.notice };
      } catch (error) {
        throw signal.aborted ? signal.reason : error;
      }
    },
  });

  function clearPrivateData() {
    client.removeQueries({
      predicate: (query) => query.queryKey[0] !== key[0],
    });
    client.getMutationCache().clear();
  }

  const refreshSession = useCallback(() => {
    // An invalidation alone can reuse an in-flight initial /me request.
    void client
      .cancelQueries({ queryKey: key })
      .then(() => client.invalidateQueries({ queryKey: key }));
  }, [client]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('notes-session');
    updates.current = channel;
    channel.onmessage = refreshSession;
    return () => {
      updates.current = null;
      channel.close();
    };
  }, [refreshSession]);

  function changeSession(user: User | null, notice?: string) {
    void client.cancelQueries({ queryKey: key });
    clearPrivateData();
    client.setQueryData<Session>(key, { user, notice });
    updates.current?.postMessage('changed');
  }

  const user = session.data?.user;
  return (
    <div className={user ? 'shell signed-in' : 'shell'}>
      <header>
        <div className="brand">
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <rect
              x="3"
              y="5"
              width="25"
              height="28"
              rx="6"
              fill="#a9bcff"
              transform="rotate(-10 15 19)"
            />
            <rect x="8" y="2" width="25" height="29" rx="6" fill="#3356dc" />
            <path
              d="M14 11h13M14 16h13M14 21h7"
              stroke="white"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          {name}
        </div>
        {user && !session.isError ? (
          <Account
            key={user.id}
            user={user}
            busy={loggingOut}
            setBusy={setLoggingOut}
            onAccountChange={refreshSession}
            canExit={() => leaveDraftRef.current?.() ?? true}
            onExit={(notice) => changeSession(null, notice)}
          />
        ) : (
          <span className="private">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <rect x="5" y="10" width="14" height="11" rx="3" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
            </svg>
            Private workspace
          </span>
        )}
      </header>
      <main>
        {session.isPending ? (
          <Loading label="Checking my session" />
        ) : session.isError ? (
          <Alert
            severity="error"
            action={
              <Button
                disabled={session.isFetching}
                onClick={() => void session.refetch()}
              >
                Retry
              </Button>
            }
          >
            {feedback(session.error)}
          </Alert>
        ) : null}
        {/* Keep the owner-keyed draft mounted but private until retry succeeds. */}
        {session.data && (
          <div hidden={session.isError} className="session-content">
            <Suspense fallback={<Loading label="Loading page" />}>
              <Routes>
                {user ? (
                  <>
                    <Route
                      path="/notes"
                      element={
                        <Dashboard
                          key={user.id}
                          userId={user.id}
                          onAccountChange={refreshSession}
                        />
                      }
                    />
                    {['/notes/new', '/notes/:id/edit'].map((path) => (
                      <Route
                        key={path}
                        path={path}
                        element={
                          <NoteEditor
                            key={user.id}
                            owner={user.id}
                            leaveDraftRef={leaveDraftRef}
                            onSessionChange={refreshSession}
                            loggingOut={loggingOut}
                            sessionHidden={session.isError}
                          />
                        }
                      />
                    ))}
                  </>
                ) : (
                  ['login', 'register'].map((path) => (
                    <Route
                      key={path}
                      path={'/' + path}
                      element={
                        <AuthForm
                          key={path}
                          signup={path === 'register'}
                          notice={session.data.notice}
                          onLogin={changeSession}
                        />
                      }
                    />
                  ))
                )}
                <Route
                  path="*"
                  element={<Navigate replace to={user ? '/notes' : '/login'} />}
                />
              </Routes>
            </Suspense>
          </div>
        )}
      </main>
    </div>
  );
}
