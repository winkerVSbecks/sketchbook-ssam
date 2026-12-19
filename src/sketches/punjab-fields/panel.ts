/**
 * Control panel for the fields: the seed, a button for a new one, and whether
 * the picture grows in. A sketch that zooms and pans also gets a slider and a pad
 * to move the view with, and a button to reset it; one with layers gets a folder
 * of checkboxes to show and hide them, shut at the start; one with mist gets a `mist` checkbox
 * and a `mist amount` slider under it; one with a camera gets a folder to set
 * the view drifting (glide or wander), a `title` checkbox while it glides
 * if the camera has a title (and beside it a `title style` choice if it has
 * styles), and a `widescreen` checkbox if it has bars. One with video export
 * options gets an `export` folder: frames a second and size. One with formats gets a
 * `format` choice under `animate`: the widescreen checkbox shows only in the formats
 * that have bars, and the export folder's size is labelled in the format's pixels. One
 * with a trailer gets a `trailer` checkbox at the top of the camera folder, and
 * under it, while it is on, a `pace` choice if the trailer has paces (only
 * those the format offers); a pace that flies at its own zoom shows it on the
 * zoom slider, greyed. It is a page element over the canvas, so no export shows it.
 */
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import type { Coord } from '../nalee';

export interface PanelParams {
  seed: string;
  animate: boolean;
}

interface PanelConfig {
  /** Where the panel starts. Its controls write to this object. */
  params: PanelParams;
  onSeed: () => void;
  onAnimate: () => void;
  /** Left out, the panel has no zoom slider. */
  zoom?: ZoomControl;
  /** Left out, the panel has no pan controls. */
  pan?: PanControl;
  /** Left out, the panel has no layers folder. */
  layers?: LayerControl;
  /** Left out, the panel has no mist controls. */
  mist?: MistControl;
  /** Left out, the panel has no camera folder. */
  camera?: CameraControl;
  /** Left out, the panel has no export folder. */
  export?: ExportControl;
  /** Left out, the panel has no format choice. */
  format?: FormatControl;
  /** Left out, the panel has no trailer checkbox. Shown in the camera folder, if there is one. */
  trailer?: TrailerControl;
}

/** Trailer mode: a 10 s loop with the title on. */
interface TrailerControl {
  /** The checkbox, and the pace choice, write to this object. */
  params: { trailer: boolean; pace?: string };
  /** The choices of pace; left out, there is no pace choice. */
  paces?: string[];
  /** The choices of pace each format offers, if they differ; `paces` in every one if left out. */
  pacesFor?: (format: string) => string[];
  /**
   * The zoom the trailer flies at if it sets its own, shown on the zoom slider
   * (which it then does not follow) in place of the view's; undefined if it
   * flies at the view's.
   */
  zoom?: () => number | undefined;
  onChange: () => void;
  onPace?: () => void;
}

/** The frame the picture is shown in, and what changes with it. */
interface FormatControl {
  /** The choice writes to this object. */
  params: { format: string };
  /** The choices of format. */
  options: string[];
  /** The formats in which the camera folder's widescreen checkbox shows; all if left out. */
  widescreen?: string[];
  /** The export folder's label for a size in a format; the bare number if left out. */
  sizeLabel?: (format: string, size: number) => string;
  onChange: () => void;
}

/** A video take's frame rate and size, read when it starts. */
interface ExportControl {
  /** The folder's controls write to this object. */
  params: { fps: number; size: number };
  /** The choices of frames a second. */
  fps: number[];
  /** The choices of size, in pixels a side. */
  size: number[];
}

