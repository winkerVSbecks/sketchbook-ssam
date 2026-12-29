/**
 * One plate or render, large. This is the only thing on the page that loads a render's original
 * file, and only the one on show.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { DEFAULT_VIEW, runCommand, thumbUrl, viewToHash } from '../atlas/model.ts';
import type { Runner } from '../atlas/runner.ts';
import type { Render } from '../data/work.ts';
import { Button, EmptyState, Frame, KeyHint, TextLink } from '../system/index.ts';
import type { Keepers } from './data.ts';
import { dayOf, slideKey, timeOf, type Slide } from './model.ts';
import { PlayError } from './play-error.tsx';
import { fileUrl, Star } from './thumb.tsx';

export type Copy = { copied: string | null; copy: (text: string) => void };

export type ViewerProps = {
  slides: Slide[];
  start: number;
  keepers: Keepers;
  runner: Runner;
  clipboard: Copy;
  onClose: () => void;
};

function RenderMedia({ render }: { render: Render }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <EmptyState title={render.name}>This file could not be loaded.</EmptyState>;
  const shared = { src: fileUrl(render.name), onError: () => setBroken(true) };
  return render.kind === 'video' ? (
    <video {...shared} muted autoPlay loop playsInline />
  ) : (
    <img {...shared} alt={render.name} />
  );
}

export function Viewer({ slides, start, keepers, runner, clipboard, onClose }: ViewerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(start);
  // Closing while the dialog is still in the page is what hands focus back to its opener.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.focus();
    return () => dialog?.close();
  }, []);

  const slide = slides[at];
  if (!slide) return null;
  const step = (by: number) => setAt((i) => Math.min(slides.length - 1, Math.max(0, i + by)));

  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    // The page behind has its own keys; none of them should answer while this is open.
    e.stopPropagation();
    e.nativeEvent.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'j') step(1);
    else if (e.key === 'ArrowLeft' || e.key === 'k') step(-1);
    else if (e.key === 's' && slide.kind === 'render' && !e.repeat) {
      keepers.toggle(slide.render.name);
    } else if (e.key === ' ' && e.target === e.currentTarget) {
      const video = ref.current?.querySelector('video');
      if (video?.paused) void video.play();
      else video?.pause();
    } else return;
    e.preventDefault();
  };

  const kept = slide.kind === 'render' && keepers.kept.has(slide.render.name);
  return (
    <dialog
      ref={ref}
      className="series-viewer sys-on-paper"
      tabIndex={-1}
      aria-label={slideKey(slide)}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <Frame
        title={slide.kind === 'plate' ? slide.plate.label : 'Render'}
        footer={
          <>
            {slide.kind === 'plate' ? (
              <p>
                {slide.plate.name}, {dayOf(slide.plate.created)}
              </p>
            ) : (
              <p>
                {slide.render.ts === null
                  ? 'Undated'
                  : `${dayOf(slide.render.ts)} ${timeOf(slide.render.ts)}`}
                {', '}
                {slide.render.sketch?.replace(/^sketches\//, '') ?? slide.render.name}
              </p>
            )}
            <div className="series-actions">
              {slide.kind === 'plate' ? (
                <>
                  <Button
                    title="Run sketch (⌥-click to restart the sketch server)"
                    disabled={runner.busy !== null}
                    onClick={(e) => void runner.run(slide.plate.id, e.altKey)}
                  >
                    {runner.busy === 'starting' ? 'Starting' : 'Play'}
                  </Button>
                  <Button onClick={() => clipboard.copy(runCommand(slide.plate.id))}>
                    {clipboard.copied === runCommand(slide.plate.id) ? 'Copied' : 'Copy command'}
                  </Button>
                  <TextLink href={`/works${viewToHash({ ...DEFAULT_VIEW, sel: slide.plate.id })}`}>
                    Open in Works
                  </TextLink>
                </>
              ) : (
                <>
                  <Button
                    aria-pressed={kept}
                    onClick={() => keepers.toggle(slide.render.name)}
                    title="Star as keeper (s)"
                  >
                    <Star filled={kept} />
                    {kept ? 'Keeper' : 'Keep'}
                  </Button>
                  <TextLink href={`/renders#${encodeURIComponent(slide.render.name)}`}>
                    Open in Renders
                  </TextLink>
                </>
              )}
              <span className="series-viewer-step">
                <Button aria-label="Previous (←)" disabled={at === 0} onClick={() => step(-1)}>
                  ←
                </Button>
                <span aria-live="polite">
                  {at + 1}/{slides.length}
                </span>
                <Button
                  aria-label="Next (→)"
                  disabled={at === slides.length - 1}
                  onClick={() => step(1)}
                >
                  →
                </Button>
              </span>
              <Button onClick={onClose}>
                Close <KeyHint keys={['esc']} />
              </Button>
            </div>
            {slide.kind === 'plate' && <PlayError runner={runner} id={slide.plate.id} />}
            {slide.kind === 'render' && keepers.error === slide.render.name && (
              <p role="alert">The star was not saved. Try again.</p>
            )}
          </>
        }
      >
        {slide.kind === 'render' ? (
          <RenderMedia key={slide.render.name} render={slide.render} />
        ) : slide.plate.image ? (
          <img
            key={slide.plate.id}
            src={thumbUrl(slide.plate.image.url, 1600)}
            alt={slide.plate.name}
          />
        ) : (
          <EmptyState title={slide.plate.name}>No image of this plate was archived.</EmptyState>
        )}
      </Frame>
    </dialog>
  );
}
