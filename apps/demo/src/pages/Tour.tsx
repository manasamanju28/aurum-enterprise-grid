import { PageHeader, Panel, Icon } from '../components';
import { VideoPlayer, startTimeFromHash } from '../video';
import { TOUR, fmtTime } from '../videos';

export default function TourPage() {
  return (
    <div className="stack">
      <PageHeader
        title="Product tour"
        actions={
          <>
            <a className="btn btn-primary" href="#/pricing"><Icon name="cart" />Start free trial</a>
            <a className="btn" href="#/trades">Try the live demo</a>
          </>
        }
      >
        {TOUR.summary}
      </PageHeader>

      <VideoPlayer video={TOUR} startAt={startTimeFromHash()} />

      <Panel title="What the video shows" description="A text version of every chapter, for anyone who can't watch or prefers to read.">
        <ol className="tour-transcript">
          {TOUR.chapters.map((c) => (
            <li key={c.start}>
              <h3><span className="tour-time">{fmtTime(c.start)}</span> {c.title}</h3>
              <ul>{c.shows.map((s) => <li key={s}>{s}</li>)}</ul>
            </li>
          ))}
        </ol>
        <p className="hint-line">
          Recorded with version {TOUR.recordedWith}. Newer features, such as AI Studio, form editors inside cells, the screen watermark and the privacy screen, are on the live pages.
        </p>
      </Panel>
    </div>
  );
}
