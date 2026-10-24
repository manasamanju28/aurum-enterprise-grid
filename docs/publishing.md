# Publishing to GitHub and npm

```bash
# GitHub
gh repo create a-grid --private --source=. --push      # or: git remote add origin … && git push -u origin main

# npm (one-time): create the @a-grid organisation at npmjs.com, then
npm login
pnpm build && pnpm test
pnpm -r --filter "./packages/*" publish --access public  # pnpm rewrites workspace:* to real versions
```
Bump versions with `pnpm -r exec npm version patch` (or adopt Changesets). Packages ship only `dist/`, README and LICENSE.
