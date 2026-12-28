import { clrs } from '../../../colors/clrs';
import { palettes as aaPalettes } from '../../../colors/auto-albers';
import { palettes as mPalettes } from '../../../colors/mindful-palettes';
import { parse, wcagLuminance } from 'culori';

/** The `randomPalette()` pool, without colours too pale to show on white paper. */
export const palettes: string[][] = [...clrs, ...aaPalettes, ...mPalettes]
  .map((colors) => colors.filter((c) => parse(c) && wcagLuminance(c) < 0.72))
  .filter((colors) => colors.length >= 3);
