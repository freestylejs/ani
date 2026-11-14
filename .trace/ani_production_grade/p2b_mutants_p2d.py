import subprocess, hashlib, json, sys
ROOT='/Users/june/Documents/project/freestylejs/ani-wt/p2d'
L=ROOT+'/packages/react/src/layout/'
FS=L+'flush_schedule.ts'; CX=L+'context.ts'
sha=lambda p: hashlib.sha1(open(p,'rb').read()).hexdigest()
orig={FS:open(FS).read(),CX:open(CX).read()}
base={FS:sha(FS),CX:sha(CX)}
OWED="""            if (this.#owesCapture) {
                this.#owesCapture = false
                group.capture()
            }
"""
RECAP="""        if (this.#recapture) {
            this.#recapture = false
            group.capture()
        }
"""
M=[
 ('S1 run: drop the owed capture', FS, OWED, ""),
 ('S2 run: skip the generation check', FS, "if (at !== this.#generation || this.#phase !== 'flush-queued') return", "if (this.#phase !== 'flush-queued') return"),
 ('S3 run: hand-off capture removed', FS, RECAP, ""),
 ('S4 commit: no one-flush-per-commit guard', FS, "        this.#recapture = false\n        if (this.#phase === 'flush-queued') return\n", "        this.#recapture = false\n"),
 ('S5 recreate: no reset (context)', CX, "            schedule.reset(members.size > 0)\n", ""),
 ('S5b reset: no generation bump', FS, "        this.#generation += 1\n        this.#settle(owesCapture)", "        this.#settle(owesCapture)"),
 ('S6 dispose: no reset (context)', CX, "            schedule.reset(false)\n            group?.dispose()", "            group?.dispose()"),
 ('S7 removal: an emptied scope is not reported', CX, "                    self.remove()\n                    if (members.size === 0) emptied()", "                    self.remove()"),
 ('S8 touch: drop the flush-queued early return', FS, "        if (queued) return\n        this.scope.live().capture()", "        this.scope.live().capture()"),
 ('S9 touch: drop the capturable early return', FS, "        if (!this.scope.capturable) return\n", ""),
 ('S10 owe(): a created group owes nothing', FS, "        this.#owesCapture = true\n        if (this.#phase === 'idle') this.#phase = 'mount-pending'", "        if (this.#phase === 'idle') this.#phase = 'mount-pending'"),
 ('S11 touch: never schedules the hand-off', FS, "        if (queued || this.#phase === 'flushing') this.#recapture = true\n", ""),
 ('S12 commit: keeps the hand-off flag', FS, "    commit(): void {\n        this.#recapture = false\n", "    commit(): void {\n"),
 ('S13 update: no queued run first', FS, "        this.#run(this.#generation)\n        const report", "        const report"),
 ('S14 reset(true) owes nothing (D10)', FS, "        this.#generation += 1\n        this.#settle(owesCapture)", "        this.#generation += 1\n        this.#settle(false)"),
 ('S15 run: phase stays flushing', FS, "            if (this.#phase === 'flushing') this.#phase = 'idle'", "            // stays flushing"),
 ('S17 touch: a render never captures', FS, "        if (queued) return\n        this.scope.live().capture()", "        return"),
 ('S16 add: a leaving member re-registers anew (context)', CX, "            if (member?.leaving) {\n                // re-attached", "            if (member?.leaving && false) {\n                // re-attached"),
]
FILES=['packages/react/src/layout/__tests__/ordering_cases.test.tsx','packages/react/src/layout/__tests__/ordering_phase.test.tsx','packages/react/src/layout/__tests__/flush_schedule.test.ts']+(['packages/react/src/layout/__tests__/ordering_matrix.test.tsx'] if '--matrix' in sys.argv else [])
only=[a for a in sys.argv[1:] if not a.startswith('--')]
for name,f,a,b in M:
    mid=name.split()[0]
    if only and mid not in only: continue
    assert orig[f].count(a)==1,(name,orig[f].count(a))
    open(f,'w').write(orig[f].replace(a,b))
    try:
        r=subprocess.run(['npx','vitest','run','--reporter=json']+FILES,cwd=ROOT,capture_output=True,text=True)
    finally:
        open(f,'w').write(orig[f])
    out=r.stdout
    try:
        d=json.loads(out[out.index('{'):out.rindex('}')+1])
        failed=[t['fullName'] for fr in d['testResults'] for t in fr['assertionResults'] if t['status']=='failed']
        err=[fr['message'][:120] for fr in d['testResults'] if fr['status']=='failed' and not fr['assertionResults']]
    except Exception as e:
        failed=['<parse error>']; err=[]
    print(json.dumps({'mutant':name,'killed_by':failed,'suite_errors':err,'restored':[sha(FS)==base[FS], sha(CX)==base[CX]]}),flush=True)
print('DONE',json.dumps({'fs':base[FS],'cx':base[CX]}),flush=True)
