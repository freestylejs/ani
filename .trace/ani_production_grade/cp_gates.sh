#!/bin/zsh
# usage: cp_gates.sh <worktree> <base-ref> <label>
# Logic gates of a checkpoint; each result line goes to .trace/ani_production_grade/<label>_gate_*.log
WT=$1
BASE=$2
LABEL=$3
T=/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade
cd $WT || exit 2
run() {
    local name=$1; shift
    local log=$T/${LABEL}_gate_${name}.log
    print "== $name: $*" > $log
    print "== HEAD $(git rev-parse --short HEAD)" >> $log
    eval "$@" >> $log 2>&1
    local ec=$?
    print "== exit=$ec" >> $log
    print "$name exit=$ec"
}
run build 'for p in core layout gesture react vue solid svelte codemod; do [ -d packages/$p ] || continue; (cd packages/$p && npx tsup) || exit 1; done'
run spec 'node scripts/spec_check.ts && node --test scripts/spec_check.test.ts'
# coverage floors are part of the gate (CP3 fold F-COV1: no gate ran them before)
run vitest 'ANI_SEQUENCE_GATE_OUT=$T/${LABEL}_seq_findings.jsonl npx vitest run --coverage'
run react18 'pnpm test:react18'
run property500 'ANI_PROPERTY_RUNS=500 npx vitest run packages/core/src/__tests__/property'
run sequence 'ANI_SEQUENCE_GATE_OUT=$T/${LABEL}_seq_findings.jsonl npx vitest run packages/layout/src/__tests__/sequence packages/react/src/layout/__tests__/seq_react.test.tsx'
run typecheck 'for p in core layout gesture react; do [ -d packages/$p ] || continue; (cd packages/$p && ../../node_modules/.bin/tsc --noEmit -p .) || exit 1; done; ./node_modules/.bin/tsc -p tests/browser/tsconfig.json --noEmit && ./node_modules/.bin/tsc -p bench/layout/tsconfig.json --noEmit'
# the whole tree, not only changed files (scope.ts import order slipped past the changed-file lint)
run biome 'node_modules/.bin/biome check --diagnostic-level=error .'
run node_tests 'node --test tests/release/*.test.ts tests/browser/bundle.test.ts bench/size/size.test.ts'
# FINAL-R2-J-001: every node step of `pnpm test:ci` (the gate list had missed test:source-link)
run ci_node 'pnpm -s test:spec && pnpm -s test:source-link && pnpm -s test:bench-layout && pnpm -s test:browser-harness && pnpm -s test:release && pnpm -s test:size'
run tree 'git status --short | grep -v "^?? node_modules$" | grep -v "^?? .trace/" | grep -v "^ M .trace/" | grep -v "next-env.d.ts"; true'
