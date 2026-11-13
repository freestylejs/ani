# Brief H-mid · P0 tasks 0.C (source-linked dev loop) and 0.F (timing policy)

Read first, in order: briefs/00_common.md → strategy/final.md (all) → strategy/devcycle.md (W1, W5) →
00_plan.md → 01_decisions.md → p0_plan.md (tasks 0.C and 0.F are your authority; their Acceptance
lists are your definition of done).

## Why these tasks exist (teleology)
The final goal is a library whose behaviour is proven by deterministic tests and whose developers get
truthful, fast feedback.
- 0.C removes the 55-second rebuild-and-restart loop (finding D1): "a library change silently tests
  stale dist" must become impossible.
- 0.F removes wall-clock judgments from deterministic suites (findings D4/D8): a loaded machine must
  never flip a verdict.
Both serve R8 (evidence tiers).

## Files you own (edit only these)
- `packages/web/next.config.mjs`, `packages/web/tsconfig.json`, `packages/web/package.json` (scripts
  only), `turbo.json`, new files under `scripts/` for the freshness guard.
- `CONTRIBUTING.md`: only a new "Development loop" section.
- `vitest.config.ts`; property tests under `packages/*/src/__tests__/property/**`, and any other test
  file whose only change is removing a wall-clock timeout in favour of `ANI_PROPERTY_RUNS`.
- `tests/browser/cases/ios_quality.ts`: only `ExposureControlledRelease`.
- `tests/browser/cases/react_layout.ts` (+ `react_layout_r18*.ts` if they re-export): only the cases
  J27/E5 and helpers used only by them.
- `.github/workflows/test.yml`: the `ANI_PROPERTY_RUNS` env for PR jobs plus a nightly schedule job with
  500 runs.

Anything else (e.g. tests/browser/README.md, other docs) is the director's: put the text you need in
your report.

## Specific guidance
- **0.C.**
  - Core reads `__ANI_DEV__` and defaults it to true when undefined (`packages/core/src/env.ts`), so a
    source-linked dev build needs no define.
  - Next is 16.x with Turbopack. Prefer a dev-only `turbopack.resolveAlias` + `transpilePackages`, and a
    webpack `resolve.alias` for `--webpack`.
  - The aliases must cover every subpath the web app imports: grep
    `@freestylejs/` in packages/web/src (e.g. `@freestylejs/ani-react/layout`).
  - `next build` must keep using dist. Check how `turbo.json` `build` `dependsOn: ["^build"]` already
    applies to the web package: if `pnpm --filter @freestylejs/ani-web build` does not build its
    workspace deps first, add the guard.
  - To prove HMR, run your OWN dev server on port 3312 OUTSIDE the sandbox (Turbopack's watcher hits
    EMFILE inside it). Never touch port 3311, which belongs to the director. Stop your server when
    done, and leave the edited scope.ts string exactly as it was.
- **0.F.**
  - ExposureControlledRelease relies on 20 ms `setTimeout` gaps producing a fast trusted flick; under
    load the velocity collapses and its guard throws. J27/E5 compare a presence exit release time to
    ≈ 0.2 s.
  - First establish whether each case uses the manual clock or the real clock (read the case).
  - Prefer making the judgment independent of wall-clock spacing (e.g. assert against the velocity the
    gesture actually measured, or drive the manual clock). Relocate to a labelled proxy tier only if the
    case's purpose is intrinsically real-time, and keep the same assertion.
  - Run each fixed case 5× in Chromium and 5× in WebKit
    (`node tests/browser/run.ts --browser <b> --case '<module>:<case>'`, outside the sandbox).
  - Property tests: `packages/core/src/__tests__/property/engine_agreement.test.ts:~501-512` uses a fixed
    20 s timeout. Find all similar cases (grep `}, [0-9_]+)` in `__tests__/property`).

## Report
Follow 00_common "Report". For each acceptance item, give the evidence (command + output summary).
