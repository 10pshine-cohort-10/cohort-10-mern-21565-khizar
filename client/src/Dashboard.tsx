import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { Alert, Button, CircularProgress } from '@mui/material';
import { ApiError, listNotes, noteKeys, type NoteSummary } from './api';

const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const lastPage = 10000;

function pageNumber(params: URLSearchParams) {
  const value = params.get('page') ?? '';
  return /^[1-9]\d{0,4}$/.test(value) && Number(value) <= lastPage
    ? Number(value)
    : 1;
}
function locationFor(page: number, list: boolean) {
  const params = new URLSearchParams();
  if (page > 1) params.set('page', String(page));
  if (list) params.set('view', 'list');
  return params.size ? '?' + params : '';
}

function NoteCard({ note, search }: { note: NoteSummary; search: string }) {
  const updated = new Date(note.updatedAt);
  return (
    <li className="note">
      <div className="note-heading">
        <h2>{note.title}</h2>
        <Link
          className="edit"
          to={'/notes/' + note.id + '/edit' + search}
          aria-label={'Edit ' + note.title + ' (coming soon)'}
          title="Edit note · Coming soon"
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            stroke="currentColor"
            strokeWidth="1.8"
            fill="none"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 16 16.5 3.5a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
          </svg>
        </Link>
      </div>
      <p>{note.preview || 'No preview text'}</p>
      <time
        dateTime={note.updatedAt}
        title={
          'Created ' +
          dateTime.format(new Date(note.createdAt)) +
          ' · Updated ' +
          dateTime.format(updated)
        }
      >
        Updated {date.format(updated)}
      </time>
    </li>
  );
}

export default function Dashboard({
  userId,
  onAccountChange,
}: {
  userId: string;
  onAccountChange: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const page = pageNumber(params);
  const list = params.get('view') === 'list';
  const search = locationFor(page, list);
  const heading = useRef<HTMLHeadingElement>(null);
  function goToPage(target: number) {
    setParams(locationFor(target, list));
    heading.current?.focus();
  }
  const notes = useQuery({
    queryKey: noteKeys.page(userId, page),
    queryFn: ({ signal }) => listNotes(userId, page, signal),
    retry: false,
    networkMode: 'always',
  });
  const changed =
    notes.error instanceof ApiError &&
    ['UNAUTHENTICATED', 'ACCOUNT_CHANGED'].includes(notes.error.code);
  useEffect(() => {
    if (changed) onAccountChange();
  }, [changed, onAccountChange]);

  return (
    <section className="dashboard" aria-labelledby="dashboard-title">
      <div className="dashboard-top">
        <h1 ref={heading} tabIndex={-1} id="dashboard-title">
          My notes
        </h1>
        <Button
          component={Link}
          variant="contained"
          to={'/notes/new' + search}
          aria-label="New note (coming soon)"
          title="New note · Coming soon"
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 20 20"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M10 3v14M3 10h14" />
          </svg>
          New note
        </Button>
      </div>
      {notes.isPending ? (
        <div className="notes-state" role="status">
          <CircularProgress size={30} aria-label="Loading my notes" />
          Loading my notes…
        </div>
      ) : notes.isError ? (
        <Alert
          severity="error"
          action={
            <Button
              disabled={notes.isFetching}
              onClick={() => void notes.refetch()}
            >
              Retry
            </Button>
          }
        >
          {changed
            ? 'My session changed. I need to check my account.'
            : 'I couldn’t load my notes. Please try again.'}
        </Alert>
      ) : (
        <>
          {notes.data.items.length ? (
            <>
              <div className="view-bar">
                <span>Recently updated</span>
                <div className="views" role="group" aria-label="Note layout">
                  <button
                    aria-label="Grid view"
                    aria-pressed={!list}
                    onClick={() =>
                      setParams(locationFor(page, false), { replace: true })
                    }
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 18 18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      aria-hidden="true"
                    >
                      <rect x="1" y="1" width="6" height="6" rx="1" />
                      <rect x="11" y="1" width="6" height="6" rx="1" />
                      <rect x="1" y="11" width="6" height="6" rx="1" />
                      <rect x="11" y="11" width="6" height="6" rx="1" />
                    </svg>
                  </button>
                  <button
                    aria-label="List view"
                    aria-pressed={list}
                    onClick={() =>
                      setParams(locationFor(page, true), { replace: true })
                    }
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 18 18"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M1 3h2m2 0h12M1 9h2m2 0h12M1 15h2m2 0h12" />
                    </svg>
                  </button>
                </div>
              </div>
              <ul
                aria-label="My notes"
                className={list ? 'notes rows' : 'notes'}
              >
                {notes.data.items.map((note) => (
                  <NoteCard key={note.id} note={note} search={search} />
                ))}
              </ul>
            </>
          ) : (
            <div className="notes-state" role="status">
              <img src="/journal.svg" alt="" width="196" />
              <h2>{page === 1 ? 'No notes yet' : 'No notes on this page'}</h2>
              {page === 1 ? (
                <p>My notes will appear here once the editor is available.</p>
              ) : (
                <Link to={'/notes' + locationFor(1, list)}>
                  Back to the first page
                </Link>
              )}
            </div>
          )}
          {(page > 1 || notes.data.hasMore) && (
            <nav aria-label="Notes pages">
              <Button disabled={page === 1} onClick={() => goToPage(page - 1)}>
                Previous
              </Button>
              <span aria-live="polite">Page {page}</span>
              <Button
                disabled={!notes.data.hasMore || page >= lastPage}
                onClick={() => goToPage(page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      )}
      <p className="editor-hint">The note editor is coming soon.</p>
    </section>
  );
}

export function EditorPreview() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return (
    <section className="notes-state">
      <img src="/journal.svg" alt="" width="172" />
      <h1>{id ? 'Edit note' : 'New note'}</h1>
      <p>The editor is coming soon. I can browse my notes in the meantime.</p>
      <Link
        to={
          '/notes' +
          locationFor(pageNumber(params), params.get('view') === 'list')
        }
      >
        Back to my notes
      </Link>
    </section>
  );
}
