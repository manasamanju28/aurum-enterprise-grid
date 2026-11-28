# A2 Labs Incident Response Plan

| | |
|---|---|
| Version | 1.0 |
| Owner | Divakar (security lead) |
| Next review | After every incident or drill, and at least once a year |

## Contacts

| Who | How |
|---|---|
| Security lead (decides and leads) | Divakar, manasaneelavar@gmail.com |
| Vulnerability reports from outside | manasaneelavar@gmail.com (listed in `security.txt` and SECURITY.md on every product) |
| UK data regulator | Information Commissioner's Office: report a breach at ico.org.uk/for-organisations/report-a-breach, helpline 0303 123 1113 |
| Payment problems | Stripe Dashboard → Support |
| Hosting | Netlify support; for BrightSprouts, the API host and Neon support |

## Severity

| Level | Examples | Start within |
|---|---|---|
| **Critical** | Customer or children's personal data exposed; a live secret leaked (Stripe, signing key, database); an attacker in one of our accounts; malicious code published to npm | 1 hour |
| **High** | A vulnerability in shipped code that can be exploited; a website or service down for customers; a lost laptop | 4 hours |
| **Medium** | A vulnerability that needs unusual conditions; a suspicious sign-in attempt that was blocked | 2 working days |
| **Low** | A hardening suggestion; a problem in build tools only | Next planned release |

## Steps

1. **Report.** Whoever notices it tells the security lead at once, with what they saw and when. Don't delete anything: it is evidence.
2. **Record.** Open an incident log (template below). Write down every action with its time.
3. **Contain.** Stop the harm first:
   - Leaked secret: revoke and replace it at the provider, then remove it from wherever it leaked.
   - Compromised account: change the password, sign out all sessions, check two-factor and recovery settings, review recent activity.
   - Bad npm release: deprecate the version (`npm deprecate`) and publish a fixed one; unpublishing is a last resort.
   - Website or API: roll back to the last good deploy.
4. **Assess personal data.** Was personal data lost, changed, exposed or made unavailable? Whose data, how much, and how sensitive? Children's data is always treated as high risk.
5. **Notify.**
   - **ICO: within 72 hours** of becoming aware of a personal data breach, unless it is unlikely to put people at risk. Record the reason if you decide not to report.
   - **Affected people: without undue delay** if the breach is likely to put them at high risk, in plain words, saying what happened and what they should do.
   - **Customers:** banks and other business customers as their contracts require (usually 24–72 hours).
   - **Vulnerability reporters:** acknowledge within 2 working days, and tell them when it is fixed.
6. **Fix.** Remove the cause, add a test that would have caught it, and release.
7. **Review.** Within 5 working days: what happened, why, what went well, what we change. Update the risk register and this plan.

## Incident log template

```
Incident ID:            INC-YYYY-NN
Reported by / when:
Severity:
What happened:
Systems and data affected:
Personal data involved? (whose, how many, what kind):
Timeline (time — action — who):
Contained at:
ICO notified? (yes, at … / no, because …):
People / customers notified? (who, when, how):
Root cause:
Changes made:
Closed at:
```

## Practice

Run one practice drill a year (for example: "a Stripe key was pushed to GitHub at 9am"), follow these steps on paper, and record what to improve.
