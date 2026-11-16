# FINAL r2 fold proof (FINAL-R2-J-001)

This is the proof report for `final_trial_result_r2.md`, written to its "Fix Proof Report Requirements". The
director wrote it, and every claim cites a log under `final_r2_j001/` or a commit. Nothing was pushed or
published (G3).

## 1. Revision and commit
| Commit | Concern | Files |
|---|---|---|
| 72466e9 | FINAL-R2-J-001: `next dev` source-links `@freestylejs/ani-gesture` and `@freestylejs/ani-react/gesture` | `scripts/source_link.mjs` (2 `SOURCE_ENTRIES`, 1 `SOURCE_PACKAGES`, comment), `CONTRIBUTING.md` (development loop: package list; the `'use client'` note covers `/gesture`) |

- **Line:** `feat/ani-pg-p5` @ 72466e9, merged into `feat/ani-production-grade` as **76122e3** (FINAL r3). The tree
  of 76122e3 equals 72466e9 outside `.trace/`.
- **Records:** the `.trace/` records commit on top of 76122e3.

## 2. Root cause
The gesture migration (600a513, 4.A) did two things. It added `@freestylejs/ani-gesture` to the web manifest,
and it made the web app import `@freestylejs/ani-gesture` (7 modules, `interaction_math.ts` among them) and
`@freestylejs/ani-react/gesture` (6 `'use client'` iOS components). It did not extend the 0.C development registry in
`scripts/source_link.mjs`, whose last change is 96ef016.

As a result, `next dev` would have resolved both specifiers to their built `dist` (or failed to resolve them
without one). The two inventory tests of `scripts/source_link.test.mjs` failed, 2 of 5.

The gates missed it because the CP and 5.A gate script (`cp_gates.sh`) ran a hand-picked subset of `test:ci`'s
node steps. That subset did not include `test:source-link`. The fix for this process gap is DV-P5-4, in §7.

## 3. Correction, with development and production kept apart
- `SOURCE_ENTRIES` gets two new entries:
  - `@freestylejs/ani-gesture` → `packages/gesture/src/index.ts`. The gesture `exports` map has only `.`.
  - `@freestylejs/ani-react/gesture` → `packages/react/src/gesture/index.ts`. This mirrors react's
    `./gesture` export.
- `SOURCE_PACKAGES` (`transpilePackages`) gets `@freestylejs/ani-gesture`.
- The existing generator derives both alias maps: Turbopack relative, and webpack exact-match `$`.
- Nothing else changed:
  - No test was narrowed, and the import scan and its equality assertions are the same.
  - The production phase still uses `dist`. Test 3, "next dev links sources; next build keeps dist", loads the
    real Next config in both phases.
  - Published manifests are untouched (test 4).
- `'use client'`: react's tsup banner covers every non-index entry, so `dist/gesture.js` begins with
  `'use client';`. The source does not, which is the same situation as `/layout`. Every web importer of
  `@freestylejs/ani-react/gesture` is a `'use client'` module. `interaction_math.ts` imports only the
  framework-free `@freestylejs/ani-gesture`. CONTRIBUTING now says this for `/gesture` as well.

## 4. Before and after (unchanged five-test suite)
| Run | Result | Log |
|---|---|---|
| Base: `scripts/source_link.mjs` from 5cbd4c8, swapped in and restored by shasum (1527380…) | exit 1: 3 pass, 2 fail. `every workspace specifier the web app imports has a source entry` ("@freestylejs/ani-gesture is imported by packages/web/src but has no source alias") and `every workspace dependency of the web app is source-linked` (expected list includes `@freestylejs/ani-gesture`) | `final_r2_j001/source_link_base.log` |
| Fixed (sha 1527380…) | exit 0: 5/5 | `final_r2_j001/source_link_fix.log` |

**Reconciliation.**
- `packages/web/src` imports seven workspace specifiers, and each has a source entry:
  - `ani-core`, `ani-core/index`;
  - `ani-gesture`, `ani-layout`;
  - `ani-react`, `ani-react/gesture`, `ani-react/layout`.
  - Method: `grep -rhoE "from '@freestylejs/[^']+'" packages/web/src`.
- The web manifest has four workspace dependencies (core, gesture, layout, react), and all four are in
  `SOURCE_PACKAGES`.
- The registry also maps `ani-core/values` and `ani-core/testing`, which the web app does not import today.
  They mirror core's `./*` exports.

