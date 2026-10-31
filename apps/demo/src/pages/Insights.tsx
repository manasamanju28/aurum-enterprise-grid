import { useEffect, useMemo, useState } from 'react';
import { PageHeader, Panel, ChartView, Kpi, Icon, Empty } from '../components';
import { useAnalyticsEvents, ANALYTICS_ENDPOINT, getConsent, setConsent } from '../analytics';
import { storedFeedback, FEEDBACK_ENDPOINT, type FeedbackItem } from '../feedback';

const FEATURE_LABEL: Record<string, string> = {
  'grid.sort': 'Sort', 'grid.filter': 'Filter', 'grid.edit': 'Edit cell', 'grid.rowEdit': 'Edit row', 'grid.group': 'Group',
  'grid.columnMove': 'Move column', 'grid.columnResize': 'Resize column', 'grid.select': 'Select rows', 'grid.export': 'Export',
  'grid.range': 'Range select', 'grid.contextMenu': 'Right-click menu', 'grid.columnVisibility': 'Show/hide column', 'grid.columnPin': 'Pin column',
  feedback: 'Feedback sent', page_helpful: 'Page rated',
};
const SNIPPET = `import { createUsageTracker } from 'aurum-grid';

// Records HOW people use the grid — never cell values or search text.
createUsageTracker(grid, {
  name: 'trade-blotter',
  onEvent: (e) => analytics.track(\`grid.\${e.type}\`, { grid: e.grid, columns: e.columns?.join(',') }),
  sampleRate: 1,          // send a fraction on busy grids
  includeColumnIds: true, // false = feature names only
});`;

export default function InsightsPage() {
  const events = useAnalyticsEvents();
  const [feedback, setFeedback] = useState<FeedbackItem[]>(storedFeedback);
  const [consent, setC] = useState(getConsent);
  useEffect(() => {
    const on = () => setFeedback(storedFeedback());
    window.addEventListener('aurum-demo:feedback', on);
    return () => window.removeEventListener('aurum-demo:feedback', on);
  }, []);

  const pages = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of events) if (e.name === 'page_view') m.set(String(e.props?.page), (m.get(String(e.props?.page)) ?? 0) + 1);
    return [...m].map(([page, views]) => ({ page, views })).sort((a, b) => b.views - a.views);
  }, [events]);
  const features = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of events) {
      if (!(e.name.startsWith('grid.') || e.name === 'feedback' || e.name === 'page_helpful')) continue;
      const k = FEATURE_LABEL[e.name] ?? e.name.replace('grid.', '');
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m].map(([feature, uses]) => ({ feature, uses })).sort((a, b) => b.uses - a.uses).slice(0, 12);
  }, [events]);
  const helpful = events.filter((e) => e.name === 'page_helpful');
  const yes = helpful.filter((e) => e.props?.value === 'yes').length;
  const avg = feedback.filter((f) => f.rating).reduce((s, f, _, a) => s + f.rating / a.length, 0);

  return (
    <div className="stack">
      <PageHeader title="Usage insights">
        See which pages and features people use and what they tell you — so you know what to improve next.
      </PageHeader>

      <div className="notice-line" role="note">
        <Icon name="shield" />
        <span>
          Privacy first: only page and feature names are recorded — never grid data, search text or personal details.
          {ANALYTICS_ENDPOINT
            ? <> Visitors are asked for consent; your choice: <strong>{consent ?? 'not chosen'}</strong>. <button type="button" className="link-btn" onClick={() => { setConsent(consent === 'granted' ? 'denied' : 'granted'); setC(getConsent()); }}>{consent === 'granted' ? 'Withdraw consent' : 'Allow analytics'}</button></>
            : <> This view shows <strong>this browser tab only</strong>. Site owner: set <code>VITE_ANALYTICS_ENDPOINT</code> (PostHog, Plausible or your API) to collect it from all visitors.</>}
        </span>
      </div>

      <div className="kpi-row">
        <Kpi label="Page views" value={String(pages.reduce((s, p) => s + p.views, 0))} />
        <Kpi label="Feature interactions" value={String(events.filter((e) => e.name.startsWith('grid.')).length)} />
        <Kpi label="Feedback received" value={String(feedback.length)} delta={avg ? { label: `avg ${avg.toFixed(1)}/5`, direction: avg >= 3.5 ? 'up' : 'down' } : null} />
        <Kpi label="Pages rated helpful" value={helpful.length ? `${Math.round((yes / helpful.length) * 100)}%` : '—'} />
      </div>

      <div className="cols-2">
        <Panel id="ins-features" title="Most-used grid features" description="Sorts, filters, edits and more across every grid on the site.">
          {features.length ? <ChartView options={{ type: 'bar', data: features, categoryKey: 'feature', series: [{ key: 'uses', name: 'Uses' }], height: 300, legend: false }} />
            : <Empty>Use a grid — sort, filter or edit something — and it appears here.</Empty>}
        </Panel>
        <Panel id="ins-pages" title="Pages visited" description="Where people spend their time.">
          {pages.length ? <ChartView options={{ type: 'column', data: pages, categoryKey: 'page', series: [{ key: 'views', name: 'Views' }], height: 300, legend: false }} />
            : <Empty>No page views yet.</Empty>}
        </Panel>
      </div>

      <div className="cols-2">
        <Panel id="ins-feedback" title={<><Icon name="note" />Latest feedback</>} count={feedback.length}
          description={FEEDBACK_ENDPOINT ? 'Also delivered to your feedback inbox.' : 'Saved in this browser. Set VITE_FEEDBACK_ENDPOINT (e.g. Formspree) to receive it by email.'}>
          {feedback.length ? (
            <ul className="fb-list">
              {feedback.slice(0, 8).map((f) => (
                <li key={f.at}>
                  <span className="fb-meta">{f.rating ? '★'.repeat(f.rating) + '☆'.repeat(5 - f.rating) : 'no rating'} · {f.topic} · {f.page} · {new Date(f.at).toLocaleString()}</span>
                  <span>{f.message || <em>(no message)</em>}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No feedback yet. The <strong>Feedback</strong> button is at the bottom-left of every page.</Empty>}
        </Panel>
        <Panel id="ins-sdk" title="Give your customers the same insight" description="Aurum Grid's usage tracker works inside their apps too — they choose where events go.">
          <pre className="pre" tabIndex={0} aria-label="Usage tracker code example">{SNIPPET}</pre>
        </Panel>
      </div>

      <Panel id="ins-log" title="Live event log" count={events.length} description="The most recent events in this tab — exactly what would be sent.">
        <div className="table-wrap" tabIndex={0} aria-label="Event log">
          <table className="audit-table">
            <thead><tr><th>Time</th><th>Event</th><th>Page</th><th>Details</th></tr></thead>
            <tbody>
              {events.slice(-40).reverse().map((e, i) => (
                <tr key={`${e.at}-${i}`}><td>{new Date(e.at).toLocaleTimeString()}</td><td>{e.name}</td><td>{e.page}</td><td><code>{e.props ? JSON.stringify(e.props) : ''}</code></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
