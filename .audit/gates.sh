rm -f packages/layout/src/__tests__/sequence/zz_audit.test.ts
pnpm check 2>&1 | tail -60
pnpm exec biome check --write --diagnostic-level=error >/dev/null 2>&1; echo "=====PATCH"; git diff --no-color -- packages tests; echo "=====END"
step(){ echo "== $*"; "$@" > /tmp/s.txt 2>&1; echo "exit $?"; sed 's/\x1b\[[0-9;]*m//g' /tmp/s.txt | grep -av "^ *at " | cut -c1-250 | tail -${T:-25}; }
pnpm ts:typecheck > /tmp/tc.txt 2>&1; echo "typecheck $?"; grep -E "error TS|: error" /tmp/tc.txt | head -40
step pnpm build
T=60 step node scripts/surface.ts
T=20 step pnpm surface:gate
git fetch -q origin feat/ani-auto-engine; export ANI_SIZE_BASE=$(git merge-base HEAD origin/feat/ani-auto-engine || git rev-parse origin/feat/ani-auto-engine); T=90 step node bench/size/check.ts
step pnpm test:artifacts
step pnpm test:release
step pnpm test:react18
step pnpm exec vitest run packages/core/src/__tests__/acceptance packages/solid/src/__tests__/server.test.ts