## 5. Development-loop verification (`final_r2_j001/devloop.log`, `next_dev.log`)
**Method.**
- Venue: the main tree (`packages/web`). Linked worktrees cannot run Turbopack (5.A run 2 ruling).
- Server: `next dev -p 3420`, started after removing the regenerable `.next/dev` cache.
- Probe: request `/ios`, append a side-effect marker to a gesture source module, request again, then look for
  the marker in the served chunks and in `.next/dev`.
- Clean-up: restore both files and compare their shasums.
- There was no `dist` rebuild and no server restart. No wall-clock judgment is made.

**Results.**
- The main tree has no `packages/gesture/dist` at all, and `/ios` still returned 200. After the request, 6
  dev-output files reference `packages/gesture/src` and `packages/react/src/gesture`, and none references
  `packages/gesture/dist` or `packages/react/dist/gesture`.
- Attempts 1 and 2 edited the `index.ts` barrels. Turbopack resolves barrels to their leaf modules, so no chunk
  contains them, and both attempts found 0 markers. The logs record this; neither attempt is counted as
  evidence.
- Attempt 3 edited the leaf modules the chunks carry:
  - The files were `packages/gesture/src/math.ts` and `packages/react/src/gesture/use_pointer_drag.ts`.
  - `/ios` returned 200, and 1 served page chunk carried the marker.
  - 4 dev-output files carried the gesture marker and 4 the react marker.
  - Both files were restored; their shasums match (`ed97fcd5…`, `1b25a7fa…`).
- The generated `packages/web/next-env.d.ts` was restored afterwards, so the tree is clean.

## 6. Affected validation at 72466e9 (`final_r2_j001/affected.log`, `ci_*.log`)
| Check | Result |
|---|---|
| `biome check --diagnostic-level=error .` | exit 0, 672 files |
| `node scripts/spec_check.ts` | exit 0, 279/279 mapped |
| `pnpm test:spec` | 16/16 |
| `pnpm test:source-link` | 5/5 |
| `pnpm test:bench-layout` | 169/169 (`ci_test:bench-layout.log`) |
| `pnpm test:browser-harness` | 11/11 |
| `pnpm test:size` | 15/15 |
| `pnpm test:release` | 25/25 (incl. `retention_key`) |
| web: `fumadocs-mdx`, `next typegen`, web's own `ts:typecheck` | exit 0 |

**Reused runtime records.**
- 5.A run 4 (`p5a_gate_*.log`, `p5a_r4/`) ran at a91c325.
- `git diff --stat a91c325 72466e9` touches only 4 files (`affected.log`):
  - `CONTRIBUTING.md`;
  - one showcase string;
  - `scripts/source_link.mjs`, which `next.config.mjs` reads only in development;
  - `tests/browser/README.md`.
- None of these files is in any library package, engine, test case or build input of the 8 library dists, so
  run 4's build, vitest, browser, production, typecheck and nightly results carry over unchanged. Biome, spec,
  every `test:ci` node step and the web typecheck were re-run (above).
- Per 01_decisions (5.A run 2), the web app is typechecked, not built, in a linked worktree.

## 7. Authority mapping
| Authority | How it is satisfied |
|---|---|
| 0.C (`p0_plan.md:54–60`): every workspace package the web app imports is source-linked in dev; production keeps `dist` | §3, §4, §5 |
| `CONTRIBUTING.md:102` ("every subpath the app imports") | gesture is listed, and the `'use client'` note covers `/gesture` (72466e9); drift §13 |
| 5.B drift 0 | `p5b_drift_matrix.md` §13 |
| 5.C rubric | `p5c_rubric.md` §6 (FINAL-R2-J-001 row) |
| FINAL gates, "Done means" | `final_judgment.md` re-issued for r3: the gate inventory with its reuse justification (§6), and the FINAL-R2-J-001 fold row |
| Process (DV-P5-4) | `cp_gates.sh` now runs every node step of `test:ci` (`ci_node`: test:spec, source-link, bench-layout, browser-harness, release, size). The rule now in force is that a gate list must cover `test:ci` exactly |

## 8. Residual limitations
- REL-FF keeps Firefox as a waiver, with no Firefox result claimed.
- O8 device qualification remains BLOCK.
- REL-1 versions remain the owner's decision.
- The dev-loop check proves source resolution and edit propagation into the served chunks. It does not
  observe the browser-side hot-reload event; no browser was attached.
