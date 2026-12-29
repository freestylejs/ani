# Contributing

Thanks for your interest in contributing to Freestyle Engineering. We're happy to have you here.

Please take a moment to review this document before submitting your first pull request. We also strongly recommend that you check for open issues and pull requests to see if someone else is working on something similar.

If you need any help, feel free to reach out to us by opening an issue.

## About this repository

This repository is a monorepo.

- We use [pnpm](https://pnpm.io) and [`workspaces`](https://pnpm.io/workspaces) for development.
- We use [Turborepo](https://turbo.build/repo) as our build system.
- We use [changesets](https://github.com/changesets/changesets) for managing releases.
- The public surface is pinned. `surface/*.txt` list every name each public entry exports, read from the packed declarations (`dist/*.d.ts`); `pnpm surface:check` (in `test:ci`, after the build) fails when a build no longer matches its snapshot. After a deliberate change run `pnpm surface:write` (it builds first) and add a changeset at the bump that core `ARCHITECTURE.md` C-10.1 prescribes (the one release rule: what a snapshot holds, which change is major or minor, the base). `pnpm surface:gate` (run by `test:ci`) takes its base from `--base`, `ANI_SURFACE_BASE` or `ANI_SIZE_BASE` (CI sets the pull request's merge base) and otherwise the merge base with `origin/main`; it fails without one. `test:ci` also runs the packed-artifact gate (`pnpm test:artifacts`: tarballs, attw, publint) after the build. `@freestylejs/ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are one `fixed` group in `.changeset/config.json`, released under one version number (`changeset status` computes 3.0.0 for all six); `ani-gesture` is versioned alone (1.0.0). Core is a peer dependency of layout and of every adapter, so a version bump of the group moves every peer range with it.

## Structure

This repository is structured as follows:

```
packages
├── binding
├── core
├── gesture
├── layout
├── react
├── solid
├── svelte
├── vue
└── web
```

| Path | Description |
| --- | --- |
| `packages/binding` | Private: what the React and Solid adapters share, built into each. |
| `packages/core` | The core animation engine. |
| `packages/gesture` | Pointer-gesture ownership and the release-velocity contract. |
| `packages/layout` | Declarative layout animation and presence. |
| `packages/react` | `React` hooks and components for the animation engine. |
| `packages/solid` | The `Solid 2` adapter: the React one, name by name. |
| `packages/svelte` | `Svelte` utilities for the animation engine. |
| `packages/vue` | `Vue` composables for the animation engine. |
| `packages/web` | The `Next.js` application for the documentation website. |

## Development

### Fork this repo

You can fork this repo by clicking the fork button in the top right corner of this page.

### Clone on your local machine

```bash
git clone https://github.com/freestylejs/ani.git
```

### Navigate to project directory

```bash
cd {ani}
```

### Create a new Branch

```bash
git checkout -b {new-branch}
```

### Install dependencies

```bash
pnpm install
```

### Start development

```bash
pnpm dev
```

#### Run a workspace

You can use the `pnpm --filter=[WORKSPACE]` command to start the development process for a workspace.

> Examples

1. To run the documentation website:

```bash
pnpm --filter=@freestylejs/ani-web dev
```

2. To work on the core package in watch mode:

```bash
pnpm --filter=@freestylejs/ani-core dev
```

### Development loop

`next dev` of `@freestylejs/ani-web` is linked to the library **sources**: `@freestylejs/ani-core`, `@freestylejs/ani-gesture`, `@freestylejs/ani-layout` and `@freestylejs/ani-react` (every subpath the app imports) resolve to `packages/*/src`, compiled by Next (Turbopack aliases, webpack aliases for `next dev --webpack`, and `transpilePackages`). Editing a library file hot-reloads the page; there is no `tsup --watch`, no `dist` rebuild and no dev-server restart.

```bash
pnpm --filter=@freestylejs/ani-web dev          # Turbopack (default)
pnpm --filter=@freestylejs/ani-web exec next dev --webpack
```

- Measured on a heavily loaded machine (load average about 75): an edit of `packages/layout/src/scope.ts` reached the browser in 1.1 to 2.1 s with Turbopack and about 2.4 s with webpack, versus about 55 s before (rebuild of `dist`, then a restart of the dev server). Treat these numbers as advisory.
- Core runs as a development build from source: `__ANI_DEV__` is undefined there and defaults to `true` (`packages/core/src/env.ts`), so every dev warning is active.
- `next build` and `next start` keep consuming the built `dist` (the production truth). `pnpm --filter=@freestylejs/ani-web build` first runs `scripts/assert_fresh_dist.mjs`, which fails when a package's `src` (or `tsup.config.ts`) is newer than its `dist`. Rebuild with `pnpm build` (or `pnpm turbo run build --filter=@freestylejs/ani-web^...`); `turbo run build` already builds the dependencies first (`dependsOn: ["^build"]`).
- The source link lives in `scripts/source_link.mjs`; it is applied only when `NODE_ENV` is `development`. When the web app starts importing a new workspace specifier (a new package or subpath), add it to `SOURCE_ENTRIES` there: `node --test scripts/source_link.test.mjs` fails until you do.
- Published manifests are untouched: no `exports` or `main` field points at `src`.
- Editor types for the web app still come from `dist/*.d.ts`; rebuild (`pnpm --filter=@freestylejs/ani-react build`) to refresh them after changing a public type.
- One difference between the two graphs: the built files of `@freestylejs/ani-react` carry a `'use client'` banner (`packages/react/tsup.config.ts`), its sources do not. Import it from client components (the web app does), so dev and build agree.

### CI parity

`.github/workflows/test.yml` is the gate. To reproduce it locally:

- Use Node 24 and the pnpm version in the `packageManager` field of `package.json`.
- `pnpm test:ci` runs the `test` job's gate: `pnpm check` (biome, `scripts/spec_check.ts` and `scripts/reference.ts`), `pnpm test:spec`, `pnpm test:reference`, `pnpm test:source-link`, `pnpm ts:typecheck`, `pnpm build`, `pnpm surface:check`, `pnpm test:surface`, `pnpm surface:gate`, `pnpm test:artifacts` (pack every package, install the tarballs in a temporary consumer, import, require and server-render the entries, publint and attw), `pnpm test:coverage` (vitest with coverage thresholds), `pnpm test:bench-layout`, `pnpm test:browser-harness`, `pnpm test:release` and `pnpm test:size`. The job then runs `pnpm test:react18` and a soak smoke; the `artifacts` job runs the same packed gate again on the oldest supported Node. The packed gate tests the current Node and the `engines.node` floor, so every job that runs `test:ci` or `test:artifacts` (the `test`, `artifacts` and publish jobs) first sets up the floor through `.github/actions/node-floor`, which exports its binary as `ANI_ARTIFACT_NODE_OLD`; run it locally with that variable set to a Node of the floor's major. Locally the release gates take their base from `ANI_SIZE_BASE` (`pnpm size` and `pnpm surface:gate`), by default the merge base with `origin/main`.
- **Documentation is executable.** Every `ts`, `tsx`, `vue` and `svelte` fence of a README, `packages/solid/src/API.md` and the docs site (`packages/web/content/docs`) is type-checked against the public entries by `packages/core/src/__tests__/docs` (in `pnpm test`) and has a runtime consumer, partitioned by `consumers.ts` and checked by `fence_inventory.test.ts`: `core-run` (imports only core: run on a faked frame loop), `recipe` (info flag; a recipe suite loads the exact body from the page and drives it with the pointer driver), `smoke` (info flag; the suite of the framework mounts the page's component with its own assertions: React, Vue's SFC compiler, Svelte's compiler, Solid's compiler), `react`, `solid`, `vue`, `svelte` and `script` (the generic runtime suite of that kind mounts or runs the fence, raises every pointer event on every element, lets frames pass, releases the owner and fails on anything the page's code throws or any subscriber left behind), `own-runner` (a test dedicated to that fence) or a declaration listing (checked as ambient declarations). Solid's JSX is compiled to Solid's own hyperscript by `compileSolidJsx` (the repository has no `babel-preset-solid`). Shell commands, configuration, output and diffs (`sh`, `bash`, `text`, `css`, `diff`) are not code under test. Mark a fence `live` when it intentionally leaves a motion playing and `throws` when it must throw an Ani error; `nocheck="reason"` is capped at five in all. A removed name fails the same suite, and so does a type-like name in prose that no snapshot declares and a promise of the owned-write warning that is not bounded to what is measured. `docs/reference/*.mdx` is generated from `surface/*.txt` (`pnpm reference:write`, also run by `pnpm surface:write`) and `pnpm check` fails when it drifts, so every public name has a reference entry. The map from every concept and recipe case to its page and oracle is `docs/recipes/index.mdx`, verified by `docs_map.test.ts`.
- The `browser` job needs Playwright browsers (`pnpm exec playwright install --with-deps chromium webkit`) and a real environment, not a sandbox: `pnpm test:browser --browser chromium --coverage`, `pnpm test:browser --browser webkit`, the production proxies (`pnpm test:browser --browser <chromium|webkit> --build production --case 'qualification:*'`), the Tier-0 production work gates (`--build production --case 'tier0:*'`, both browsers), `pnpm test:bench` and `pnpm bench:browser --smoke`.
- The `artifacts` job tests the published files, not `src`: `pnpm build`, then `pnpm test:artifacts` (`pnpm pack` every package, install the tarballs into a temporary consumer, import and require every `exports` entry, server-render a React layout scope, bundle with esbuild in production, publint and attw, the `'use client'` directive) under Node 24 and the `engines.node` floor of the packages (CI passes that Node's binary in `ANI_ARTIFACT_NODE_OLD`; locally the nvm install of the floor's major is used), and `pnpm test:artifacts-browser` (the `qualification:*` production proxies in Chromium against the packed bundle). The tests build their consumer under the system temp directory, never in the repository.
- Further jobs of `test.yml` run on pull requests or on a schedule: `perf-ab` (the Tier-1 relative A/B gate, `bench/perf/README.md`), `property-nightly` (500 cases per property and the 10,000-seed sequence tier), and `firefox-nightly` (the Firefox scroll-anchoring rows). `qualification.yml` runs the packed-artifact production proxies nightly and on dispatch (advisory); `pnpm qualification:proxies` reproduces it.
- Property tests generate `ANI_PROPERTY_RUNS` cases (default 100, which is also what the `test` job runs; the nightly `property-nightly` job runs 500).
- Run biome through the local binary: `node_modules/.bin/biome check --write <files>`.

## Releasing

A release is two pull requests' worth of work, in this order:

1. **Merge the change** with its changeset. The surface and size gates read the changesets of the range, so do not run step 2 in the same squash.
2. **Version.** On a branch from `main`, run `pnpm pkg:version`. It consumes the changesets (`changeset version`), sets every Ani peer range to the caret of the version beside it, writes gesture's `PACKAGE_VERSION`, and formats what it wrote. Open a pull request with the result, and merge it when CI is green.
3. **Publish.** Run the `Publish` workflow on `main`: first as it is (a dry run), then with `dry_run` off. It stops while a changeset is still waiting, runs `pnpm test:ci`, and publishes with provenance, for which npm reads `repository` in each `package.json`. It needs the secret `NPM_TOKEN`, with the right to create packages in the `@freestylejs` scope.
4. **Tag** the published commit: the workflow has no right to push tags.

## Documentation

The documentation for this project is located in the `web` workspace. You can run the documentation locally by running the following command:

```bash
pnpm --filter=@freestylejs/ani-web dev
```

Documentation is written using [MDX](https://mdxjs.com). You can find the documentation files in the `packages/web/content/docs` directory.

## Commit Convention

Check [commit convention](./assets/commit.md).

## Testing

Tests are written using [Vitest](https://vitest.dev). You can run all the tests from the root of the repository.

```bash
pnpm test
```

Please ensure that the tests are passing when submitting a pull request. If you're adding new features, please include tests.
