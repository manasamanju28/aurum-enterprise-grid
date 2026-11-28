# A2 Labs Information Security Policy

| | |
|---|---|
| Version | 1.0 |
| Approved by | Divakar (owner, A2 Labs) |
| Approved on | ____ (sign and date when approved) |
| Next review | November 2027, or sooner after a major change or incident |
| Applies to | Everyone who works on A2 Labs products (Aurum Grid, Pulse, BrightSprouts, Pip's Learning Land) and every account, device and supplier used to build, sell or run them |

## 1. Why this policy exists

A2 Labs sells software to banks and builds learning apps for children. Customers trust us with their code, their users' data and, for BrightSprouts, their children's data. This policy sets the rules that keep that trust. Breaking a rule on purpose is a disciplinary matter for staff and ends the contract for contractors.

## 2. Roles

- **Owner and security lead: Divakar.** Approves this policy, owns the risk register, decides on incidents and is the contact in `security.txt` and SECURITY.md.
- **Everyone else** (staff, contractors, AI assistants acting for A2 Labs): follows this policy and reports anything suspicious at once to the security lead.

## 3. Accounts and access

1. Every company account uses a unique password from a password manager and **two-factor sign-in** (authenticator app or passkey; not SMS where a stronger option exists). This covers GitHub, npm, Stripe, Netlify, Google, LinkedIn, Typefully, Neon, OpenAI, ElevenLabs and any new service.
2. Access is given only for what a person's job needs, and removed the same day they stop needing it.
3. Shared logins are not allowed. Where a service has only one login (e.g. a social account), the account holder is named in the access list.
4. The security lead reviews the access list every three months and records the review date.
5. Admin rights (GitHub owner, Stripe administrator, npm publish) are held by the security lead only, plus named people approved by them.

## 4. Devices

1. Work is done only on devices with full-disk encryption (FileVault on Mac), automatic screen lock after 5 minutes or less, and automatic operating-system updates.
2. A lost or stolen device is reported to the security lead within 1 hour, and its sessions are signed out and passwords changed.

## 5. Code and releases

1. Source code lives only in A2 Labs' private GitHub repositories.
2. Secrets (API keys, signing keys, database passwords) never go into code, tickets, chat or email. They live in the hosting provider's secret store or the password manager. The licence signing key is kept in the password manager with one offline copy.
3. Every change runs the automated checks (build, types, lint, unit and browser tests, dependency audit) before it reaches `main`. Once GitHub billing allows it, `main` is protected so that failing checks block a merge.
4. Dependencies are kept up to date by weekly Dependabot pull requests. A known high or critical vulnerability in shipped code is fixed within 14 days; moderate within 30 days.
5. npm packages are published only from CI, with two-factor sign-in, and the file list is checked before each release.

## 6. Data

1. We collect only the personal data we need, and say what we collect in each product's privacy notice.
2. Children's data (BrightSprouts, Pip): parents own the account; a child profile holds only a nickname, age band and progress; no advertising; no child's name, photo, voice or location is sent to an AI service. A data protection impact assessment is completed before launch.
3. Customer data from Aurum Grid and Pulse stays in the customer's own systems. Our libraries send nothing to us.
4. Personal data is deleted when its retention period in the privacy notice ends.
5. Production data is never copied into test or demo environments.

## 7. Suppliers

Any service that will hold our or our customers' data is added to the [supplier register](supplier-register.md) before use, with what data it holds, where, and its security report. Suppliers are reviewed every year.

## 8. Incidents

Anything that might be a security or data incident (a leaked key, a lost device, a suspicious sign-in, a vulnerability report, unexpected data exposure) is reported at once to the security lead and handled under the [incident response plan](incident-response-plan.md).

## 9. Risks

Security risks are recorded in the [risk register](risk-register.md), each with an owner and a treatment, and reviewed every three months.

## 10. Exceptions

An exception to this policy needs the security lead's written approval, a reason, and an end date, and is recorded in the risk register.
