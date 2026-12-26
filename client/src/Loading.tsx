import { CircularProgress } from '@mui/material';

export default function Loading({ label }: { label: string }) {
  return (
    <div className="notes-state" role="status">
      <CircularProgress size={30} aria-label={label} />
      {label}…
    </div>
  );
}
