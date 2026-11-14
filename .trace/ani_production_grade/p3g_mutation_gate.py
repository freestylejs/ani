"""3.G (F-03, F-04) mutation gate: each seeded mutant of scope.ts must fail its row in time_origin.test.ts.
Run from the p3g worktree root. scope.ts is restored and its sha1 checked after every mutant."""
import hashlib, json, re, subprocess, sys

SCOPE = 'packages/layout/src/scope.ts'
TEST = 'packages/layout/src/__tests__/time_origin.test.ts'

MUTANTS = [
    ('M-G1', 'lead fade drops its pair origin (null: advances by the full dt)',
     "                              elapsed: -action.track.delay,\n                              origin,\n",
     "                              elapsed: -action.track.delay,\n                              origin: null,\n"),
    ('M-G2', 'follower fade drops the lead origin (null)',
     "                        elapsed: -(track?.delay ?? 0),\n                        origin,\n",
     "                        elapsed: -(track?.delay ?? 0),\n                        origin: null,\n"),
    ('M-G3', "held size at take starts at the take instant, not its track's origin",
     "origin: p.drive ? p.drive.origin : clock.now(),",
     "origin: clock.now(),"),
    ('M-G4', "release size continuation starts at the release instant, not the release origin",
     "hold.size.continueAlong(sizeTrack, origin, target.w, target.h)",
     "hold.size.continueAlong(sizeTrack, clock.now(), target.w, target.h)"),
    ('M-G5', 'release origin path starts at the release instant',
     "        hold.releaseTrack = track\n        hold.releaseElapsed = 0\n        hold.releaseOrigin = origin\n",
     "        hold.releaseTrack = track\n        hold.releaseElapsed = 0\n        hold.releaseOrigin = clock.now()\n"),
    ('M-G6', 'a changed reduced-motion mode does not re-plan a running track',
     "p.changed || (moving && d!.mode !== reduced)",
     "p.changed"),
    ('M-G7', 'a reduced-motion re-plan drops the velocity',
     "                    ? (velocity.get(p) ?? null)\n                    : null\n                node.moving = moving\n",
     "                    ? (moving && d!.mode !== reduced ? null : (velocity.get(p) ?? null))\n                    : null\n                node.moving = moving\n"),
    ('M-G8', 'a reduced-motion re-plan restarts its time at the flush',
     "const origin: TimeOrigin = action.track.moving\n",
     "const origin: TimeOrigin = action.track.moving && d?.mode === reduced\n"),
]

def sha(path):
    return hashlib.sha1(open(path, 'rb').read()).hexdigest()

def run():
    r = subprocess.run(['npx', 'vitest', 'run', TEST, '--reporter=json'], capture_output=True, text=True, timeout=300)
    out = r.stdout
    start = out.find('{')
    data = json.loads(out[start:])
    failed = []
    for f in data['testResults']:
        for a in f['assertionResults']:
            if a['status'] != 'passed':
                failed.append(a['title'])
    return failed

original = open(SCOPE).read()
base = sha(SCOPE)
print(f'scope.ts sha1 {base}')
assert run() == [], 'baseline must pass'
print('baseline: 10/10 pass')
ok = True
for mid, what, old, new in MUTANTS:
    n = original.count(old)
    if n != 1:
        print(f'{mid}: anchor found {n} times; abort'); ok = False; break
    open(SCOPE, 'w').write(original.replace(old, new))
    open(f'/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade/mutants/p3g/{mid}.diff', 'w').write(
        subprocess.run(['git', 'diff', '--', SCOPE], capture_output=True, text=True).stdout)
    try:
        failed = run()
    finally:
        open(SCOPE, 'w').write(original)
    assert sha(SCOPE) == base
    print(f'{mid} ({what}): {"KILLED" if failed else "SURVIVED"} by {failed}')
    ok = ok and bool(failed)
print(f'restored scope.ts sha1 {sha(SCOPE)}')
sys.exit(0 if ok else 1)
