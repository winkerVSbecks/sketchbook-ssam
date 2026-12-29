import { SeriesPage } from '../../series/app.tsx';
import '../../series/series.css';
import type { PlaceProps } from '../routes.tsx';

export default function Series({ route }: PlaceProps) {
  return <SeriesPage id={route.id ?? ''} />;
}
