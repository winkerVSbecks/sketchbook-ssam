import { useState } from 'react';
import { seriesHref } from '../app/router.ts';
import { seriesId, type Post } from '../data/work.ts';
import { ContactSheet, Specimen } from '../system/index.ts';

export const fileUrl = (name: string) => `/output/${encodeURIComponent(name)}`;
const thumbUrl = (name: string) => `/thumbs/${encodeURIComponent(name)}`;
export const seriesUrl = (key: string) => seriesHref(seriesId(key));

/** A render's thumbnail, or words in its place when there is none to load. */
export function Thumb({
  name,
  alt,
  onDisk = true,
}: {
  name: string;
  alt: string;
  onDisk?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return onDisk && !failed ? (
    <img src={thumbUrl(name)} alt={alt} loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <span className="po-missing sys-label">{onDisk ? 'no preview' : 'not in output/'}</span>
  );
}

/** What a post is called here: its series, or its filename while it has no label. */
export const postTitle = ({ series, name }: Post) => (series ? seriesId(series) : name);

export type PostSheetProps = {
  label: string;
  posts: Post[];
  alts: Record<string, string>;
  codeOf?: (post: Post) => string | undefined;
};

/** Posts as specimens, each linked to its series when it has one. */
export function PostSheet({ label, posts, alts, codeOf }: PostSheetProps) {
  return (
    <ContactSheet label={label}>
      {posts.map((post) => (
        <Specimen
          key={`${post.draftId}:${post.name}`}
          code={codeOf?.(post)}
          title={postTitle(post)}
          href={post.series ? seriesUrl(post.series) : undefined}
        >
          <Thumb name={post.name} alt={alts[post.name] ?? ''} onDisk={post.onDisk} />
        </Specimen>
      ))}
    </ContactSheet>
  );
}
