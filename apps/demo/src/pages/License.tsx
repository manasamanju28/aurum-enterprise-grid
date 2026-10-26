import { useEffect, useState } from 'react';
import { LicenseManager, TRIAL_DAYS, type LicenseStatus } from '@aurum-grid/core';
import { PageHeader, Panel, Btn, StatusPill } from '../components';

const INSTALL = `npm install @aurum-grid/core @aurum-grid/react @aurum-grid/enterprise

import { createGrid, LicenseManager } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';

LicenseManager.setLicenseKey('AGRID1.…');   // omit during your 30-day trial
registerEnterprise();

createGrid(document.getElementById('grid'), {
  columnDefs: [{ field: 'make' }, { field: 'price', type: 'numericColumn' }],
  rowData: [{ make: 'Tesla', price: 64950 }],
  theme: 'aurum',
});`;

export default function LicensePage() {
  const [status, setStatus] = useState<LicenseStatus>(LicenseManager.getStatus());
  const [key, setKey] = useState('');
  useEffect(() => {
    void LicenseManager.ready().then(setStatus);
    return LicenseManager.subscribe(setStatus);
  }, []);
  const tone = status.state === 'valid' ? 'ok' : status.state === 'trial' ? 'warn' : status.state === 'checking' ? 'off' : 'error';
  return (
    <div className="stack">
      <PageHeader title="Licensing">Try every feature free for {TRIAL_DAYS} days. After that, one annual licence per developer removes the watermark.</PageHeader>
      <div className="cols-2">
        <Panel title="Aurum Grid Enterprise" id="price">
          <div className="price">$50 <small>per developer, per year</small></div>
          <ul className="check-list">
            <li>Core grid, React, Vue and web-component adapters</li>
            <li>Pivoting, ranges, Excel import/export, advanced filter, tool panels, saved views</li>
            <li>Charts, dashboards, AI analysis, Gantt and MCP server packages</li>
            <li>Deploy to unlimited end users; renews yearly</li>
          </ul>
          <p className="hint">Keys are signed offline with Ed25519. The library verifies them without calling a server, and an expired licence never breaks your app — it only shows a watermark.</p>
        </Panel>
        <Panel title="This browser" id="status">
          <StatusPill tone={tone}>{status.message}</StatusPill>
          <form className="stack" style={{ marginTop: 12, gap: 8 }} onSubmit={(e) => { e.preventDefault(); void LicenseManager.setLicenseKey(key); }}>
            <label htmlFor="lic" className="field-label">Licence key</label>
            <textarea id="lic" className="control" rows={3} spellCheck={false} placeholder="AGRID1.…" value={key} onChange={(e) => setKey(e.target.value)} />
            <div className="toolbar">
              <Btn type="submit" variant="primary" disabled={!key.trim()}>Apply key</Btn>
              <Btn onClick={() => { setKey(''); void LicenseManager.setLicenseKey(null); }}>Remove key</Btn>
            </div>
          </form>
        </Panel>
      </div>
      <Panel title="Install" id="install"><pre className="pre" style={{ maxHeight: 'none' }}>{INSTALL}</pre></Panel>
    </div>
  );
}
