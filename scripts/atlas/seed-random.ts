/**
 * Seeds the shared `canvas-sketch-util/random` singleton at import time.
 *
 * Some src/colors modules draw from it while they load: rybitten.ts picks its
 * colour cube and subtractive-shift.ts its ramp options at module scope. ES
 * modules evaluate in import order, so importing this file before them makes
 * those draws repeatable; `seeded()` in color-systems.ts only covers draws
 * made after it runs. Keep this import above every src/colors import.
 */
import Random from 'canvas-sketch-util/random';

export const LOAD_SEED = 'atlas/module-load';

Random.setSeed(LOAD_SEED);
