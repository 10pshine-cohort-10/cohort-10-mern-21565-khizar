import { useState } from 'react';
import { Alert, Button } from '@mui/material';
import { ApiError, feedback, submitAuth, type User } from './api';

export default function Account({
  user,
  onExit,
  canExit,
  busy,
  setBusy,
  onAccountChange,
}: {
  user: User;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onAccountChange: () => void;
  canExit: () => boolean;
  onExit: (notice: string) => void;
}) {
  const [error, setError] = useState('');
  async function logout() {
    if (busy || !canExit()) return;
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
    <div className="account">
      <span className="avatar" aria-hidden="true">
        {Array.from(user.displayName)[0]?.toUpperCase()}
      </span>
      <div className="identity">
        <strong>{user.displayName}</strong>
        <span>{user.email}</span>
      </div>
      <Button variant="outlined" disabled={busy} onClick={logout}>
        {busy ? 'Signing out…' : 'Sign out'}
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
    </div>
  );
}
