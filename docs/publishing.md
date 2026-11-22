# Publishing to GitHub and npm

For the full 0.6 release checklist (both editions, Stripe, website, onboarding) see [deploy.md](deploy.md).
All packages are public on npm: Community packages are MIT, Enterprise packages carry the Enterprise licence.

## 1. Push to GitHub
```bash
gh repo create manasamanju28/aurum-enterprise-grid --private --source=. --push
# or: git remote add origin git@github.com:manasamanju28/aurum-enterprise-grid.git && git push -u origin main
```
Replace `YOUR-ORG` in `packages/aurum-grid/package.json` (repository/homepage) and the contact address in `SECURITY.md`.

## 2. Reserve the names on npm (one time)
1. Create an npm account and enable 2FA.
2. Create the organisation **aurum-grid** at npmjs.com → Add organisation. This gives you the `@aurum-grid/*` scope.
3. Check the unscoped name: `npm view aurum-grid`. If it is taken, rename `packages/aurum-grid` to something like
   `@aurum-grid/all`, and update the README snippets.

## 3. Publish from your machine
```bash
npm login
pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm -r --filter "./packages/*" publish --access public    # pnpm rewrites workspace:* to the release version
```

## 4. Or publish from CI (recommended)
1. Create an npm **automation** token and add it to GitHub as the `NPM_TOKEN` secret, in an environment named `npm`.
2. Bump versions: `pnpm release 0.6.1` (sets every version).
3. Commit and push to `main` (a tag such as `v0.6.1` also works, but is not needed).
4. `.github/workflows/release.yml` sees a version that is not on npm yet, and then:
   - audits dependencies;
   - runs every check;
   - publishes to npm (provenance is off while the repository is private: npm requires a public repository for it);
   - tags the commit `vX.Y.Z` and attaches the `.tgz` tarballs to a GitHub release.

   Pushes that do not change the version do nothing: a version already on npm is never published twice.

## Try the tarballs locally first
```bash
mkdir -p release && pnpm -r --filter "./packages/*" exec pnpm pack --pack-destination "$PWD/release"
cd /some/app && npm install /path/to/release/aurum-grid-core-0.6.0.tgz   # Community; add aurum-grid-enterprise-0.6.0.tgz for Enterprise
```
Packages ship only `dist/`, README and LICENSE.
