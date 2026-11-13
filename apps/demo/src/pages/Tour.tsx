import { useState } from 'react';
import { PageHeader, Panel, Icon } from '../components';
import { VideoPlayer, startTimeFromHash } from '../video';
import { VIDEOS, fmtTime, type SiteVideo } from '../videos';

const pick = (): SiteVideo => {
  const v = new URLSearchParams(location.hash.split('?')[1] ?? '').get('v');
  return VIDEOS.find((x) => x.id === v) ?? VIDEOS[0];
};

export default function TourPage() {
  const [video, setVideo] = useState<SiteVideo>(pick);
  const choose = (v: SiteVideo) => {
    setVideo(v);
    history.replaceState(null, '', `#/tour?v=${v.id}`);
  };
  return (
    <div className="stack">
      <PageHeader
        title="Product tour"
        actions={
          <>
            <a className="btn btn-primary" href="#/get-started"><Icon name="download" />Get started</a>
            <a className="btn" href="#/trades">Try the live demo</a>
          </>
        }
      >
        Two short videos: the free Community edition, and what Enterprise adds.
      </PageHeader>

      <div className="tabs" role="tablist" aria-label="Videos">
        {VIDEOS.map((v) => (
          <button key={v.id} id={`video-tab-${v.id}`} type="button" role="tab" aria-selected={v.id === video.id} aria-controls="video-panel"
            tabIndex={v.id === video.id ? 0 : -1} onClick={() => choose(v)} data-testid={`video-tab-${v.id}`}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const next = VIDEOS[(VIDEOS.indexOf(v) + (e.key === 'ArrowRight' ? 1 : VIDEOS.length - 1)) % VIDEOS.length];
              choose(next);
              requestAnimationFrame(() => document.getElementById(`video-tab-${next.id}`)?.focus());
            }}>
            {v.title} · {fmtTime(v.duration)}
          </button>
        ))}
      </div>

      <div id="video-panel" role="tabpanel" aria-labelledby={`video-tab-${video.id}`} className="stack">
        <p className="hint">{video.summary}</p>
        <VideoPlayer key={video.id} video={video} startAt={startTimeFromHash()} />

        <Panel title="What the video shows" description="A text version of every chapter, for anyone who can't watch or prefers to read.">
          <ol className="tour-transcript">
            {video.chapters.map((c) => (
              <li key={c.start}>
                <h3><span className="tour-time">{fmtTime(c.start)}</span> {c.title}</h3>
                <ul>{c.shows.map((s) => <li key={s}>{s}</li>)}</ul>
              </li>
            ))}
          </ol>
          <p className="hint-line">Recorded with version {video.recordedWith}. The soundtrack is music only; everything said on screen is listed above.</p>
        </Panel>
      </div>
    </div>
  );
}
