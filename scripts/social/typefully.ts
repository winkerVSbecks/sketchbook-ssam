/**
 * A small Typefully API client for one account and three platforms.
 *
 * The account and the platforms are constants on purpose: the same login can post to work accounts,
 * so nothing outside this file can widen where a post goes.
 */
import { readFile } from 'node:fs/promises';

const SOCIAL_SET = { id: 101486, username: 'winkerVSbecks' };
/** The only platforms a post is sent to, and the handle each must belong to. */
export const HANDLES = { x: 'winkerVSbecks', bluesky: 'varun.ca', threads: 'vvvrnv' } as const;
const OFF = { enabled: false } as const;

const BASE = `https://api.typefully.com/v2/social-sets/${SOCIAL_SET.id}`;
const PAGE = 50;
const MAX_TRIES = 5;
const DEFAULT_WAIT_MS = 60_000;
const POLL_MS = 2_000;
const MAX_POLLS = 300;

export type DraftStatus = 'published' | 'scheduled' | 'planned';
export type DraftSummary = {
  id: number;
  title: string | null;
  status: string;
  scheduledDate: string | null;
};
export type MediaInfo = { fileName: string; status: string; error: string | null };

export type Typefully = {
  /** Throws unless the key reaches Varun's own account with all three handles as expected. */
  assertAccount(): Promise<void>;
  listDrafts(status: DraftStatus): Promise<DraftSummary[]>;
  /** Unique media ids over every platform and post of a draft. */
  draftMedia(id: number): Promise<string[]>;
  mediaInfo(id: string): Promise<MediaInfo>;
  /** Resolves with the media id once Typefully has processed the file. */
  upload(path: string, fileName: string, alt: string): Promise<string>;
  /** Creates a scheduled, text-free post and returns its draft id. Never retried on failure. */
  schedule(mediaId: string, title: string, publishAt: string): Promise<number>;
};

type ApiDraft = {
  id: number;
  draft_title: string | null;
  status: string;
  scheduled_date: string | null;
};
type ApiPlatform = { posts?: { media_ids?: string[] }[] } | null;
type ApiMedia = { file_name: string; status: string; error_reason?: string | null };
type ApiAccount = {
  id: number;
  username: string;
  platforms: Record<string, { username: string } | null | undefined>;
};

/** How long a 429 asks us to wait. Resets come as seconds from now or as a Unix time. */
function rateLimitWait(headers: Headers): number {
  const resets = ['User', 'SocialSet'].flatMap((scope) => {
    const reset = Number(headers.get(`X-RateLimit-${scope}-Reset`) ?? NaN);
    const exhausted = headers.get(`X-RateLimit-${scope}-Remaining`) === '0';
    return exhausted && Number.isFinite(reset) ? [reset] : [];
  });
  if (resets.length === 0) return DEFAULT_WAIT_MS;
  const reset = Math.max(...resets);
  return Math.max(1_000, reset > 1e9 ? reset * 1000 - Date.now() : reset * 1000);
}

export function makeTypefully(
  key: string,
  fetchFn: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Typefully {
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      const res = await fetchFn(`${BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 429 && attempt < MAX_TRIES) {
        await sleep(rateLimitWait(res.headers));
        continue;
      }
      const detail = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      throw new Error(
        `Typefully ${method} ${path} failed: ${res.status} ${detail?.error?.message ?? res.statusText}`,
      );
    }
  }

  async function mediaInfo(id: string): Promise<MediaInfo> {
    const media = await call<ApiMedia>('GET', `/media/${id}`);
    return { fileName: media.file_name, status: media.status, error: media.error_reason ?? null };
  }

  return {
    async assertAccount() {
      const account = await call<ApiAccount>('GET', '/');
      const wrong: string[] = [];
      if (account.id !== SOCIAL_SET.id) {
        wrong.push(`account id is ${account.id}, expected ${SOCIAL_SET.id}`);
      }
      if (account.username !== SOCIAL_SET.username) {
        wrong.push(`account is ${account.username}, expected ${SOCIAL_SET.username}`);
      }
      for (const [platform, handle] of Object.entries(HANDLES)) {
        const actual = account.platforms[platform]?.username;
        if (actual !== handle) {
          wrong.push(`${platform} is ${actual ?? 'not connected'}, expected ${handle}`);
        }
      }
      if (wrong.length) throw new Error(`Wrong Typefully account: ${wrong.join('; ')}`);
    },

    async listDrafts(status) {
      const drafts: DraftSummary[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const page = await call<{ results: ApiDraft[]; count: number }>(
          'GET',
          `/drafts?status=${status}&order_by=created_at&limit=${PAGE}&offset=${offset}`,
        );
        drafts.push(
          ...page.results.map((d) => ({
            id: d.id,
            title: d.draft_title,
            status: d.status,
            scheduledDate: d.scheduled_date,
          })),
        );
        if (page.results.length < PAGE || drafts.length >= page.count) return drafts;
      }
    },

    async draftMedia(id) {
      const draft = await call<{ platforms: Record<string, ApiPlatform> }>('GET', `/drafts/${id}`);
      const ids = Object.values(draft.platforms).flatMap((p) =>
        (p?.posts ?? []).flatMap((post) => post.media_ids ?? []),
      );
      return [...new Set(ids)];
    },

    mediaInfo,

    async upload(path, fileName, alt) {
      const { media_id, upload_url } = await call<{ media_id: string; upload_url: string }>(
        'POST',
        '/media/upload',
        { file_name: fileName, alt_text: alt },
      );
      // No headers: the presigned URL is signed without them, and S3 answers 403 if any are added.
      const put = await fetchFn(upload_url, { method: 'PUT', body: await readFile(path) });
      if (!put.ok) throw new Error(`Uploading ${fileName} failed: ${put.status}`);
      for (let poll = 0; poll < MAX_POLLS; poll += 1) {
        const { status, error } = await mediaInfo(media_id);
        if (status === 'ready') return media_id;
        if (status === 'failed') {
          throw new Error(`Typefully could not process ${fileName}: ${error ?? 'no reason given'}`);
        }
        await sleep(POLL_MS);
      }
      throw new Error(`Typefully is still processing ${fileName}`);
    },

    async schedule(mediaId, title, publishAt) {
      const on = { enabled: true, posts: [{ text: '', media_ids: [mediaId] }] };
      const draft = await call<{ id: number }>('POST', '/drafts', {
        draft_title: title,
        publish_at: publishAt,
        platforms: { x: on, bluesky: on, threads: on, linkedin: OFF, mastodon: OFF, substack: OFF },
      });
      return draft.id;
    },
  };
}
