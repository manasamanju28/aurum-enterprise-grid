import { useEffect, useRef, useState } from 'react';
import { Icon } from './components';
import { track } from './analytics';
import { fmtTime, type SiteVideo } from './videos';

/** Reads ?t=SECONDS from the hash route, so a chapter can be shared as a link (#/tour?t=131). */
export function startTimeFromHash(): number {
  const q = location.hash.split('?')[1];
  const t = q ? Number(new URLSearchParams(q).get('t')) : 0;
  return Number.isFinite(t) && t > 0 ? t : 0;
}

/**
 * Accessible video player with a chapter list.
 * - Native controls (keyboard, captions menu, fullscreen, picture-in-picture come from the browser).
 * - preload="metadata": nothing heavy downloads until the visitor presses play.
 * - Chapters are buttons that jump and play; the current chapter is marked with aria-current.
 */
export function VideoPlayer({ video, startAt = 0 }: { video: SiteVideo; startAt?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(startAt);
  const sent = useRef<Set<string>>(new Set());
  const once = (name: string, props?: Record<string, string | number>) => {
    const key = name + JSON.stringify(props ?? {});
    if (sent.current.has(key)) return;
    sent.current.add(key);
    track(name, { video: video.id, ...props });
  };
  const current = video.chapters.reduce((idx, c, i) => (time + 0.25 >= c.start ? i : idx), 0);

  useEffect(() => {
    const v = ref.current;
    if (v && startAt > 0) {
      const seek = () => { v.currentTime = Math.min(startAt, video.duration - 1); };
      if (v.readyState >= 1) seek(); else v.addEventListener('loadedmetadata', seek, { once: true });
    }
  }, [startAt, video.duration]);

  const jump = (start: number, title: string) => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = start;
    setTime(start);
    void v.play().catch(() => undefined); // autoplay can be refused; the visitor can still press play
    track('video_chapter', { video: video.id, chapter: title });
  };

  return (
    <div className="tour">
      <div className="tour-frame">
        <video
          ref={ref}
          controls
          preload="metadata"
          playsInline
          poster={video.poster}
          aria-label={`${video.title} (${fmtTime(video.duration)})`}
          aria-describedby="tour-about"
          data-testid="tour-video"
          onPlay={() => once('video_play')}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setTime(t);
            if (t / video.duration >= 0.5) once('video_progress', { percent: 50 });
          }}
          onEnded={() => once('video_complete')}
        >
          <source src={video.src} type="video/mp4" />
          Your browser can't play this video. <a href={video.src}>Download the video</a>.
        </video>
      </div>
      <p id="tour-about" className="tour-about">
        {fmtTime(video.duration)} · recorded with version {video.recordedWith}
        {video.audio === 'music' && ' · music only, no narration: everything is shown on screen and listed below'}
      </p>
      <nav className="tour-chapters" aria-label="Video chapters">
        <ol>
          {video.chapters.map((c, i) => (
            <li key={c.start}>
              <button type="button" aria-current={i === current ? 'true' : undefined} onClick={() => jump(c.start, c.title)} data-testid="tour-chapter">
                <span className="tour-time">{fmtTime(c.start)}</span>
                <span className="tour-title">{c.title}</span>
                {i === current && <Icon name="play" className="ico tour-now" />}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}

const BANNER_KEY = 'aurum-demo.tour-banner.dismissed';
/** 332 s → "5½" (rounded to the nearest half minute). */
const minutes = (s: number) => { const h = Math.round(s / 30) / 2; return `${Math.floor(h)}${h % 1 ? '½' : ''}`; };

/** A slim, dismissible "watch the tour" strip for the landing page. Remembers dismissal in this browser. */
export function TourBanner({ video }: { video: SiteVideo }) {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(BANNER_KEY) === '1'; } catch { return false; }
  });
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem(BANNER_KEY, '1'); } catch { /* storage blocked: hide for this visit only */ }
  };
  return (
    <aside className="tour-banner" aria-label="Product tour" data-testid="tour-banner">
      <a className="tour-banner-link" href={`#/tour?v=${video.id}`}>
        <img src={video.poster} alt="" width={96} height={54} loading="lazy" />
        <span><strong>Watch the {video.duration < 120 ? `${Math.round(video.duration / 10) * 10}-second` : `${minutes(video.duration)}-minute`} product tour</strong><span className="tour-banner-sub">See it in action, then try it live below.</span></span>
        <Icon name="play" className="ico tour-banner-play" />
      </a>
      <button type="button" className="btn btn-ghost tour-banner-close" aria-label="Hide the product tour banner" onClick={dismiss}><Icon name="x" /></button>
    </aside>
  );
}
