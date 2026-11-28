# A2 Labs Supplier Register

Every service that holds A2 Labs' or customers' data. Add a supplier **before** using it. Review every year, and whenever a supplier changes its terms or has a breach.

Last reviewed: 28 November 2026 · Owner: Divakar · Next review: November 2027

| Supplier | Used for | Products | Data it holds | Personal data? | Where | Security evidence to file | Status |
|---|---|---|---|---|---|---|---|
| GitHub | Source code, CI, releases | All | Source code, build logs | Developer names and emails | US | GitHub's SOC 2 report (via GitHub's trust portal) | In use |
| npm | Publishing packages | Aurum Grid, Pulse | Published packages | Maintainer account | US | npm/GitHub security documentation; two-factor publishing | In use |
| Netlify | Website hosting | Aurum Grid website | Website files, server logs | Visitor IP addresses in logs | US / global edge | Netlify's SOC 2 report; data processing agreement | In use |
| Stripe | Payments | Aurum Grid Enterprise | Purchases, invoices | Buyer name, email, address; card data stays with Stripe | US / EU | PCI DSS Level 1 attestation; Stripe data processing agreement | In use |
| Google (Gmail) | Email: sales, support, licence keys | All | Emails | Customer names and emails | US / EU | Google's ISO 27001 and SOC 2 reports | In use |
| Typefully | Scheduling LinkedIn posts | Marketing | Post drafts, LinkedIn connection | Account holder only | Check Typefully's terms | Typefully privacy and security page | In use |
| LinkedIn | Marketing and outreach | Marketing | Posts, messages | Prospects' public profile data | US / Ireland | LinkedIn privacy policy | In use |
| Neon | BrightSprouts database | BrightSprouts | Parent accounts, child profiles, progress | **Yes, including children's data** | AWS London (eu-west-2) | Neon's SOC 2 report; data processing agreement | Before launch |
| BrightSprouts API host (Cloud Run or Railway, to be chosen) | Running the BrightSprouts API | BrightSprouts | Requests and logs | Yes | Choose a UK or EU region | Provider's SOC 2 / ISO 27001 report | Before launch |
| Cloudflare (Pages, R2) | BrightSprouts web app and voice files | BrightSprouts | Static files | Visitor IP addresses in logs | Global edge | Cloudflare's SOC 2 report; data processing agreement | Before launch |
| Resend | BrightSprouts emails to parents | BrightSprouts | Emails | Parent emails | Check Resend's terms | Resend security documentation | Before launch |
| OpenAI | Optional AI and voice features | BrightSprouts | Prompts sent by the app | Must not include children's names, photos, voices or locations | US | OpenAI data processing addendum; API data not used for training | Optional |
| ElevenLabs | Optional character voices | BrightSprouts | Text to speak | Must not include personal data | US / EU | ElevenLabs data processing agreement | Optional |
| Contact form provider (e.g. Formspree) | Website contact and feedback forms | Aurum Grid website | Messages | Names, work emails | Check provider's terms | Provider's data processing agreement | Only if configured |
| Anthropic (Claude) | Engineering and marketing assistant | All | Code, documents and messages shared in sessions | Business contacts in drafts | US | Anthropic commercial terms and trust portal | In use |

## For each supplier, keep

1. A link to its terms and data processing agreement (accepted, with date).
2. Its current security report (SOC 2, ISO 27001 or PCI), or a note of what it publishes instead.
3. Which A2 Labs account owns it, with two-factor sign-in on.
4. What happens to our data if we leave.
