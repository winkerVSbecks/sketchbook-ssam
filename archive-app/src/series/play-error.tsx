import type { Runner } from '../atlas/runner.ts';

/** Why a sketch would not run, beside the button that was pressed. */
export function PlayError({ runner, id }: { runner: Runner; id: string }) {
  if (runner.error?.id !== id) return null;
  return <p role="alert">Could not run it. {runner.error.message}</p>;
}
