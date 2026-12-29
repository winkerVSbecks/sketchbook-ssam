import type { ReactNode } from 'react';
import { Mark } from '../system/index.ts';
import type { CatalogueNode } from './catalogue.ts';
import { thumbUrl } from './model.ts';

export type TileProps = {
  node: CatalogueNode;
  /** width of the image to fetch, in px */
  width: number;
  selected?: boolean;
  title?: string;
  /** more caption lines, under the plate number */
  children?: ReactNode;
  /** without it the tile is a picture, not a button */
  onClick?: () => void;
};

/** One sketch, small: a framed square over its plate number. */
export function Tile({ node, width, selected = false, title, children, onClick }: TileProps) {
  const body = (
    <>
      <img src={thumbUrl(node.url, width)} alt="" loading="lazy" decoding="async" />
      <span className="atlas-tile-plate">
        {selected && <Mark on />}
        {node.plate}
      </span>
      {children}
    </>
  );
  if (!onClick) {
    return (
      <div className="atlas-tile" data-selected={selected}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="atlas-tile sys-invert"
      data-id={node.id}
      data-selected={selected}
      aria-label={`${node.plate} ${node.id}`}
      aria-current={selected || undefined}
      title={title}
      onClick={onClick}
    >
      {body}
    </button>
  );
}
