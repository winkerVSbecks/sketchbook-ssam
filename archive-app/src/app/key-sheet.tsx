/** The one `?` sheet: the keys that work everywhere, then those of the place on screen. */
import { Dialog, KeyHint, Table, type Column } from '../system/index.ts';
import { useCurrentPlaceKeys, type Shortcut } from './keys.ts';
import { NAV } from './routes.tsx';

type Row = { keys: string[]; action: string; inOrder?: boolean };

const EVERYWHERE: Row[] = [
  ...NAV.map(({ jump, label }) => ({ keys: ['g', jump], action: label, inOrder: true })),
  { keys: ['?'], action: 'keys' },
];

const COLUMNS: Column<Row>[] = [
  {
    key: 'keys',
    label: 'Key',
    render: ({ keys, inOrder }) =>
      inOrder ? (
        <KeyHint keys={keys} />
      ) : (
        <span className="key-choices">
          {keys.map((key) => (
            <KeyHint key={key} keys={[key]} />
          ))}
        </span>
      ),
  },
  { key: 'action', label: 'Does', render: ({ action }) => action },
];

const rowKey = ({ keys, action }: Row) => `${keys.join()} ${action}`;
const isSearch = ([keys]: Shortcut) => keys.includes('/');

export function KeySheet({ place, onClose }: { place: string | null; onClose: () => void }) {
  const own = useCurrentPlaceKeys();
  const search = own.some(isSearch) ? ['⌘K'] : ['/', '⌘K'];
  const everywhere = [{ keys: search, action: 'search everything' }, ...EVERYWHERE];
  return (
    <Dialog title="Keys" onClose={onClose}>
      <div className="key-tables">
        {own.length > 0 && (
          <div>
            <Table
              caption={place ?? undefined}
              columns={COLUMNS}
              rows={own.map(([keys, action]) => ({ keys, action }))}
              rowKey={rowKey}
            />
          </div>
        )}
        <div>
          <Table caption="Everywhere" columns={COLUMNS} rows={everywhere} rowKey={rowKey} />
        </div>
      </div>
    </Dialog>
  );
}
