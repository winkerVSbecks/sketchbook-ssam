/** The right column: one sketch, what is known of it, and the ways on from it. */
import { useCallback, useEffect, useState } from 'react';
import { AddToGallery } from '../galleries/add-to-gallery.tsx';
import { Button, Frame, List, Rail, Row, TextLink } from '../system/index.ts';
import type { CatalogueNode } from './catalogue.ts';
import { data, kinOf, nodesById, systemUses } from './corpus.ts';
import { runCommand, sharedTags, thumbUrl, type LedgerPick, type TagField } from './model.ts';
import type { Runner } from './runner.ts';
import { Tile } from './tile.tsx';

/** The repo's path on this machine: the dev server serves files outside its root by full path. */
const repoRoot = /^\/@fs(\/.+)\/archive-app\/src\/atlas\//.exec(
  new URL(import.meta.url).pathname,
)?.[1];

export function useCopy(resetKey: string) {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => setCopied(null), [resetKey]);
  const copy = useCallback((text: string) => {
    navigator.clipboard.writeText(text).then(
      () => setCopied(text),
      () => {},
    );
  }, []);
  return { copied, copy };
}

export const seriesHref = (id: string) =>
  `/series/${id.split('/').map(encodeURIComponent).join('/')}`;

export type DrawerProps = {
  node: CatalogueNode;
  runner: Runner;
  copied: string | null;
  onCopy: (text: string) => void;
  onSelect: (id: string) => void;
  onPick: (p: LedgerPick) => void;
  onClose: () => void;
};

export function Drawer(props: DrawerProps) {
  const { node, runner, copied, onCopy, onSelect, onPick, onClose } = props;
  const kin = kinOf(node.id).slice(0, 6);
  const threads = data.threads.filter((t) => t.members.includes(node.id));
  const system = data.colorSystems.find((s) => s.key === node.colorSystems[0]);
  const sameSystem = system
    ? data.nodes.filter((n) => n.id !== node.id && n.colorSystems[0] === system.key).slice(-4)
    : [];
  const tags = (['concepts', 'techniques', 'forms'] satisfies TagField[]).flatMap((field) =>
    node[field].map((tag) => ({ field, tag })),
  );
  const facts = [
    ['Medium', [node.medium, node.motion].filter(Boolean).join(', ')],
    ['Colours', node.colorSystems.join(', ')],
    ['Palette', node.palette],
    ['Engine', node.system],
    ['Influence', node.influences.join(', ')],
  ].filter(([, value]) => value);

  return (
    <aside className="atlas-drawer" aria-label={node.id}>
      <header className="atlas-drawer-head">
        <h2>{node.name}</h2>
        <Button aria-label="Close (esc)" onClick={onClose}>
          Close
        </Button>
      </header>

      <Frame
        title={node.plate}
        aspect={`${node.w} / ${node.h}`}
        footer={
          <>
            <span>{node.created.replaceAll('-', '.')}</span>
            <span>
              {node.w} × {node.h}
            </span>
          </>
        }
      >
        <a className="atlas-hero" href={node.url} target="_blank" rel="noreferrer">
          <img src={thumbUrl(node.url, 800)} alt={`${node.name}, full size`} />
        </a>
      </Frame>

      <div className="atlas-actions">
        <Button
          title="Run sketch (⌥-click to restart the sketch server)"
          disabled={runner.busy !== null}
          onClick={(e) => void runner.run(node.id, e.altKey)}
        >
          {runner.busy === 'starting' ? 'Starting' : 'Play'}
        </Button>
        <AddToGallery path={node.id} />
        <TextLink href={seriesHref(node.home.id)}>
          Series {node.home.label} {node.home.id}
        </TextLink>
      </div>
      {runner.error?.id === node.id && (
        <p className="atlas-error" role="alert">
          Could not run it. {runner.error.message}
        </p>
      )}

      {node.description && <p>{node.description}</p>}
      {tags.length > 0 && (
        <div className="atlas-tags">
          {tags.map(({ field, tag }) => (
            <button
              key={`${field}-${tag}`}
              type="button"
              className="sys-invert"
              title={`Show every sketch tagged ${tag}`}
              onClick={() => onPick({ kind: 'tag', field, tag })}
            >
              {tag}
            </button>
          ))}
        </div>
      )}
      {facts.length > 0 && (
        <dl className="atlas-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="sys-label">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {node.notable && <p>{node.notable}</p>}

      <section className="atlas-section">
        <Rail as="h3">Source</Rail>
        <List label="Copy">
          {[runCommand(node.id), node.path].map((text) => (
            <Row key={text} meta={copied === text ? 'copied' : 'copy'} onClick={() => onCopy(text)}>
              {text}
            </Row>
          ))}
        </List>
        <div className="atlas-actions">
          {repoRoot && (
            <TextLink href={`vscode://file${repoRoot}/${encodeURI(node.path)}`}>
              Open in VS Code
            </TextLink>
          )}
          <TextLink href={node.source} target="_blank" rel="noreferrer">
            View on GitHub
          </TextLink>
        </div>
      </section>

      <section className="atlas-section">
        <Rail as="h3">Kin across series</Rail>
        {kin.length === 0 ? (
          <p>No close kin outside its own series.</p>
        ) : (
          <div className="atlas-kin">
            {kin.map((k) => {
              const shared = sharedTags(node, k);
              return (
                <Tile
                  key={k.id}
                  node={k}
                  width={240}
                  title={`${k.id}${shared.length ? `\nshares ${shared.join(', ')}` : ''}`}
                  onClick={() => onSelect(k.id)}
                >
                  <span className="atlas-tile-line">{k.name}</span>
                  {shared[0] && <span className="atlas-tile-line">{shared[0]}</span>}
                </Tile>
              );
            })}
          </div>
        )}
      </section>

      {threads.map((t) => {
        const at = t.members.indexOf(node.id);
        const near = t.members
          .slice(Math.max(0, at - 1), at + 3)
          .flatMap((id) => nodesById.get(id) ?? []);
        return (
          <section className="atlas-section" key={t.key}>
            <Rail as="h3">
              Thread {at + 1}/{t.members.length}
            </Rail>
            <List>
              <Row onClick={() => onPick({ kind: 'thread', key: t.key })} meta="show">
                {t.name}
              </Row>
            </List>
            <div className="atlas-near">
              {near.map((n) => (
                <Tile
                  key={n.id}
                  node={n}
                  width={200}
                  title={n.id}
                  selected={n.id === node.id}
                  onClick={n.id === node.id ? undefined : () => onSelect(n.id)}
                />
              ))}
            </div>
          </section>
        );
      })}

      {system && sameSystem.length > 0 && (
        <section className="atlas-section">
          <Rail as="h3">Same colours</Rail>
          <List>
            <Row
              onClick={() => onPick({ kind: 'system', key: system.key })}
              meta={systemUses.get(system.key)}
            >
              {system.name}
            </Row>
          </List>
          <div className="atlas-near">
            {sameSystem.map((n) => (
              <Tile key={n.id} node={n} width={200} title={n.id} onClick={() => onSelect(n.id)} />
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}
