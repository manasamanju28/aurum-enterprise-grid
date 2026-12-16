# Releasing Aurum Grid

Every package is public on npm under the MIT licence. Releases are automatic once the version changes on `main`.

## Release a new version

```bash
git checkout main && git pull
pnpm install && pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm e2e
pnpm release 0.9.1          # sets the version everywhere and adds a CHANGELOG heading: fill it in
git commit -am "Release v0.9.1" && git push
```

- The **Release to npm** workflow runs every check, publishes all packages, tags `v0.9.1` and creates the GitHub release.
  It needs the `NPM_TOKEN` secret in the `npm` environment (an npm granular token with publish rights to the
  `@aurum-grid` scope and the `aurum-grid` package).
- **Netlify** rebuilds the website from `main` on every push (settings in `netlify.toml`).

## Check it worked

1. `npm view aurum-grid version` shows the new version.
2. The website footer shows the new version.
3. The GitHub release lists the packages and the SBOM.

Website settings (contact form, sponsor link, analytics) are described in [website.md](website.md).
