import type { PlaceProps } from '../routes.tsx';

/** Placeholder until the Series page is built. */
export default function Series({ route }: PlaceProps) {
  return (
    <main className="placeholder">
      <h1>{route.id}</h1>
      <p>This series, end to end, will show here.</p>
    </main>
  );
}
