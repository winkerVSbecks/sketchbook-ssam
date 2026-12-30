import { Wrap, type Sketch, type SketchSettings } from 'ssam';
import { STILLS, playTo } from './stills';

type AnyMode = '2d' | 'webgl' | 'webgl2' | 'webgpu';

type SsamSketchModule = {
  sketch: Sketch<AnyMode>;
  settings: SketchSettings;
};

type ReadyWindow = Window & { __ssam_ready?: boolean };

const EXPORT_WARMUP_MS = 2_000;

// ssam's own module URL as it appears in a stack frame: the Vite prebundle in
// dev, or the package itself if it is ever excluded from optimizeDeps.
const SSAM_MODULE_URL = /\/node_modules\/(?:\.vite\/deps\/ssam\.js|ssam\/)/;

// True once ssam has attached its Cmd+S keydown listener: the point at which
// the global `mcp:export` handler below can actually export a frame.
let ssamSetupDone = false;

if (import.meta.env.DEV) {
  (window as ReadyWindow).__ssam_ready = false;

  // ssam creates the canvas, then awaits the sketch's own setup (a web-font
  // load, a long warm-up), and only then attaches its export hotkey and draws
  // the first frame. A canvas existing is therefore not "ready": an export sent
  // in that gap is a keypress nobody hears. ssam exposes no hook for the end of
  // setup, so watch for the keydown listener it adds right at that point,
  // recognised by ssam's module in the call stack (sketches add keydown
  // listeners of their own, sometimes before they await).
  const addEventListener: EventTarget['addEventListener'] = window.addEventListener.bind(window);
  window.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === 'keydown' && !ssamSetupDone && SSAM_MODULE_URL.test(new Error().stack ?? '')) {
      ssamSetupDone = true;
    }
    addEventListener(type, listener, options);
  }) as typeof window.addEventListener;
}

const params = new URLSearchParams(location.search);
const sketchPath = params.get('sketch') ?? import.meta.env.VITE_SKETCH;
const galleryMode = params.has('gallery');

// The moment to play to and hold at. Only for the gallery and the archive (`?still`).
const still = galleryMode || params.has('still') ? STILLS[sketchPath] : undefined;
let stillPending = still !== undefined;
let heldWrap: Wrap<AnyMode> | undefined;

// Sketches read their seed from the address as they load. One given by hand wins.
if (still?.seed !== undefined && !params.has('seed')) {
  params.set('seed', String(still.seed));
  history.replaceState(null, '', `?${params}`);
}

const ssamRun = Wrap.prototype.run;

if (galleryMode) {
  const style = document.createElement('style');
  style.textContent = '.tp-dfwv { display: none !important; }';
  document.head.appendChild(style);

  // One still per cell: ssam draws the first frame at the end of its setup, and
  // `run` only starts the loop after it. A page of loops is slow to look at.
  Wrap.prototype.run = () => {};
}

if (still !== undefined) {
  Wrap.prototype.run = function (this: Wrap<AnyMode>) {
    heldWrap = this;
    void playTo(this, ssamRun, still.at).then(() => {
      stillPending = false;
    });
  };
}

const importedModule: SsamSketchModule = await import(
  /* @vite-ignore */
  `./${sketchPath}.ts`
);

if (import.meta.hot) {
  import.meta.hot.on('mcp:export', async () => {
    // Animated sketches export the first frame unless we let ssam play first;
    // give it a fixed warm-up so stateful sims accumulate something visible.
    if (heldWrap) {
      // Held at its still. Draw it again, because a WebGPU canvas can only be
      // read in the same task as the draw.
      heldWrap.props.deltaTime = 0;
      heldWrap.render(heldWrap.props);
    } else if (importedModule.settings.animate !== false) {
      await new Promise((resolve) => setTimeout(resolve, EXPORT_WARMUP_MS));
    }
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 's',
        metaKey: true,
        ctrlKey: true,
        bubbles: true,
      }),
    );
  });
}

if (import.meta.env.DEV) {
  const w = window as ReadyWindow;
  const armReadySignal = () => {
    const canvas = document.querySelector('canvas');
    if (ssamSetupDone && !stillPending && canvas && canvas.width > 0 && canvas.height > 0) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          w.__ssam_ready = true;
        }),
      );
      return;
    }
    requestAnimationFrame(armReadySignal);
  };
  requestAnimationFrame(armReadySignal);

  if (import.meta.hot) {
    import.meta.hot.on('vite:beforeUpdate', () => {
      w.__ssam_ready = false;
      ssamSetupDone = false;
      requestAnimationFrame(armReadySignal);
    });
  }
}

void importedModule;
