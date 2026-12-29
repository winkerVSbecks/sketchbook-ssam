import { useState } from 'react';

export const fileUrl = (name: string) => `/output/${encodeURIComponent(name)}`;

/** A render's 320px thumbnail. The cache may still be building, so a miss is tried twice more. */
export function Thumb({ name }: { name: string }) {
  const [attempt, setAttempt] = useState(0);
  if (attempt > 2) return <span className="series-thumb-none">No thumbnail</span>;
  return (
    <img
      src={`/thumbs/${encodeURIComponent(name)}${attempt > 0 ? `?retry=${attempt}` : ''}`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setTimeout(() => setAttempt(attempt + 1), attempt < 2 ? 5000 : 0)}
    />
  );
}

export function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="13"
      height="13"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export function PlaySign() {
  return (
    <svg viewBox="0 0 8 8" width="8" height="8" fill="currentColor" aria-hidden="true">
      <polygon points="1 0 8 4 1 8" />
    </svg>
  );
}
