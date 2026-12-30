import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import { useBlocker, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@mui/material';
import { ApiError, createNote, draftSchema, feedback, noteKeys } from './api';
import RichTextEditor from './RichTextEditor';

type Props = {
  owner: string;
  leaveDraftRef: RefObject<null | (() => boolean)>;
};

export default function NewNote({ owner, leaveDraftRef }: Props) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [title, setTitle] = useState('');
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const sending = useRef<AbortController | null>(null);
  const saved = useRef(false);
  const dirty = Boolean(title || html);
  const blocker = useBlocker(() => !saved.current && dirty);

  useEffect(() => () => sending.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      if (!saved.current) {
        event.preventDefault();
      }
    }
    leaveDraftRef.current = () =>
      !sending.current &&
      window.confirm('Discard my unsaved note and sign out?');
    window.addEventListener('beforeunload', warn);
    return () => {
      leaveDraftRef.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, leaveDraftRef]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || saved.current) return;
    const parsed = draftSchema.safeParse({ title, contentHtml: html });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    const controller = new AbortController();
    sending.current = controller;
    setPending(true);
    setError('');
    try {
      await createNote(owner, parsed.data, controller.signal);
      if (controller.signal.aborted) return;
      saved.current = true;
      void client.invalidateQueries({ queryKey: noteKeys.all(owner) });
      void navigate(
        params.get('view') === 'list' ? '/notes?view=list' : '/notes',
        { replace: true },
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setError(
        error instanceof ApiError && error.code === 'ACCOUNT_CHANGED'
          ? 'I need to return to the account where I started this note before saving.'
          : feedback(error),
      );
    } finally {
      sending.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <form className="composer" onSubmit={save} noValidate>
      <div className="compose-top">
        <h1>New note</h1>
        <div className="compose-actions">
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              void navigate('/notes' + (params.size ? '?' + params : ''), {
                replace: true,
              })
            }
          >
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={pending}>
            {pending ? 'Saving…' : 'Save note'}
          </Button>
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      <div className="paper">
        <div className="title-line">
          <input
            type="text"
            aria-label="Note title"
            value={title}
            required
            disabled={pending}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Note title"
          />
          <span>{title.trim().length} / 200</span>
        </div>
        <RichTextEditor disabled={pending} onChange={setHtml} />
      </div>
      <div className="draft-status" role="status">
        {pending
          ? 'Saving my note…'
          : dirty
            ? 'Unsaved changes'
            : 'Private note'}
      </div>
      <Dialog
        open={blocker.state === 'blocked' && !pending}
        onClose={() => blocker.reset?.()}
        aria-labelledby="leave-title"
      >
        <DialogTitle id="leave-title">Discard my changes?</DialogTitle>
        <DialogContent>My unsaved note will be lost.</DialogContent>
        <DialogActions>
          <Button onClick={() => blocker.reset?.()}>Keep writing</Button>
          <Button color="error" onClick={() => blocker.proceed?.()}>
            Discard note
          </Button>
        </DialogActions>
      </Dialog>
    </form>
  );
}
