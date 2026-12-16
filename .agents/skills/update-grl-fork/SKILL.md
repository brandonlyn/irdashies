---
name: update-grl-fork
description: >-
  Rebase the patched branch onto the latest upstream release tag, verify the
  build and runtime, confirm with the user, force-push to the blyn remote,
  tag vX.Y.Z-grl, push the tag, and run npm run publish. Use when the user
  asks to update, sync, rebase, or release the GRL fork for a new upstream
  version.
---

# Update GRL Fork

Rebase the `patched` branch onto the latest upstream release tag (`vX.Y.Z`),
verify that the app builds and runs, get explicit human sign-off, and then
push, tag (`vX.Y.Z-grl`), and publish the release.

## 1. Preflight & Discover Latest Upstream Tag

1. Ensure the working tree is clean (`git status`). Stop and ask the user if
   there are uncommitted changes.
2. Inspect remotes (`git remote -v`):
   - **Upstream remote**: prefer `upstream` if present, otherwise `origin`
     (expected repo: `tariknz/irdashies`).
   - **Fork remote**: `blyn` (expected repo: `brandonlyn/irdashies`).
   - If either remote is missing or unexpected, confirm with the user before
     continuing.
3. Fetch the latest tags from the upstream remote:
   ```powershell
   git fetch <upstream-remote> --tags
   ```
4. Find the latest upstream release tag matching `vX.Y.Z` (excluding `-grl`
   suffixes):
   ```powershell
   git tag --list "v*" --sort=-v:refname | Where-Object { $_ -match '^v\d+\.\d+\.\d+$' } | Select-Object -First 5
   ```
   Let `vX.Y.Z` be the latest matching tag, and `vX.Y.Z-grl` be the target fork
   tag.
5. Check whether `vX.Y.Z-grl` already exists (`git tag --list "vX.Y.Z-grl"`). If
   it does, confirm with the user before proceeding.

## 2. Rebase `patched` onto `vX.Y.Z`

1. Check out `patched`:
   ```powershell
   git checkout patched
   ```
2. Rebase onto the target tag:
   ```powershell
   git rebase vX.Y.Z
   ```
3. Resolve any conflicts carefully while preserving both upstream changes and
   GRL fork features. Common conflict points:
   - **`package.json` & `package-lock.json`** (`chore: Add grl tag to version`):
     set both version fields to `X.Y.Z-grl`.
   - **Badge formats** (`badgeFormats.ts`, `RelativeSettings.tsx`,
     `StandingsSettings.tsx`): preserve the 4 `license-only-*` formats alongside
     upstream refactors.
   - **Demo / mock data** (`src/app/demo/demoSession.ts` and
     `src/app/demo/grlDemoDrivers.ts`): preserve GRL demo driver overrides.
4. Continue non-interactively after staging resolved files:
   ```powershell
   $env:GIT_EDITOR = "true"; git rebase --continue
   ```
5. Verify the final commit stack (`git log -n 10 --oneline`) and confirm
   `package.json` version is `X.Y.Z-grl`.

## 3. Sync Dependencies, Verify Build & Runtime

1. Sync `node_modules` with the rebased `package-lock.json` so updated upstream
   dependencies do not cause build failures:
   ```powershell
   npm ci
   ```
2. Run TypeScript typechecking:
   ```powershell
   npx tsc --project ./tsconfig.json --noEmit
   ```
3. Run targeted unit tests for fork-touched areas:
   ```powershell
   npx vitest run src/app/demo/ src/frontend/context/GrlStore/ src/frontend/components/Standings/ src/frontend/components/Settings/
   ```
   Investigate and fix any failures before proceeding.
4. Verify the app builds and launches via Electron Forge:
   ```powershell
   npm start
   ```
   Confirm Vite builds `preload`, `main`, and renderer targets without errors
   and Electron starts cleanly. (Run outside the sandbox if required for
   Electron.)

## 4. Human Confirmation Gate

**STOP here and wait for explicit user approval** before pushing, tagging, or
publishing. Present a concise summary:

- Upstream base tag: `vX.Y.Z`
- Target fork tag: `vX.Y.Z-grl`
- Rebased commit list (`git log --oneline vX.Y.Z..HEAD`) and any conflicts
  resolved
- Results of `npm ci`, `tsc --noEmit`, `vitest`, and `npm start`
- Exact release actions that will run once confirmed:
  1. `git push --force-with-lease blyn patched`
  2. `git tag vX.Y.Z-grl`
  3. `git push blyn vX.Y.Z-grl`
  4. `npm run publish`

Do **not** execute Step 5 until the user confirms everything looks good.

## 5. Push, Tag, and Publish

Once the user confirms:

1. Force-push `patched` to `blyn`:
   ```powershell
   git push --force-with-lease blyn patched
   ```
2. Tag the tip of `patched` as `vX.Y.Z-grl`:
   ```powershell
   git tag vX.Y.Z-grl
   ```
3. Push the new tag to `blyn`:
   ```powershell
   git push blyn vX.Y.Z-grl
   ```
4. Publish the Electron Forge release:
   ```powershell
   npm run publish
   ```
   > **Important:** Always use `npm run publish` (not `npm publish`). The
   > `publish` script in `package.json` runs `npx env-cmd electron-forge publish`
   > to publish the GitHub release rather than publishing to the npm registry.
5. Report the completed push, tag, and publish results to the user.
