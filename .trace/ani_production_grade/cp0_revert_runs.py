# Failing-first evidence: revert one fix hunk at a time in the evidence worktree, run its test, restore.
import subprocess, re, os, sys, tempfile
WT = '/Users/june/Documents/project/freestylejs/ani-wt/evidence'
def hunks(commit, path):
    d = subprocess.run(['git', 'show', '--format=', commit, '--', path], cwd=WT, capture_output=True, text=True).stdout
    parts = re.split(r'(?m)^(?=@@ )', d)
    return parts[0], parts[1:]
def run(cmd):
    r = subprocess.run(cmd, cwd=WT, shell=True, capture_output=True, text=True, timeout=1500)
    out = r.stdout + r.stderr
    keep = [l for l in out.splitlines() if re.search(r'(✓|×|PASS |FAIL |Tests |passed,|AssertionError|expected|Error:)', l)]
    return r.returncode, '\n      '.join(k.strip()[:220] for k in keep[:8])
VT = 'npx vitest run --testTimeout=90000'
BR = 'node tests/browser/run.ts --browser chromium --case "layout_drive:L_DRIVE_GESTURE"'
cases = [
  ('L1 held move+resize', '92eb0a4', 'packages/layout/src/scope.ts', 0, BR),
  ('L3 rider velocity under hold', '92eb0a4', 'packages/layout/src/scope.ts', 1, BR),
  ('L2 release x handoff', '92eb0a4', 'packages/layout/src/scope.ts', 2, BR),
  ('focus-in-follower warning', '24d5e30', 'packages/layout/src/scope.ts', 0, f'{VT} packages/layout/src/__tests__/accessibility.test.ts -t "skips the pair"'),
  ('L7 paint-only frames', 'df53338', 'packages/react/src/layout/context.ts', 0, f'{VT} packages/react/src/layout/__tests__/layout.test.tsx -t "paint-only"'),
  ('L4 SSR re-serialization', 'df53338', 'packages/react/src/layout/context.ts', 'canonical', f'{VT} packages/react/src/layout/__tests__/layout.test.tsx -t "re-serializes a server-rendered"'),
  ('L5 held gesture style', 'df53338', 'packages/react/src/layout/context.ts', 'holds', f'{VT} packages/react/src/layout/__tests__/layout.test.tsx -t "taken into the hold"'),
  ('L8 capture before first flush', '8d28303', 'packages/react/src/layout/context.ts', 'all', f'{VT} packages/react/src/layout/__tests__/layout.test.tsx -t "not capture-less"'),
  ('L6 presence initial resolver', '98ba56d', 'packages/react/src/layout/presence.tsx', 'all', f'{VT} packages/react/src/layout/__tests__/presence.test.tsx -t "routes motion.initial"'),
]
for name, commit, path, sel, cmd in cases:
    head, hs = hunks(commit, path)
    if sel == 'all': chosen = hs
    elif sel == 'canonical': chosen = [h for h in hs if 'canonicalStyle' in h]
    elif sel == 'holds': chosen = [h for h in hs if 'heldTarget' in h or 'holds.set' in h or 'holds.size' in h or 'const holds' in h]
    else: chosen = [hs[sel]]
    p = tempfile.NamedTemporaryFile('w', delete=False, suffix='.patch'); p.write(head + ''.join(chosen)); p.close()
    rev = subprocess.run(['git', 'apply', '-R', '--recount', p.name], cwd=WT, capture_output=True, text=True)
    if rev.returncode != 0:
        print(f'## {name}: could not revert ({rev.stderr.strip()[:200]})'); continue
    code_rev, out_rev = run(cmd)
    subprocess.run(['git', 'checkout', '--', path], cwd=WT)
    code_fix, out_fix = run(cmd)
    print(f'## {name} [{commit} {path} hunks={len(chosen)}]\n  reverted: exit {code_rev}\n      {out_rev}\n  with fix: exit {code_fix}\n      {out_fix}', flush=True)
    os.unlink(p.name)
