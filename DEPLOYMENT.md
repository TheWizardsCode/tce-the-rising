# Deployment

This document describes how the 1916: The Rising web build is published, how to
set it up for the first time, how to verify a release, and how to reproduce the
production build locally.

## Production URL

The site is published to GitHub Pages at:

**https://thewizardscode.github.io/tce-the-rising/**

GitHub Pages serves a project site under the repository path
(`/tce-the-rising/`), not at the domain root, which is why the production base
path is a first-class concern below.

## Release path

Publishing is **automatic on every push to `main`**, via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. `dev` is promoted to `main` by the release process (the ship skill's
   `dev → main` merge). Agents never push to `main` directly.
2. The push to `main` triggers the workflow, which runs the quality gates and
   then deploys.

> **Never push to `main` directly.** All work lands on `dev`; `main` is only
> advanced by the release process. The workflow runs only on a push to `main`
> (there is no `workflow_dispatch` or pull-request trigger), so unreleased work
> can never be published.

### What the workflow does

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs on
`ubuntu-latest` with a `pages` concurrency group (`cancel-in-progress: true`,
so only one deployment runs at a time) and a 360-minute job timeout (the full
unit suite includes 250-seed evidence sweeps that take tens of minutes on a
shared runner):

1. **Checkout** the repository with submodules — this composes `./core` over
   HTTPS (see [No stored credentials](#no-stored-credentials)).
2. **Setup Node.js** 20 with the npm cache.
3. **Install dependencies** — `npm ci`.
4. **Test** — `npm test` (`vitest run --project unit`). The browser project is
   not part of this gate (it needs a Playwright Chromium download and a longer
   wall clock), so no browser install step is needed.
5. **Build** — `npm run build` (`tsc --noEmit && vite build` → `dist/`). The
   build uses the single-game preset from `configs/game.json`.
6. **Configure Pages** — `actions/configure-pages@v5`.
7. **Upload artifact** — `actions/upload-pages-artifact@v3`, `path: dist`.
8. **Deploy to GitHub Pages** — `actions/deploy-pages@v4`, exposing
   `page_url`.

Because the tests and build run **before** the upload, a failing test or build
blocks deployment and publishes nothing.

### No stored credentials

The build composes the `./core` submodule from the public Tableau Card Engine
repository over **HTTPS**. `actions/checkout@v4` rewrites the SSH submodule URL
declared in [`.gitmodules`](.gitmodules) to HTTPS when no `ssh-key` is supplied,
so the workflow needs **no SSH keys and no repository secrets**. The contract
test `tests/deploy/deploy-workflow.test.ts` fails if any `secrets.` reference or
`ssh-key` input is introduced.

### Single-game content

The build uses this repository's single-game preset (`configs/game.json`),
selected by the game-discovery plugin's default. The published launcher
therefore contains exactly **1916: The Rising** plus the core-owned **Gym**; no
sibling `tce-<game>` repository is composed and the all-games preset is never
used.

### Base-path contract

The production base is derived generically from `package.json` `name`
(`/tce-the-rising/`), with a `PAGES_BASE` environment override for forks and
custom domains. `tests/deploy/pages-base-derivation.test.ts` pins the real
build output: asset URLs under `/tce-the-rising/`, the game-specific page title
(`1916: The Rising — Tableau Card Engine`), the `PAGES_BASE` override, and the
client-side 404 guard resolving under the production base.

The page title is a deliberate local edit to `index.html`:
`core/scripts/game-repo-scaffold.ts` copies `core/index.html` verbatim, so a
re-scaffold reverts the title to the generic engine title. The title assertion in
`tests/deploy/pages-base-derivation.test.ts` fails if that happens, catching the
drift before it reaches `main`.

## First-time setup

This repository must be **public** for GitHub Pages on the free organisation
plan, and Pages must be enabled once by an administrator:

1. Confirm the repository visibility is public: **Settings → General →
   Danger Zone → Change visibility** (already done — the repository was made
   public when Pages was enabled).
2. Open **Settings → Pages** for
   [`TheWizardsCode/tce-the-rising`](https://github.com/TheWizardsCode/tce-the-rising/settings/pages).
3. Under **Build and deployment → Source**, choose **GitHub Actions**.

Until this is done, the workflow's deploy step fails; once set, the next push to
`main` publishes the site.

## Verify a deployment

1. **Watch the run** — open the repository's **Actions** tab and confirm the
   latest **Deploy to GitHub Pages** run for the `main` push succeeded
   (`.github/workflows/deploy.yml`). The job summary links the deployed
   `page_url`.
2. **Load the site** — visit
   <https://thewizardscode.github.io/tce-the-rising/>, start **1916: The
   Rising** from the launcher, and confirm the browser console shows no 404s
   for the JavaScript/CSS entry bundle, card art, audio or portraits.

## Reproduce the production build locally

```bash
npm ci
npm test          # unit suite (vitest run --project unit)
npm run build     # tsc --noEmit && vite build -> dist/
npm run preview   # serves dist/ at http://localhost:4173/tce-the-rising/
```

`npm run test:dev` is the faster feedback profile (unit suite minus the heavy
250-seed evidence files). To build for a different Pages base, set
`PAGES_BASE=/your-base/ npm run build`.
