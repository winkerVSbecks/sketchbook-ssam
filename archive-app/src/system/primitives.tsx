import { Fragment, useId, useLayoutEffect, useRef } from 'react';
import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  MouseEvent,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import { catalogueNumber, formatCount } from './format.ts';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

/** Called for a plain click on an in-app link, so a router can take over. */
export type Navigate = (href: string, event: MouseEvent<HTMLAnchorElement>) => void;

/** Leaves modified clicks (new tab, new window, download) to the browser. */
const followWith = (href: string, onNavigate?: Navigate) =>
  onNavigate &&
  ((event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    onNavigate(href, event);
  });

/** Which one is current in a row, bar or readout: filled, or hollow when not. */
export function Mark({ on = false }: { on?: boolean }) {
  return <span className="sys-mark" data-on={on} aria-hidden="true" />;
}

// ---------- masthead ----------

export type Place = { id: string; label: string; href: string };
export type LiveCount = { label: string; value: number; href?: string };

export type MastheadProps = {
  wordmark: string;
  href?: string;
  places: Place[];
  current?: string;
  counts?: LiveCount[];
  onNavigate?: Navigate;
};

export type NavProps = {
  label: string;
  places: Place[];
  current?: string;
  onNavigate?: Navigate;
};

/** Links on either ground. The current one holds the fill the others hover to. */
export function Nav({ label, places, current, onNavigate }: NavProps) {
  return (
    <nav className="sys-nav" aria-label={label}>
      <ul>
        {places.map((place) => (
          <li key={place.id}>
            <a
              className="sys-invert"
              href={place.href}
              aria-current={place.id === current ? 'page' : undefined}
              onClick={followWith(place.href, onNavigate)}
            >
              {place.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Masthead(props: MastheadProps) {
  const { wordmark, href = '/', places, current, counts = [], onNavigate } = props;
  return (
    <header className="sys-masthead sys-on-tube">
      <a className="sys-wordmark sys-invert" href={href} onClick={followWith(href, onNavigate)}>
        {wordmark}
      </a>
      <Nav label="Places" places={places} current={current} onNavigate={onNavigate} />
      {counts.length > 0 && (
        <ul className="sys-masthead-counts" aria-label="Live counts">
          {counts.map(({ label, value, href: to }) => (
            <li key={label}>
              {to ? (
                <a className="sys-invert" href={to} onClick={followWith(to, onNavigate)}>
                  {formatCount(value)} {label}
                </a>
              ) : (
                <span>
                  {formatCount(value)} {label}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}

// ---------- placard, rail, frame ----------

type HeadingTag = 'h1' | 'h2' | 'h3' | 'span' | 'div';

export function Placard({ as: Tag = 'h2', children }: { as?: HeadingTag; children: ReactNode }) {
  return <Tag className="sys-placard">{children}</Tag>;
}

/** A placard strung on a full-width hairline: opens a section. */
export function Rail({ as, children }: { as?: HeadingTag; children: ReactNode }) {
  return (
    <div className="sys-rail">
      <Placard as={as}>{children}</Placard>
    </div>
  );
}

export type FrameProps = {
  title?: string;
  /** CSS aspect-ratio of the body, e.g. `1 / 1`. Omit to size by content. */
  aspect?: string;
  footer?: ReactNode;
  children: ReactNode;
};

export function Frame({ title, aspect, footer, children }: FrameProps) {
  const Bar = title ? 'figcaption' : 'div';
  return (
    <figure className="sys-frame">
      <Bar className="sys-frame-bar">
        <i className="sys-frame-box" />
        <span className="sys-frame-rule" />
        <span className="sys-frame-title" title={title}>
          {title}
        </span>
        <span className="sys-frame-rule" />
        <i className="sys-frame-box" />
      </Bar>
      <div className="sys-frame-body" style={{ aspectRatio: aspect }}>
        {children}
      </div>
      {footer && <div className="sys-frame-footer">{footer}</div>}
    </figure>
  );
}

// ---------- list ----------

export function List({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className="sys-list" role="list" aria-label={label}>
      {children}
    </ul>
  );
}

export type RowProps = {
  code?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  /** Marks the current row. Leave undefined in lists where nothing is picked. */
  current?: boolean;
  href?: string;
  onNavigate?: Navigate;
  onClick?: () => void;
};

/** A link with `href`, a button with `onClick`, plain text with neither. */
export function Row({ code, meta, children, current, href, onNavigate, onClick }: RowProps) {
  const body = (
    <>
      {code !== undefined && <span className="sys-row-code">{code}</span>}
      <span className="sys-row-body">
        {current !== undefined && <Mark on={current} />}
        <span className="sys-row-title">{children}</span>
        {meta !== undefined && <span className="sys-row-meta">{meta}</span>}
      </span>
    </>
  );
  const ariaCurrent = current || undefined;
  if (href !== undefined) {
    return (
      <li>
        <a
          className="sys-row sys-invert"
          href={href}
          aria-current={ariaCurrent}
          onClick={followWith(href, onNavigate)}
        >
          {body}
        </a>
      </li>
    );
  }
  if (onClick) {
    return (
      <li>
        <button
          type="button"
          className="sys-row sys-invert"
          aria-current={ariaCurrent}
          onClick={onClick}
        >
          {body}
        </button>
      </li>
    );
  }
  return (
    <li>
      <div className="sys-row" aria-current={ariaCurrent}>
        {body}
      </div>
    </li>
  );
}

// ---------- contact sheet ----------

/** A path that wraps after a slash rather than inside a name. */
export function Path({ children }: { children: string }) {
  return children.split('/').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          /<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
}

/** Specimens in shared frames. Set `--sys-sheet-min` for the narrowest column. */
export function ContactSheet({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className="sys-sheet" role="list" aria-label={label}>
      {children}
    </ul>
  );
}

export type SpecimenProps = {
  code?: ReactNode;
  /** Text wraps as a `Path`. Wrap any path in other content yourself. */
  title: ReactNode;
  /** One image, video or canvas; or a `Wipe` for the cell that leads to more. */
  children: ReactNode;
  href?: string;
  onNavigate?: Navigate;
  onClick?: () => void;
};

/** Hover fills the caption. Keyboard focus fills the mat round the work too. */
export function Specimen({ code, title, children, href, onNavigate, onClick }: SpecimenProps) {
  const body = (
    <>
      <span className="sys-specimen-mat">{children}</span>
      <span className="sys-specimen-caption">
        {code !== undefined && <span className="sys-specimen-code">{code}</span>}
        <span className="sys-specimen-title">
          {typeof title === 'string' ? <Path>{title}</Path> : title}
        </span>
      </span>
    </>
  );
  return (
    <li>
      {href !== undefined ? (
        <a className="sys-specimen" href={href} onClick={followWith(href, onNavigate)}>
          {body}
        </a>
      ) : onClick ? (
        <button type="button" className="sys-specimen" onClick={onClick}>
          {body}
        </button>
      ) : (
        <div className="sys-specimen">{body}</div>
      )}
    </li>
  );
}

// ---------- table ----------

export type Column<T> = {
  key: string;
  label: string;
  numeric?: boolean;
  render: (row: T) => ReactNode;
};

export type TableProps<T> = {
  caption?: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Makes each row one link, carried by its first cell. */
  rowHref?: (row: T) => string;
  onNavigate?: Navigate;
};

export function Table<T>(props: TableProps<T>) {
  const { caption, columns, rows, rowKey, rowHref, onNavigate } = props;
  return (
    <table className="sys-table">
      {caption && <caption>{caption}</caption>}
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key} scope="col" className={cx(column.numeric && 'sys-numeric')}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const href = rowHref?.(row);
          return (
            <tr key={rowKey(row)}>
              {columns.map((column, i) => (
                <td key={column.key} className={cx(column.numeric && 'sys-numeric')}>
                  {i === 0 && href !== undefined ? (
                    <a
                      className="sys-table-link"
                      href={href}
                      onClick={followWith(href, onNavigate)}
                    >
                      {column.render(row)}
                    </a>
                  ) : (
                    column.render(row)
                  )}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------- count bar ----------

export type CountBarProps = {
  label: string;
  value: number;
  /** The value that fills the whole track: the largest in the list. */
  max: number;
  /** How much of `value` belongs to the current pick. The rest stays outlined. */
  share?: number;
  pressed?: boolean;
  onClick?: () => void;
};

const percent = (part: number, whole: number) =>
  whole > 0 ? `${Math.min(100, Math.max(0, (part / whole) * 100))}%` : '0%';

export function CountBar({ label, value, max, share, pressed, onClick }: CountBarProps) {
  const body = (
    <>
      <span className="sys-count-bar-label">
        {pressed !== undefined && <Mark on={pressed} />}
        {label}
      </span>
      <span className="sys-count-bar-track" aria-hidden="true">
        {value > 0 && (
          <span className="sys-count-bar-total" style={{ width: percent(value, max) }}>
            <span
              className="sys-count-bar-share"
              style={{ width: percent(share ?? value, value) }}
            />
          </span>
        )}
      </span>
      <span className="sys-count-bar-value">
        {share === undefined ? formatCount(value) : `${formatCount(share)}/${formatCount(value)}`}
      </span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      className="sys-count-bar sys-invert"
      aria-pressed={pressed}
      onClick={onClick}
    >
      {body}
    </button>
  ) : (
    <div className="sys-count-bar">{body}</div>
  );
}

// ---------- controls ----------

export type ToggleOption<V extends string> = { value: V; label: string; disabled?: boolean };

export type ToggleGroupProps<V extends string> = {
  label: string;
  options: ToggleOption<V>[];
  value: V;
  onChange: (value: V) => void;
};

/** Buttons rather than radios, so arrow keys stay free for moving through work. */
export function ToggleGroup<V extends string>(props: ToggleGroupProps<V>) {
  const { label, options, value, onChange } = props;
  return (
    <div className="sys-toggle" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="sys-invert"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Button({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cx('sys-button sys-invert', className)} {...rest} />;
}

export type TextLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'onClick'> & {
  href: string;
  onNavigate?: Navigate;
};

export function TextLink({ className, href, onNavigate, ...rest }: TextLinkProps) {
  return (
    <a
      className={cx('sys-link sys-invert', className)}
      href={href}
      onClick={followWith(href, onNavigate)}
      {...rest}
    />
  );
}

/** A label that fills from the left when the link or button around it is hovered. */
export function Wipe({ children }: { children: ReactNode }) {
  return (
    <span className="sys-wipe">
      <span>{children}</span>
      <span aria-hidden="true">{children}</span>
    </span>
  );
}

/** The way through to more (`See the proofs →`). The one link that moves. */
export function LinkThrough({ className, href, onNavigate, children, ...rest }: TextLinkProps) {
  return (
    <a
      className={cx('sys-link-through', className)}
      href={href}
      onClick={followWith(href, onNavigate)}
      {...rest}
    >
      <Wipe>{children}</Wipe>
    </a>
  );
}

/** A borderless input for a `Setting`; use `Field` for one that stands alone. */
export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="text" className={cx('sys-input', className)} {...rest} />;
}

/** `TextInput` for text of several lines. It grows with what is typed. */
export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} className={cx('sys-input sys-text-area', className)} {...rest} />;
}

export type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  /** Usually a submit `Button`, set flush at the end of the row. */
  action?: ReactNode;
};

/** One ruled row: name, input, action. The name fills while you type. */
export function Field({ label, action, id, ...rest }: FieldProps) {
  const ownId = useId();
  return (
    <div className="sys-field">
      <label className="sys-field-name" htmlFor={id ?? ownId}>
        {label}
      </label>
      <TextInput id={id ?? ownId} {...rest} />
      {action}
    </div>
  );
}

export type SettingProps = {
  code?: ReactNode;
  label: string;
  /** The id of the input inside, when there is one to name. */
  htmlFor?: string;
  children: ReactNode;
};

/** A row of a `Panel`: code, name, then a `ToggleGroup`, `TextInput` or `TextArea`. */
export function Setting({ code, label, htmlFor, children }: SettingProps) {
  const Name = htmlFor === undefined ? 'span' : 'label';
  return (
    <div className="sys-setting">
      {code !== undefined && <span className="sys-setting-code">{code}</span>}
      <Name className="sys-field-name" htmlFor={htmlFor}>
        {label}
      </Name>
      <div className="sys-setting-control">{children}</div>
    </div>
  );
}

// ---------- panel, dialog ----------

export type PanelProps = {
  title: string;
  /** Text (`<p>`) and `Setting` rows, ruled apart. */
  children: ReactNode;
  /** Buttons, set flush right in the last row. */
  actions?: ReactNode;
};

/** A titled window of settings, in the page. */
export function Panel({ title, children, actions }: PanelProps) {
  const titleId = useId();
  return (
    <section className="sys-panel" aria-labelledby={titleId}>
      <div className="sys-frame-bar">
        <i className="sys-frame-box" />
        <span className="sys-frame-rule" />
        <h2 className="sys-frame-title" id={titleId}>
          {title}
        </h2>
        <span className="sys-frame-rule" />
        <i className="sys-frame-box" />
      </div>
      <div className="sys-panel-body">{children}</div>
      {actions && <div className="sys-panel-actions">{actions}</div>}
    </section>
  );
}

/** A `Panel` over the page. Render it to open it; Escape asks to close it. */
export function Dialog({ onClose, ...panel }: PanelProps & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // A layout effect closes the dialog while it is still in the page, which is what
  // lets the browser hand focus back to the control that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sys-dialog"
      aria-label={panel.title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <Panel {...panel} />
    </dialog>
  );
}

/** Keys pressed in order (`['g', 'r']`), with what they do. */
export function KeyHint({ keys, children }: { keys: string[]; children?: ReactNode }) {
  return (
    <span className="sys-keys">
      {keys.map((key, i) => (
        <kbd key={i} className="sys-key">
          {key}
        </kbd>
      ))}
      {children && <span className="sys-keys-label">{children}</span>}
    </span>
  );
}

// ---------- numbers ----------

export type PlateNumberProps = { n: number; prefix?: string; digits?: number };

export function PlateNumber({ n, prefix, digits }: PlateNumberProps) {
  return <span className="sys-plate-number">{catalogueNumber(n, prefix, digits)}</span>;
}

/** The large figure that heads a place. */
export function Numeral({ value, label }: { value: number; label: string }) {
  return (
    <p className="sys-numeral">
      <span className="sys-numeral-value">{formatCount(value)}</span>
      <span className="sys-numeral-label">{label}</span>
    </p>
  );
}

// ---------- empty state ----------

export function Code({ children }: { children: ReactNode }) {
  return <code className="sys-code">{children}</code>;
}

export type EmptyStateProps = { title: string; children?: ReactNode; action?: ReactNode };

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="sys-empty">
      <p className="sys-empty-title">{title}</p>
      {children && <p className="sys-empty-body">{children}</p>}
      {action && <div className="sys-empty-action">{action}</div>}
    </div>
  );
}
