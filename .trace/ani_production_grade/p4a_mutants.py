#!/usr/bin/env python3
"""4.A negative controls: gesture-package mutants through the unit tier
(vitest packages/gesture packages/react/src/gesture) and the browser tier
(gesture:* in Chromium). Each must fail; the source is restored and verified
by sha256 after every mutant.

usage: python3 p4a_mutants.py <worktree> <log>
"""
import hashlib, json, subprocess, sys

WT, LOG = sys.argv[1], sys.argv[2]
MUTANTS = {
    # the window shrinks from 80 ms to 60 ms
    'M-A1-WINDOW': ('packages/gesture/src/velocity.ts',
                    'export const VELOCITY_WINDOW_MS = 80',
                    'export const VELOCITY_WINDOW_MS = 60'),
    # coalesced samples are ignored
    'M-A2-COALESCED': ('packages/gesture/src/gesture.ts',
                       "            coalesced = event.getCoalescedEvents?.() ?? []",
                       "            coalesced = []"),
    # the release event is not a sample (velocity stops at the last move)
    'M-A3-FINAL-UP': ('packages/gesture/src/gesture.ts',
                      "        if (!this.intent(live, true)) return\n        this.live = null",
                      "        if (!this.intent(live, true)) return\n        live.history.reset()\n        this.live = null"),
    # capture is not released at the end
    'M-A4-CAPTURE': ('packages/gesture/src/gesture.ts',
                     "            if (live.element.hasPointerCapture(live.id))\n                live.element.releasePointerCapture(live.id)",
                     "            void live"),
}

def sha(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()

def run(cmd):
    r = subprocess.run(cmd, cwd=WT, capture_output=True, text=True, timeout=900)
    out = r.stdout + r.stderr
    tail = [l for l in out.splitlines() if ('FAIL' in l or 'failed' in l or 'passed' in l) and 'npm warn' not in l][-4:]
    return r.returncode, tail

records = []
for name, (rel, anchor, mutated) in MUTANTS.items():
    path = f'{WT}/{rel}'
    original = open(path).read()
    clean = sha(path)
    assert original.count(anchor) == 1, f'{name}: anchor not unique'
    open(path, 'w').write(original.replace(anchor, mutated))
    try:
        unit = run(['npx', 'vitest', 'run', 'packages/gesture', 'packages/react/src/gesture'])
        browser = run(['node', 'tests/browser/run.ts', '--case', 'gesture:*'])
    finally:
        open(path, 'w').write(original)
    records.append({
        'mutant': name, 'file': rel,
        'unit_exit': unit[0], 'unit_tail': unit[1],
        'browser_exit': browser[0], 'browser_tail': browser[1],
        'killed_unit': unit[0] != 0, 'killed_browser': browser[0] != 0,
        'restored': sha(path) == clean,
    })
with open(LOG, 'w') as f:
    f.write(f'4.A gesture mutants on {WT}\n')
    for r in records:
        f.write(json.dumps(r, ensure_ascii=False) + '\n')
for r in records:
    print(r['mutant'], 'unit', 'KILLED' if r['killed_unit'] else 'SURVIVED',
          'browser', 'KILLED' if r['killed_browser'] else 'SURVIVED',
          'restored' if r['restored'] else 'NOT RESTORED')
