import subprocess, hashlib, sys, json
P='packages/layout/src/scope.ts'
LOG='/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade/p3f_terminal_mutants.log'
orig=open(P).read(); sha=hashlib.sha1(orig.encode()).hexdigest()
REL='''    function releaseScratch(): void {
        scratchHoldsDeparted = false
'''
DIS='''        dispose() {
            if (disposed) return
'''
G='(globalThis as unknown as Record<string, unknown[]>)'
M={
 'MT-HEAP-EMPTY: the scope keeps about 1 MiB of JS objects each time its last participant leaves': (REL, REL.replace('scratchHoldsDeparted = false\n', f"scratchHoldsDeparted = false\n        ;({G}.__aniLeak ??= []).push(Array.from({{ length: 1 << 15 }}, (_, i) => ({{ i, s: `leak-${{i}}` }})))\n")),
 'MT-HEAP-DISPOSE: dispose() keeps about 1 MiB of JS objects': (DIS, DIS+f"            ;({G}.__aniLeak ??= []).push(Array.from({{ length: 1 << 15 }}, (_, i) => ({{ i, s: `leak-${{i}}` }})))\n"),
 'MT-NODE-DISPOSE: dispose() keeps a detached element': (DIS, DIS+f"            ;({G}.__aniLeak ??= []).push(document.createElement('div'))\n"),
 'MT-LISTENER-DISPOSE: dispose() leaves a document listener': (DIS, DIS+"            document.addEventListener('scroll', () => undefined)\n"),
 'MT-NODE-EMPTY: the scope keeps a detached element each time its last participant leaves': (REL, REL.replace('scratchHoldsDeparted = false\n', f"scratchHoldsDeparted = false\n        ;({G}.__aniLeak ??= []).push(document.createElement('div'))\n")),
 'MT-LISTENER-EMPTY: the scope adds a document listener each time its last participant leaves': (REL, REL.replace('scratchHoldsDeparted = false\n', "scratchHoldsDeparted = false\n        document.addEventListener('scroll', () => undefined)\n")),
}
out=open(LOG,'w')
out.write(f"# CP3-J-004 terminal-baseline mutants: tests/browser/cases/layout_soak.ts (Chromium), scope.ts sha1 {sha}\n")
def run():
    r=subprocess.run(['node','tests/browser/run.ts','--browser','chromium','--case','layout_soak:*'],capture_output=True,text=True)
    lines=[l[:400] for l in (r.stdout+r.stderr).splitlines() if l.startswith(('PASS','FAIL')) or 'expected' in l or 'over the' in l or 'passed,' in l]
    return r.returncode, lines
code, lines = run()
out.write(f"\n## control (unmutated): exit {code}\n"+'\n'.join(lines)+'\n')
for name,(a,b) in M.items():
    assert orig.count(a)==1, name
    open(P,'w').write(orig.replace(a,b))
    try:
        code, lines = run()
    finally:
        open(P,'w').write(orig)
    ok = hashlib.sha1(open(P).read().encode()).hexdigest()==sha
    out.write(f"\n## mutant {name}: exit {code} ({'KILLED' if code!=0 else 'SURVIVED'}); restored sha1 {'identical' if ok else 'DIFFERS'}\n"+'\n'.join(lines)+'\n')
    out.flush()
code, lines = run()
out.write(f"\n## control after restore: exit {code}\n"+'\n'.join(lines)+'\n')
out.close()
print(open(LOG).read())
