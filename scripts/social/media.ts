/**
 * Makes a render fit what Typefully, X, Bluesky and Threads all accept. Originals are never
 * modified: a converted copy goes to a temporary folder.
 *
 * Limits: Bluesky video 100 MB, Threads video 1920px wide, X images 5 MB. No published Bluesky
 * duration limit was found, so 180 s is our own cap.
 */
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import sharp from 'sharp';

const run = promisify(execFile);

const MB = 1024 * 1024;
const VIDEO = { maxWidth: 1920, maxBytes: 95 * MB, targetBytes: 90 * MB, minS: 0.5, maxS: 180 };
const MAX_BITRATE = 10_000_000;
const IMAGE = { maxBytes: 5 * MB, maxSide: 2160 };

export type Prepared = { path: string; fileName: string };
export type VideoInfo = { codec: string; pixFmt: string; width: number; seconds: number };

/** Typefully only takes letters, digits and `-_.()` in a filename. */
const safeName = (name: string): string => name.replace(/[^\w.()-]+/g, '-');

/** Reads a video's basics from what `ffmpeg -i` prints (the repo ships no ffprobe). */
export async function probe(path: string): Promise<VideoInfo> {
  // With no output file ffmpeg always exits 1, after describing the input on stderr.
  const text = await run(ffmpeg.path, ['-hide_banner', '-i', path]).then(
    (r) => r.stderr,
    (err: { stderr?: string }) => err.stderr ?? '',
  );
  const time = /Duration: (\d+):(\d+):([\d.]+)/.exec(text);
  const video = /Video: (\w+).*?, (\w+)(?:\(.*?\))?, (\d+)x\d+/.exec(text);
  if (!time || !video) throw new Error(`${basename(path)} is not a readable video`);
  return {
    codec: video[1],
    pixFmt: video[2],
    width: Number(video[3]),
    seconds: Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]),
  };
}

async function prepareVideo(path: string, tmpDir: string): Promise<Prepared> {
  const name = basename(path);
  const { codec, pixFmt, width, seconds } = await probe(path);
  if (seconds < VIDEO.minS || seconds > VIDEO.maxS) {
    throw new Error(`${name} is ${seconds} s long; posts take ${VIDEO.minS} to ${VIDEO.maxS} s`);
  }
  const { size } = await stat(path);
  const fits = codec === 'h264' && pixFmt === 'yuv420p' && width <= VIDEO.maxWidth;
  if (fits && size <= VIDEO.maxBytes) return { path, fileName: safeName(name) };

  const fileName = safeName(`${basename(name, extname(name))}.mp4`);
  const out = join(tmpDir, `converted-${fileName}`);
  const bitrate = Math.floor(Math.min(MAX_BITRATE, (VIDEO.targetBytes * 8) / seconds));
  await run(
    ffmpeg.path,
    [
      ...['-y', '-v', 'error', '-i', path],
      ...['-vf', `scale='min(${VIDEO.maxWidth},iw)':-2`],
      ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
      ...['-b:v', `${bitrate}`, '-maxrate', `${bitrate}`, '-bufsize', `${bitrate * 2}`],
      ...['-c:a', 'aac', '-movflags', '+faststart', out],
    ],
    { maxBuffer: 16 * MB },
  );
  if ((await stat(out)).size > VIDEO.maxBytes) throw new Error(`${name} is too large to post`);
  return { path: out, fileName };
}

async function prepareImage(path: string, tmpDir: string): Promise<Prepared> {
  const name = basename(path);
  if ((await stat(path)).size <= IMAGE.maxBytes) return { path, fileName: safeName(name) };
  const fileName = safeName(`${basename(name, extname(name))}.jpg`);
  const out = join(tmpDir, `converted-${fileName}`);
  for (const quality of [92, 85, 75, 60]) {
    await sharp(path)
      .resize(IMAGE.maxSide, IMAGE.maxSide, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .keepIccProfile()
      .jpeg({ quality, chromaSubsampling: '4:4:4' })
      .toFile(out);
    if ((await stat(out)).size <= IMAGE.maxBytes) return { path: out, fileName };
  }
  throw new Error(`${name} is too large to post`);
}

/** The original when it already fits, else a converted copy in `tmpDir`. */
export async function prepare(path: string, tmpDir: string): Promise<Prepared> {
  if (/\.(mp4|mov)$/i.test(path)) return prepareVideo(path, tmpDir);
  if (/\.(png|jpe?g|webp)$/i.test(path)) return prepareImage(path, tmpDir);
  throw new Error(`${basename(path)} is not a type that can be posted`);
}
