"""3.C mutants: each removes one development-text guard of the dev/production
export pair, rebuilds, and must fail the production sentinel
(tests/release/dev_sentinel.test.ts). Restored and checked by shasum.
Run from anywhere:  python3 p3c_mutants.py <worktree> <log>"""
import hashlib, json, re, subprocess, sys

WT = sys.argv[1]
LOG = sys.argv[2]

def sha(path):
    return hashlib.sha1(open(path, 'rb').read()).hexdigest()

def sh(cmd, cwd=WT):
    return subprocess.run(cmd, shell=True, cwd=cwd, capture_output=True, text=True)

def unguard(prefix):
    return r"DEV\s*\?\s*((['`])" + prefix + r".*?\2)\s*:\s*''"

MUTANTS = [
    ('M1 scope.ts: STALE message unguarded (DEV ? text : \'\' removed)', 'packages/layout/src/scope.ts',
     unguard('no valid measurement of what was presented'), r'\1', 'layout'),
    ('M2 scope.ts: FOCUS_IN_FOLLOWER message unguarded', 'packages/layout/src/scope.ts',
     unguard('focus is inside the departing element'), r'\1', 'layout'),
    ('M3 view_transition.ts: SLOW_UPDATE message unguarded', 'packages/layout/src/view_transition.ts',
     unguard('viewTransition: update took more than 100ms'), r'\1', 'layout'),
    ('M3b layout_group.tsx: NESTED_GROUP_OPTION message unguarded', 'packages/react/src/layout/layout_group.tsx',
     unguard('A nested LayoutGroup joins'), r'\1', 'react'),
    ('M4 layout env.ts: DEV never folds (constant true)', 'packages/layout/src/env.ts',
     r"typeof __ANI_DEV__ === 'undefined' \? true : __ANI_DEV__", 'true', 'layout'),
    ('M5 layout tsup: no tree-shaking (dev checks module survives)', 'packages/layout/tsup.config.ts',
     r"\n\s*treeshake: true,", '', 'layout'),
    ('M6 core tsup: no minifySyntax (dead if (false) text survives)', 'packages/core/tsup.config.ts',
     r"\n\s*minifySyntax: true,", '', 'core'),
    ('M7 react tsup: production build defines __ANI_DEV__ true', 'packages/react/tsup.config.ts',
     r"\{ outDir: 'dist', dev: 'false', types: true \}", "{ outDir: 'dist', dev: 'true', types: true }", 'react'),
]

def build(pkg):
    r = sh(f'rm -rf dist && ../../node_modules/.bin/tsup', cwd=f'{WT}/packages/{pkg}')
    if r.returncode != 0:
        raise SystemExit(f'build {pkg} failed:\n{r.stdout[-800:]}{r.stderr[-800:]}')

def sentinel():
    r = sh('node --test tests/release/dev_sentinel.test.ts')
    fails = [l for l in r.stdout.splitlines() if l.startswith('✖') and 'failing tests' not in l]
    detail = [l.strip() for l in r.stdout.splitlines() if 'dist' in l and ': "' in l or ': ANI_' in l][:3]
    return r.returncode, fails, detail

out = open(LOG, 'w')
for name, path, pattern, repl, pkg in MUTANTS:
    full = f'{WT}/{path}'
    before = sha(full)
    text = open(full).read()
    new, n = re.subn(pattern, repl, text, count=1)
    assert n == 1, f'{name}: pattern not found'
    open(full, 'w').write(new)
    try:
        build(pkg)
        code, fails, detail = sentinel()
    finally:
        open(full, 'w').write(text)
    assert sha(full) == before, f'{name}: not restored'
    build(pkg)
    rc, _, _ = sentinel()
    out.write(json.dumps({'mutant': name, 'file': path, 'sentinel_exit': code, 'killed': code != 0,
                          'failing_tests': fails, 'detail': detail, 'restored': True, 'clean_after_restore': rc == 0}) + '\n')
    out.flush()
    print(name, 'KILLED' if code != 0 else 'SURVIVED', 'restored-clean' if rc == 0 else 'RESTORE-DIRTY')
