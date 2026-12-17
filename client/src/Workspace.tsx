import { useState } from 'react';
import { Alert, Button } from '@mui/material';
import { ApiError, feedback, submitAuth, type User } from './api';

export default function Workspace({
  user,
  onExit,
  onAccountChange,
}: {
  user: User;
  onAccountChange: () => void;
  onExit: (notice: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function logout() {
    setBusy(true);
    try {
      await submitAuth('logout', user.id);
      onExit('I’ve signed out.');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED')
        onExit(error.message);
      else {
        setError(feedback(error));
        if (
          error instanceof ApiError &&
          (error.code === 'ACCOUNT_CHANGED' || error.code === 'INVALID_CSRF')
        )
          onAccountChange();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <aside className="art" aria-hidden="true">
        <img src="/journal.svg" alt="" />
      </aside>
      <div className="form-side">
        <h1>My workspace</h1>
        <p>
          I’m signed in as <strong>{user.displayName}</strong>.<br />
          {user.email}
        </p>
        {error && <Alert severity="error">{error}</Alert>}
        <Button variant="outlined" disabled={busy} onClick={logout}>
          {busy ? 'Signing out…' : 'Sign out'}
        </Button>
      </div>
    </section>
  );
}
