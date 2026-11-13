# Common brief — every helper and every judge reads this first

## Prerequisites (mandatory, before touching anything)
1. Read `.trace/ani_production_grade/strategy/final.md` completely. It is the director's ruled
   strategy (R1–R8, Phases 0–4). Then read the area proposal(s) your task cites
   (`strategy/{devcycle,api,perf,logic}.md`) and `strategy/findings.md` (finding IDs L*, S*, A*, D*, P*).
2. Read `.trace/ani_production_grade/00_plan.md` (the phase plan; your task ID lives there) and
   `.trace/ani_production_grade/01_decisions.md` (authority decisions that are final).
3. State to yourself, before coding: what the ultimate goal is, which ruling/phase your task serves,
   and where your task's boundary ends. Anything outside the boundary is reported, not done.

## What Ani is (ontology) and what it is for (teleology)
Ani is a core animation + layout-animation library meant for worldwide use: a numbers-only,
pure-description core where time is truth; explicitly chosen RAF or WAAPI engines; a specified,
auditable layout engine (`packages/layout/ARCHITECTURE.md` is the contract: exact read/write counts,
byte-identical restore, truthful degradation, production diagnostics + kill switch); native-grade
physics (velocity-continuous springs, interruptible everything, direct-manipulation hold,
shared-layout handoffs, presence); thin wrapper-free SSR-safe adapters. "Production grade" means
predictable, diagnosable, fast, hard to misuse, honest about limits — proven by tests, not claimed.

## Moat guardrails (violations fail the trial)
- No typed values/colors/units in core; no hybrid or automatic RAF/WAAPI selection; no compat
  aliases, bridges or deprecated paths (hard migration: one final authority, no legacy traces).
- Every behaviour change = spec sentence + oracle/test row + failing-first test + (where the spec has
  one) a mutation that must fail.
- Truthful degradation: snap and report, never guess; no geometry caches; no silent partial animation.
- Deterministic tests block; wall-clock evidence only in bench/proxy tiers and labelled as such.
- jsdom never certifies geometry or CSS.

## Engineering standard
- TypeScript strict, no `any`, no non-null assertions where a type guard is possible.
- OOP + SOLID where it clarifies ownership: one responsibility per class/module, explicit interfaces
  at module boundaries, dependency injection for clocks/DOM/time (manual clock in tests), no hidden
  globals, no god functions added to `scope.ts` — extract cohesive collaborators instead.
- Small, surgical diffs inside your boundary. No drive-by refactors. No commented-out code.
- Public API changes update: types, docs (README/API.md/docs site), errors.mdx (warning codes),
  CHANGELOG/changeset, and every adapter that exposes the API.

## Environment facts (Mac, heavily loaded: load average 60–480)
- pnpm monorepo. Unit tests: `npx vitest run --testTimeout=90000 <paths>` (vitest aliases packages to
  `src`). Browser harness: `node tests/browser/run.ts --browser chromium|webkit --case '<glob>'`
  (bundles `src`; must run OUTSIDE the sandbox: Playwright fails inside it). Typecheck:
  `pnpm ts:typecheck` or per package `npx tsc --noEmit -p packages/<pkg>`. Lint/format:
  `node_modules/.bin/biome check --write <files>` (`npx biome` crashes under load).
- The web dev server (http://localhost:3311) is owned by the director: never start/stop it.
- Only targeted test runs; never the full suites (the director runs them at checkpoints).
- Never `git commit`, `git push`, `git stash`, `git reset`, `git checkout -- <file>` — the director
  owns git. Never edit files another helper owns (your brief lists your files).
- Never read anything under a `ui-kit` directory.
- Never spawn sub-agents, forks or parallel agents of your own (the program's agent budget is fixed by
  the owner: 2 helpers + 2 judges). Do the work yourself, sequentially.

## Report (your final message)
Files changed (with one-line purpose each); what each task acceptance criterion is and the evidence
(command + summary line) that it holds; tests added (failing-first evidence: what failed before);
anything outside your boundary you noticed; open risks. No claims without evidence.
