# A2 Labs Risk Register

Likelihood and impact are scored 1 (low) to 5 (high); score = likelihood × impact. Review every three months, after an incident, and before a big launch.

Last reviewed: 28 November 2026 · Owner: Divakar · Next review: February 2027

| ID | Risk | Likelihood | Impact | Score | Treatment | Owner | Status |
|---|---|---|---|---|---|---|---|
| R01 | An account is taken over (GitHub, npm, Stripe, Google), letting an attacker change code, publish a bad package or take payments | 3 | 5 | 15 | Two-factor sign-in on every account; password manager; quarterly access review; publish npm only from CI | Divakar | Open: two-factor not yet confirmed on every account |
| R02 | Changes reach `main` without the automated checks, because CI can't run and the branch isn't protected | 4 | 4 | 16 | Fix GitHub billing; upgrade to GitHub Pro; require checks before merging | Divakar | Open |
| R03 | The licence signing key is leaked or lost: keys could be forged, or no new licences issued | 2 | 5 | 10 | Never committed (checked); keep in password manager with one offline copy; plan for key rotation | Divakar | Open: backup not yet confirmed |
| R04 | Children's data in BrightSprouts is exposed or misused | 2 | 5 | 10 | Minimal child data; parent gate; data stays in UK region; DPIA before launch; no child personal data sent to AI | Divakar | Open: DPIA to write |
| R05 | A vulnerable dependency ships in a product | 3 | 4 | 12 | Weekly Dependabot; audit on every build; zero runtime dependencies in Aurum Grid; fix highs within 14 days | Claude | Treated |
| R06 | Malicious or broken release of an npm package | 2 | 5 | 10 | CI-only publishing with provenance; file list checked before release; deprecate-and-replace procedure in the incident plan | Divakar | Treated once CI runs |
| R07 | UK data protection breach of rules (no ICO fee, no privacy notice, no breach process) leads to fines or lost deals | 3 | 3 | 9 | Privacy notice on the website; incident plan with 72-hour ICO step; pay the ICO fee | Divakar | Open: ICO fee |
| R08 | A bank rejects us in vendor due diligence for missing policies or assurance | 4 | 4 | 16 | Security policy, incident plan, supplier and risk registers written; SBOM; plan a penetration test and SOC 2 Type 1 after first customers | Divakar | Partly treated |
| R09 | A founder is unavailable (one-person company): no one can fix an outage or answer a customer | 3 | 4 | 12 | Write down where everything is (this folder); give a trusted person emergency access through the password manager's emergency-access feature | Divakar | Open |
| R10 | A supplier outage or shutdown (Netlify, Stripe, Neon) stops sales or the app | 2 | 3 | 6 | Website is static and can move host in an hour; code and data exportable; supplier register lists each one | Divakar | Accepted |
| R11 | Outreach breaks UK marketing rules (PECR) or spams prospects | 2 | 3 | 6 | Only corporate addresses by email; opt-out in every message; approval before sending; daily limits | Claude | Treated |
| R12 | AI-assisted work introduces a bug or a false claim in marketing | 3 | 3 | 9 | Every change goes through the same tests; no claims of customers, certifications or numbers without evidence | Claude | Treated |
