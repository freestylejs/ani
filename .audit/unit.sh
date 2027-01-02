git log -1 --format=%h
for i in 1 2; do pnpm exec vitest run packages/core/src/motion/__tests__/drawing.test.ts 2>&1 | tail -25 | cut -c1-200; done
git apply .audit/fix2.diff && echo applied
pnpm exec vitest run packages/binding packages/react packages/solid packages/vue 2>&1 | grep -aE "FAIL|Tests |Test Files|Error:" | cut -c1-260 | sort | uniq | head -60
pnpm check 2>&1 | tail -30 | cut -c1-200
exit 0
