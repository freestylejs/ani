rm -f packages/layout/src/__tests__/sequence/zz_audit.test.ts
pnpm check 2>&1 | tail -80
echo "AUDIT check done"
pnpm exec biome check --write --diagnostic-level=error >/dev/null 2>&1; echo "=====PATCH"; git diff --no-color -- packages tests; echo "=====END"
pnpm ts:typecheck 2>&1 | grep -E "error|FAIL|Tasks|failed" | head -60
