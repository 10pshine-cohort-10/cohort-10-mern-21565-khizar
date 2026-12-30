import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@mui/material';
import Loading from './Loading';
import PageHeading from './PageHeading';
import {
  ApiError,
  draftSchema,
  feedback,
  getNote,
  noteKeys,
  writeNote,
  type Draft,
  type StoredNote,
} from './api';
import RichTextEditor from './RichTextEditor';

type Props = {
  owner: string;
  leaveDraftRef: RefObject<null | (() => boolean)>;
  onSessionChange: () => void;
  loggingOut: boolean;
  sessionHidden: boolean;
};

function sessionChanged(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'UNAUTHENTICATED' || error.code === 'ACCOUNT_CHANGED')
  );
}

export default function NoteEditor(props: Props) {
  const { id } = useParams();
  if (id === undefined) return <Composer {...props} />;
  return <EditNote key={id} {...props} id={id} />;
}

function EditNote({ id, ...props }: Props & { id: string }) {
  const [params] = useSearchParams();
  const { owner, onSessionChange } = props;
  const note = useQuery({
    queryKey: noteKeys.detail(owner, id),
    queryFn: ({ signal }) => getNote(owner, id, signal),
    // The editor owns its snapshot until the user leaves. Never overwrite a draft on focus.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  });
  useEffect(() => {
    if (sessionChanged(note.error)) onSessionChange();
  }, [note.error, onSessionChange]);
  if (note.isPending) return <Loading label="Loading my note" />;
  if (note.isError) {
    const missing =
      note.error instanceof ApiError && note.error.code === 'NOT_FOUND';
    return (
      <section className="notes-state">
        <PageHeading>
          {missing ? 'Note unavailable' : 'I couldn’t open this note'}
        </PageHeading>
        <p role="alert">{feedback(note.error)}</p>
        {!missing && (
          <Button
            disabled={note.isFetching}
            onClick={() => void note.refetch()}
          >
            Retry
          </Button>
        )}
        <Link to={{ pathname: '/notes', search: params.toString() }}>
          Back to my notes
        </Link>
      </section>
    );
  }
  return <Composer {...props} initial={note.data} />;
}

function Composer({
  owner,
  leaveDraftRef,
  onSessionChange,
  loggingOut,
  sessionHidden,
  initial,
}: Props & { initial?: StoredNote }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const dashboard = { pathname: '/notes', search: params.toString() };
  // Keep the original version for change detection even if the query cache refreshes.
  const [original] = useState(initial);
  const [title, setTitle] = useState(original?.title ?? '');
  const [html, setHtml] = useState(original?.contentHtml ?? '');
  const form = useRef<HTMLFormElement>(null);
  const [invalid, setInvalid] = useState<'title' | 'contentHtml'>();
  const [error, setError] = useState('');
  const [readOnly, setReadOnly] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState<'save' | 'delete' | null>(null);
  const locked = loggingOut || !!pending;
  const sending = useRef<AbortController | null>(null);
  const saved = useRef(false);
  const dirty =
    title !== (original?.title ?? '') || html !== (original?.contentHtml ?? '');
  const blocker = useBlocker(
    () => !saved.current && (dirty || !!sending.current),
  );

  useEffect(() => () => sending.current?.abort(), []);
  useEffect(() => {
    if (!dirty && !pending) return;
    function warn(event: BeforeUnloadEvent) {
      if (!saved.current) event.preventDefault();
    }
    leaveDraftRef.current = () =>
      !sending.current &&
      window.confirm('Discard my unsaved changes and sign out?');
    window.addEventListener('beforeunload', warn);
    return () => {
      leaveDraftRef.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, pending, leaveDraftRef]);

  function clearValidation() {
    setInvalid(undefined);
    setError('');
  }

  async function submit(action: 'save' | 'delete') {
    if (
      sending.current ||
      saved.current ||
      loggingOut ||
      sessionHidden ||
      readOnly
    )
      return;
    let write: Parameters<typeof writeNote>[1];
    if (action === 'delete') {
      if (!original || !confirmDelete) return;
      write = {
        method: 'DELETE',
        id: original.id,
        revision: original.revision,
      };
    } else {
      const parsed = draftSchema.safeParse({ title, contentHtml: html });
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue.path[0] === 'title' ? 'title' : 'contentHtml';
        setInvalid(field);
        setError(issue.message);
        form.current
          ?.querySelector<HTMLElement>(
            field === 'title' ? 'input' : '[contenteditable="true"]',
          )
          ?.focus();
        return;
      }
      if (original) {
        const changes: Partial<Draft> = {};
        if (parsed.data.title !== original.title)
          changes.title = parsed.data.title;
        if (html !== original.contentHtml) changes.contentHtml = html;
        if (!Object.keys(changes).length) {
          setError('I have no changes to save.');
          return;
        }
        write = { method: 'PATCH', id: original.id, body: changes };
      } else write = { method: 'POST', body: parsed.data };
    }
    const controller = new AbortController();
    sending.current = controller;
    setPending(action);
    clearValidation();
    try {
      await writeNote(owner, write, controller.signal);
      if (controller.signal.aborted) return;
      saved.current = true;
      void client.invalidateQueries({
        queryKey: noteKeys.all(owner),
        refetchType: 'none',
      });
      void navigate(
        action === 'delete'
          ? dashboard
          : params.get('view') === 'list'
            ? '/notes?view=list'
            : '/notes',
        { replace: true, state: { noteAction: action } },
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      if (
        error instanceof ApiError &&
        (error.code === 'NOT_FOUND' || error.code === 'NOTE_CHANGED')
      ) {
        setReadOnly(true);
        // Keep the open detail fresh so focus or reconnect cannot replace the draft.
        void client.invalidateQueries({
          queryKey: noteKeys.lists(owner),
          refetchType: 'none',
        });
      }
      if (sessionChanged(error)) onSessionChange();
      setError(feedback(error));
    } finally {
      sending.current = null;
      if (!controller.signal.aborted) {
        setPending(null);
        setConfirmDelete(false);
      }
    }
  }

  return (
    <form
      ref={form}
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirmDelete) void submit('save');
      }}
      noValidate
    >
      <div className="compose-top">
        <PageHeading>{original ? 'Edit note' : 'New note'}</PageHeading>
        <div className="compose-actions">
          <Button
            type="button"
            disabled={locked}
            onClick={() => void navigate(dashboard, { replace: true })}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={locked || readOnly || (!!original && !dirty)}
          >
            {pending === 'save'
              ? 'Saving…'
              : original
                ? 'Save changes'
                : 'Save note'}
          </Button>
        </div>
      </div>
      {error && (
        <Alert id="note-error" severity="error">
          {error}
        </Alert>
      )}
      <div className="paper">
        <div className="title-line">
          <input
            type="text"
            aria-label="Note title"
            aria-invalid={invalid === 'title'}
            aria-describedby={
              invalid === 'title' ? 'title-count note-error' : 'title-count'
            }
            value={title}
            required
            disabled={locked}
            readOnly={readOnly}
            onChange={(event) => {
              setTitle(event.target.value);
              if (invalid === 'title') clearValidation();
            }}
            placeholder="Note title"
          />
          <span id="title-count">{title.trim().length} / 200</span>
        </div>
        <RichTextEditor
          initialHtml={original?.contentHtml}
          disabled={locked || readOnly}
          invalid={invalid === 'contentHtml'}
          onChange={(value) => {
            setHtml(value);
            if (invalid === 'contentHtml') clearValidation();
          }}
        />
      </div>
      <div className="editor-footer">
        {original && (
          <Button
            type="button"
            color="error"
            disabled={locked || readOnly}
            onClick={() => setConfirmDelete(true)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
            </svg>
            Delete note
          </Button>
        )}
        <div className="draft-status" role="status">
          {pending === 'delete'
            ? 'Deleting my note…'
            : pending
              ? 'Saving my note…'
              : dirty
                ? 'Unsaved changes'
                : 'Private note'}
        </div>
      </div>
      <Dialog
        open={
          confirmDelete &&
          !loggingOut &&
          !sessionHidden &&
          blocker.state !== 'blocked'
        }
        onClose={() => {
          if (!pending) setConfirmDelete(false);
        }}
        aria-labelledby="delete-title"
        aria-describedby="delete-description"
      >
        <DialogTitle id="delete-title">Delete this note?</DialogTitle>
        <DialogContent
          id="delete-description"
          sx={{ overflowWrap: 'anywhere' }}
        >
          I’ll permanently delete “{original?.title}” and lose any unsaved
          changes. I can’t undo this.
        </DialogContent>
        <DialogActions>
          <Button
            autoFocus
            disabled={locked}
            onClick={() => setConfirmDelete(false)}
          >
            Keep note
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={locked}
            onClick={() => void submit('delete')}
          >
            {pending ? 'Deleting…' : 'Delete permanently'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={blocker.state === 'blocked' && !pending && !sessionHidden}
        onClose={() => blocker.reset?.()}
        aria-labelledby="leave-title"
        aria-describedby="leave-description"
      >
        <DialogTitle id="leave-title">Discard my changes?</DialogTitle>
        <DialogContent id="leave-description">
          My unsaved changes will be lost.
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => blocker.reset?.()}>
            Keep writing
          </Button>
          <Button color="error" onClick={() => blocker.proceed?.()}>
            {original ? 'Discard changes' : 'Discard note'}
          </Button>
        </DialogActions>
      </Dialog>
    </form>
  );
}
