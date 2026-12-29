/** Archived plates by sketch id, for the pictures and numbers of an entry. */
import rawArchive from '../../archive.json';
import { numberWork, type Plate } from '../data/work.ts';
import type { Archive } from '../types.ts';

export const plates: ReadonlyMap<string, Plate> = new Map(
  numberWork((rawArchive as Archive).sketches).plates.map((p) => [p.id, p]),
);

/** A sized version of an archived render, from Cloudinary. */
export const sized = (url: string, width: number) =>
  url.replace('/upload/', `/upload/w_${width},q_auto,f_auto/`);