interface CameraControl {
  /** The folder's controls write to this object. */
  params: {
    drift: boolean;
    move: string;
    zoomPath: string;
    panAmount: number;
    zoomAmount: number;
    loopSeconds: number;
    /** Whether the glide writes its title; left out, there is no checkbox. */
    title?: boolean;
    /** How the title is lettered; left out, there is no choice. */
    titleStyle?: string;
    /** Whether bars frame the picture at 2.39:1; left out, there is no checkbox. */
    widescreen?: boolean;
  };
  /** The choices of move. */
  move: string[];
  /** Moves that glide: while one is chosen the zoom path shows in place of the zoom amount. */
  glides: string[];
  /** The zoom paths, by label. */
  zoomPath: Record<string, string>;
  panAmount: { min: number; max: number };
  zoomAmount: { min: number; max: number };
  /** The choices of loop length, in seconds. */
  loopSeconds: number[];
  /** The choices of title style, shown with the `title` checkbox. */
  titleStyles?: string[];
  onChange: () => void;
}

/** Morning mist: on or off, and how much of the land it covers. */
interface MistControl {
  /** The checkbox and the slider write to this object. */
  params: { mist: boolean; amount: number };
  onChange: () => void;
}

interface LayerControl {
  /** One checkbox each, in this order. The checkboxes write to this object. */
  shown: Record<string, boolean>;
  /** A checkbox's label; its key if left out. */
  labels?: Record<string, string>;
  onChange: () => void;
}

interface ZoomControl {
  /** The slider writes to this object. */
  view: { zoom: number };
  min: number;
  max: number;
  onZoom: () => void;
}

interface PanControl {
  /** Where the view is. The pad writes to this object. */
  value: Coord;
  /** How far it goes from 0 each way: the pad covers exactly this. */
  reach: Coord;
  onPan: () => void;
  onReset: () => void;
}

/** Call it to remove the panel. */
export interface Panel {
  (): void;
  /** Shows a pan that changed elsewhere. Does not fire `onPan`. */
  refreshPan(): void;
  /** Shows a zoom that changed elsewhere. Does not fire `onZoom`. */
  refreshZoom(): void;
  /** Shows the camera's drift and move as changed elsewhere (a video take). Does not fire `onChange`. */
  refreshCamera(): void;
  /** Shows every setting as changed elsewhere (trailer mode put them back). Fires nothing. */
  refreshAll(): void;
}

