/** The queue as a calendar, then what is approved but not in it yet. Read-only. */
import type { Post } from '../data/work.ts';
import { torontoDay } from '../review/posts.ts';
import { EmptyState, Mark, Numeral, Rail } from '../system/index.ts';
import { calendarWeeks, longDay, shortDay, type PostLog } from './log.ts';
import { PostSheet, postTitle, seriesUrl, Thumb } from './parts.tsx';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function DayPost({ post, alt }: { post: Post; alt: string }) {
  const body = (
    <>
      <Thumb name={post.name} alt={alt} onDisk={post.onDisk} />
      <span className="po-day-title">{postTitle(post)}</span>
    </>
  );
  return post.series ? (
    <a className="po-day-post sys-invert" href={seriesUrl(post.series)}>
      {body}
    </a>
  ) : (
    <div className="po-day-post">{body}</div>
  );
}

export function Queue({ log }: { log: PostLog }) {
  if (log.sources.queue === 'malformed') {
    return (
      <EmptyState title="The queue file is damaged">
        output/.review/social-queue.json could not be read.
      </EmptyState>
    );
  }
  const today = torontoDay(new Date());
  const { scheduled, approved, sent, alts } = log;
  const last = scheduled.at(-1)?.publishAt;
  // Posts already out this week stay on the calendar.
  const weeks = calendarWeeks([...sent, ...scheduled], today);
  return (
    <>
      <Numeral
        value={scheduled.length}
        label={
          last ? `scheduled, the last on ${shortDay(torontoDay(new Date(last)))}` : 'scheduled'
        }
      />
      <p className="po-text">
        One a day at noon in Toronto. This is the plan as it was sent to Typefully: a change made
        there does not show here.
      </p>
      <div className="po-weekdays sys-label" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <ol className="po-calendar" aria-label="Queue by day">
        {weeks.flat().map(({ day, posts }) => (
          <li
            key={day}
            className="po-day"
            data-empty={posts.length === 0}
            aria-current={day === today ? 'date' : undefined}
          >
            <span className="po-day-head sys-label">
              <time dateTime={day} aria-label={longDay(day)}>
                {shortDay(day)}
              </time>
              {day === today && (
                <span className="po-today">
                  <Mark on /> today
                </span>
              )}
              {posts.some((p) => p.state === 'sent') && <span>sent</span>}
            </span>
            {posts.map((post) => (
              <DayPost
                key={`${post.draftId}:${post.name}`}
                post={post}
                alt={alts[post.name] ?? ''}
              />
            ))}
          </li>
        ))}
      </ol>
      <section className="po-section">
        <Rail>Approved, not in the queue</Rail>
        {log.sources.marks === 'malformed' ? (
          <p className="po-text">output/.review/post-marks.json could not be read.</p>
        ) : approved.length > 0 ? (
          <>
            <p className="po-text">Ask Claude to schedule the approved posts.</p>
            <PostSheet label="Approved" posts={approved} alts={alts} />
          </>
        ) : (
          <p className="po-text">Nothing is waiting.</p>
        )}
      </section>
    </>
  );
}
