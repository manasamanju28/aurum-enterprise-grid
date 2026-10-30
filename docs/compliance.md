# Regulatory controls for banks

**Please read this first.** No software library is "compliant" with GDPR, PCI DSS, SOX, DORA or any
other regulation by itself. Compliance belongs to your firm: its processes, infrastructure,
contracts and audits. Aurum Grid gives you **technical controls** that support those obligations.
This page maps each control to the requirement it helps with, so your compliance and audit teams can
assess it. All controls are **opt-in**: nothing below is switched on unless you configure it.

## Control map

| Control in Aurum Grid | How to switch it on | Helps with | Notes |
|---|---|---|---|
| **Card number masking**: first 6 + last 4 digits only | `colDef.mask: 'pan'` | PCI DSS v4 req. **3.4.1**: no more than the BIN and last four digits displayed without a business need | Applies to cells, copy, every export, charts and the audit log. Reveal per role with `api.setColumnsUnmasked()`, only with a documented business need |
| **PII masking** (names, emails, IBANs, custom) | `colDef.mask: 'initials' \| 'email' \| 'last4' \| 'full' \| fn` | GDPR / UK GDPR **Art. 5(1)(c)** data minimisation; **Art. 25** data protection by design and by default | Masked values are never sent to AI features or written to the audit log in clear |
| **Tamper-evident audit trail** (who, when, old → new, SHA-256 hash chain) | `createAuditTrail(api, { user, onRecord })` | **SOX §404** controls over financial data changes; **SEC 17a-4(f)** audit-trail alternative (2022 amendments: recreate the original record after modification or deletion, with date, time and identity); FCA record-keeping rules | Stream `onRecord` to your SIEM or WORM store. `verify()` and `verifyAuditChain()` prove nothing was altered. The retention period is set by your storage, not the grid |
| **Maker-checker (four-eyes) approval** | `createApprovalWorkflow(api, { user, canApprove })` | Segregation of duties (SOX / internal control frameworks); reference and static data change control | The person who made a change can't approve it. Submit, approve and reject are audited |
| **Export and copy policy** | `createExportPolicy(api, { user, allow, stamp, stampCopies })` | Data-loss prevention; GDPR **Art. 32** security of processing | Blocks CSV, Excel, PDF **and clipboard copying** per role. Stamps "Exported by … — Confidential" and audits every attempt, including blocked ones |
| **On-screen watermark** (viewer and time) | `createScreenWatermark(api, { text })` | Data-loss deterrence for confidential screens | Hidden from screen readers; doesn't intercept clicks |
| **Privacy screen** (hide data when idle or when the tab is hidden) | `createPrivacyScreen(api, { idleMs, unlock })` | Supports PCI DSS **8.2.8** (re-authenticate after 15 minutes idle); clean-desk policies | Your `unlock()` callback can re-check the user's session. The grid is made `inert` while locked, and an open edit is cancelled |
| **Data-quality flags and comments** | `createCellComments(api, …)`, `highlightAnomalies` | **BCBS 239** Principle 3 *Accuracy and Integrity*, Principle 4 *Completeness* | Lets users flag wrong values at the source; anomaly detection runs in the browser |
| **Change tracking** since a snapshot | `takeSnapshot` / `highlightChanges` | Intraday reconciliation; four-eyes review | |
| **Software bill of materials** (CycloneDX 1.5) | `pnpm sbom`; attached to every GitHub release | **DORA** (Regulation (EU) 2022/2554, applicable since 17 January 2025): ICT third-party risk management and the register of information | Aurum Grid has **no third-party runtime dependencies**; the SBOM script fails if one is ever added |
| **Strict Content-Security-Policy and Trusted Types** | Nothing to configure; see `docs/security-overview.md` | Secure software development (e.g. EBA ICT and security risk guidelines, DORA ICT risk management) | Tested in a real browser on every release |
| **Accessibility (WCAG 2.2 AA)** | Built in; see `docs/accessibility.md` | Equality Act 2010 (UK), European Accessibility Act, Section 508 | Automated and keyboard tests on every release; screen-reader audit recommended before a formal claim |

## What stays with your firm

- **Identity and access.** Sign-in, MFA and session management (the grid takes the user from your `user()` callback).
- **Keeping records.** Retention periods, legal holds and WORM storage for the audit stream.
- **Data residency and encryption.** In transit (TLS) and at rest, in your APIs and databases.
- **Vendor due diligence.** Your third-party register, contracts (DORA Art. 28–30 terms), penetration tests and the licence agreement.
- **Policies.** Deciding which roles may see unmasked data, export or copy, and documenting the business need.

## Sources

- PCI Security Standards Council FAQ on PAN masking (req. 3.4.1): https://pcisecuritystandards.org/faq/articles/Frequently_Asked_Question/how-can-an-entity-meet-pci-dss-requirements-for-pan-masking-and-truncation-if-it-has-migrated-to-8-digit-bins
- PCI Security Standards Council FAQ on req. 8.2.8 (15-minute idle re-authentication): https://www.pcisecuritystandards.org/faq/articles/Frequently_Asked_Question/what-is-the-purpose-of-pci-dss-requirement-8-2-8-which-requires-users-to-reauthenticate-after-15-minutes-of-idle-time
- DORA applicability and third-party obligations: https://natlawreview.com/article/dora-becomes-applicable-eu
- SEC Rule 17a-4 2022 amendments (audit-trail alternative): https://www.mayerbrown.com/-/media/files/perspectives-events/publications/2022/10/legal-update--sec-adopts-amendments-to-electronic-recordkeeping-requirements-for-brokerdealers-and-sbs-entities.pdf
- BCBS 239 principles: https://en.wikipedia.org/wiki/BCBS_239