export function createPanel({
  params,
  onSeed,
  onAnimate,
  zoom,
  pan,
  layers,
  mist,
  camera,
  export: exportControl,
  format,
  trailer,
}: PanelConfig): Panel {
  const container = document.createElement('div');
  Object.assign(container.style, {
    position: 'fixed',
    top: '8px',
    right: '8px',
    width: '256px',
    zIndex: '1',
  });
  // ssam pauses on a space typed anywhere in the window, and swallows it.
  container.addEventListener('keydown', (event) => {
    if (event.key === ' ') event.stopPropagation();
  });
  document.body.appendChild(container);

  const pane = new Pane({ container, title: 'Fields of Punjab' }) as any;
  const seedField = pane.addBinding(params, 'seed', { label: 'seed' });
  seedField.on('change', onSeed);
  pane.addButton({ title: 'random seed' }).on('click', () => {
    params.seed = Random.getRandomSeed();
    // Shows the new seed, which also fires the field's change event.
    seedField.refresh();
  });
  pane.addBinding(params, 'animate', { label: 'animate' }).on('change', onAnimate);
  /** Shows and hides what depends on the format; set once the folders are made. */
  let showFormat = () => {};
  if (format) {
    pane
      .addBinding(format.params, 'format', {
        label: 'format',
        options: Object.fromEntries(format.options.map((f) => [f, f])),
      })
      .on('change', () => {
        showFormat();
        format.onChange();
        // The format may have changed the trailer's pace, and with it the zoom shown.
        refresh(pane);
        showZoom();
      });
  }

  // The zoom and pan controls round to their steps, and write back what they round.
  // They work on copies, so a gesture's finer values stay as they are.
  const shown = { zoom: zoom?.view.zoom ?? 1, pan: { x: 0, y: 0, ...pan?.value } };
  let refreshing = false;
  const refresh = (field: any) => {
    refreshing = true;
    field?.refresh();
    refreshing = false;
  };
  const zoomField =
    zoom &&
    pane.addBinding(shown, 'zoom', {
      label: 'zoom',
      min: zoom.min,
      max: zoom.max,
      step: 0.01,
    });
  zoomField?.on('change', () => {
    if (!zoom || refreshing) return;
    zoom.view.zoom = shown.zoom;
    zoom.onZoom();
  });
  /** The view's zoom on the slider, or the trailer's own if it flies at one, greyed. */
  const showZoom = () => {
    const own = trailer?.zoom?.();
    shown.zoom = own ?? zoom?.view.zoom ?? 1;
    if (zoomField) zoomField.disabled = own !== undefined;
    refresh(zoomField);
  };
  // The pad counts y downwards, as the canvas does: its dot moves as the view does.
  // Its steps are fine enough to drag smoothly zoomed in, but shown as whole numbers.
  const axis = (reach: number) => ({
    min: -reach,
    max: reach,
    step: 0.25,
    format: (value: number) => value.toFixed(0),
  });
  const panField =
    pan &&
    pane.addBinding(shown, 'pan', {
      label: 'pan',
      picker: 'inline',
      x: axis(pan.reach.x),
      y: axis(pan.reach.y),
    });
  if (pan) {
    panField.on('change', () => {
      if (refreshing) return;
      Object.assign(pan.value, shown.pan);
      pan.onPan();
    });
    pane.addButton({ title: 'reset view' }).on('click', pan.onReset);
  }

  if (layers) {
    // Shut at the start, so the camera folder below is in reach; open it to switch layers.
    const folder = pane.addFolder({ title: 'layers', expanded: false });
    Object.keys(layers.shown).forEach((name) =>
      folder
        .addBinding(layers.shown, name, { label: layers.labels?.[name] ?? name })
        .on('change', layers.onChange),
    );
  }

  if (mist) {
    pane.addBinding(mist.params, 'mist', { label: 'mist' }).on('change', mist.onChange);
    pane
      .addBinding(mist.params, 'amount', { label: 'mist amount', min: 0, max: 1, step: 0.01 })
      .on('change', mist.onChange);
  }

  let refreshCamera = () => {};
  let widescreenField: any = null;
  if (camera) {
    const folder = pane.addFolder({ title: 'camera' });
    const { params: drift } = camera;
    const onChange = () => {
      if (!refreshing) camera.onChange();
    };
    let showPace = () => {};
    if (trailer) {
      const { params: trailerParams, paces } = trailer;
      folder.addBinding(trailerParams, 'trailer', { label: 'trailer' }).on('change', () => {
        showPace();
        if (!refreshing) trailer.onChange();
        showZoom();
      });
      // One pace choice a format if they differ by format, each with its own
      // choices; only the format's shows.
      const paceFormats: (string | undefined)[] =
        format && trailer.pacesFor ? format.options : [undefined];
      const paceFields =
        paces && trailerParams.pace !== undefined
          ? paceFormats.map((f) => {
              const choices = f !== undefined && trailer.pacesFor ? trailer.pacesFor(f) : paces;
              const field = folder.addBinding(trailerParams, 'pace', {
                label: 'pace',
                options: Object.fromEntries(choices.map((p) => [p, p])),
              });
              return { format: f, field };
            })
          : [];
      paceFields.forEach(({ field }) =>
        field.on('change', () => {
          if (refreshing) return;
          paceFields.forEach(({ field: other }) => other !== field && refresh(other));
          trailer.onPace?.();
          showZoom();
        }),
      );
      showPace = () =>
        paceFields.forEach(({ format: f, field }) => {
          field.hidden =
            !trailerParams.trailer || (f !== undefined && f !== format?.params.format);
        });
      showPace();
      const before = showFormat;
      showFormat = () => {
        before();
        showPace();
      };
    }
    const driftField = folder.addBinding(drift, 'drift', { label: 'drift' });
    driftField.on('change', onChange);
    const moveField = folder.addBinding(drift, 'move', {
      label: 'move',
      options: Object.fromEntries(camera.move.map((m) => [m, m])),
    });
    folder
      .addBinding(drift, 'panAmount', { label: 'pan amount', ...camera.panAmount, step: 0.01 })
      .on('change', onChange);
    const zoomAmountField = folder.addBinding(drift, 'zoomAmount', {
      label: 'zoom amount',
      ...camera.zoomAmount,
      step: 0.01,
    });
    zoomAmountField.on('change', onChange);
    const zoomPathField = folder.addBinding(drift, 'zoomPath', {
      label: 'zoom path',
      options: camera.zoomPath,
    });
    zoomPathField.on('change', onChange);
    const titleField =
      drift.title !== undefined && folder.addBinding(drift, 'title', { label: 'title' });
    titleField?.on('change', onChange);
    const titleStyleField =
      drift.titleStyle !== undefined &&
      camera.titleStyles &&
      folder.addBinding(drift, 'titleStyle', {
        label: 'title style',
        options: Object.fromEntries(camera.titleStyles.map((s) => [s, s])),
      });
    titleStyleField?.on('change', onChange);
    const showZoomAmount = () => {
      const glides = camera.glides.includes(drift.move);
      zoomAmountField.hidden = glides;
      zoomPathField.hidden = !glides;
      if (titleField) titleField.hidden = !glides;
      if (titleStyleField) titleStyleField.hidden = !glides;
    };
    showZoomAmount();
    moveField.on('change', () => {
      showZoomAmount();
      onChange();
    });
    refreshCamera = () => {
      refresh(driftField);
      refresh(moveField);
      showZoomAmount();
      showPace();
    };
    folder
      .addBinding(drift, 'loopSeconds', {
        label: 'loop',
        options: Object.fromEntries(camera.loopSeconds.map((s) => [`${s} s`, s])),
      })
      .on('change', onChange);
    if (drift.widescreen !== undefined) {
      widescreenField = folder.addBinding(drift, 'widescreen', { label: 'widescreen' });
      widescreenField.on('change', onChange);
    }
  }

  if (exportControl) {
    // Nothing to redraw: a take reads these when it starts.
    const folder = pane.addFolder({ title: 'export' });
    const { params: options } = exportControl;
    const choices = (values: number[], label = (v: number) => `${v}`) =>
      Object.fromEntries(values.map((v) => [label(v), v]));
    folder.addBinding(options, 'fps', { label: 'fps', options: choices(exportControl.fps) });
    const { sizeLabel } = format ?? {};
    if (format && sizeLabel) {
      // One size choice a format, each labelled in its pixels; only the format's shows.
      const sizeFields = format.options.map((f) => {
        const field = folder.addBinding(options, 'size', {
          label: 'size',
          options: choices(exportControl.size, (size) => sizeLabel(f, size)),
        });
        return { format: f, field };
      });
      sizeFields.forEach(({ field }) =>
        field.on('change', () => sizeFields.forEach(({ field: other }) => refresh(other))),
      );
      const showSize = () =>
        sizeFields.forEach(({ format: f, field }) => (field.hidden = f !== format.params.format));
      const before = showFormat;
      showFormat = () => {
        before();
        showSize();
      };
    } else {
      folder.addBinding(options, 'size', { label: 'size', options: choices(exportControl.size) });
    }
  }

  if (format && widescreenField) {
    const before = showFormat;
    showFormat = () => {
      before();
      widescreenField.hidden = !(format.widescreen ?? format.options).includes(
        format.params.format,
      );
    };
  }
  showFormat();

  const remove = () => {
    pane.dispose();
    container.remove();
  };
  return Object.assign(remove, {
    refreshPan: () => {
      Object.assign(shown.pan, pan?.value);
      refresh(panField);
    },
    refreshZoom: showZoom,
    refreshCamera: () => refreshCamera(),
    refreshAll: () => {
      Object.assign(shown.pan, pan?.value);
      refresh(pane);
      showZoom();
      refreshCamera();
      showFormat();
    },
  });
}
