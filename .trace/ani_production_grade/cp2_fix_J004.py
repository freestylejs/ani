"""CP2-J-004: the L1, L2 and L3 semantic mutants through the generated browser
tier, `node tests/browser/run.ts --browser chromium|webkit --case 'layout_seq:*'`
(approved design p2a_design.md:134; tribunal CP2-J-004).

For each mutant x browser: shasum the target, apply the patch forward, run the
generated tier (mutant run: must exit non-zero), restore by the inverse patch,
require the shasum to match, run the same command on the restored tree (must
exit 0). Per (mutant, browser) one JSON line is written to the log: the first
failing generated property (invariant, subject, step), its identifying
sequence (case id and ops), every failing case, both exits and both shasums.
No git command is used; nothing is weakened: a mutant the tier does not kill is
recorded as SURVIVED with its evidence.

  python3 cp2_fix_J004.py [worktree] [log] [mutants L1,L2,L3] [browsers chromium,webkit]
Worktree default: /Users/june/Documents/project/freestylejs/ani-wt/p3.
L1 uses mutants/p3j004/L1.patch: the original mutants/L1.patch's anchor is gone
from the P3 tree (CP2 fixes), so it is re-anchored with the same semantic edit.
"""
import hashlib, json, os, re, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
WT = sys.argv[1] if len(sys.argv) > 1 else '/Users/june/Documents/project/freestylejs/ani-wt/p3'
LOG = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'cp2_fix_J004.log')
ONLY = sys.argv[3].split(',') if len(sys.argv) > 3 else ['L1', 'L2', 'L3']
BROWSERS = sys.argv[4].split(',') if len(sys.argv) > 4 else ['chromium', 'webkit']
MUT = os.path.join(HERE, 'mutants')

ROWS = {
    'L1': ('packages/layout/src/scope.ts', os.path.join(MUT, 'p3j004', 'L1.patch')),
    'L2': ('packages/layout/src/scope.ts', os.path.join(MUT, 'L2.patch')),
    'L3': ('packages/layout/src/drawn_velocity.ts', os.path.join(MUT, 'L3.patch')),
}

def sha(path):
    return hashlib.sha1(open(os.path.join(WT, path), 'rb').read()).hexdigest()

def run(browser):
    t = time.time()
    r = subprocess.run(
        ['node', 'tests/browser/run.ts', '--browser', browser, '--case', 'layout_seq:*'],
        cwd=WT, capture_output=True, text=True, timeout=3600)
    return r.returncode, r.stdout + r.stderr, time.time() - t

def apply(patch, reverse=False, dry=False):
    flag = ['-R'] if reverse else ['--forward']
    r = subprocess.run(['patch', '-p1', *flag, *(['--dry-run'] if dry else []), '-i', patch],
                       cwd=WT, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f'patch {flag} {patch} failed: {r.stdout}{r.stderr}')

def parse(out):
    """Failing cases of a runner output: case, first violation, ops."""
    fails = []
    lines = out.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r'^FAIL (layout_seq:\w+)', line)
        if not m:
            continue
        body = []
        for nxt in lines[i + 1:]:
            if re.match(r'^(PASS|FAIL|KNOWN|SKIP) ', nxt) or not nxt.startswith(' '):
                break
            body.append(nxt)
        text = '\n'.join(body)
        v = re.search(r'(\S+): (I\d+) (.+?) @(\S+): (.*)', text)
        ops = re.search(r'ops (\[.*\])', text)
        fails.append({
            'case': m.group(1),
            'sequence': v.group(1) if v else None,
            'invariant': v.group(2) if v else None,
            'subject': v.group(3) if v else None,
            'at': v.group(4) if v else None,
            'detail': (v.group(5)[:200] if v else text[:200]),
            'ops': json.loads(ops.group(1)) if ops else None,
        })
    return fails

def summary(out):
    for line in out.splitlines():
        if re.search(r'\d+ passed, \d+ failed', line):
            return line.strip()
    return ''

with open(LOG, 'a') as log:
    for name in ONLY:
        target, patch = ROWS[name]
        for browser in BROWSERS:
            before = sha(target)
            apply(patch, dry=True)
            apply(patch)
            try:
                code, out, secs = run(browser)
            finally:
                apply(patch, reverse=True)
            after = sha(target)
            if after != before:
                raise SystemExit(f'{name}: {target} not restored ({before} -> {after})')
            fails = parse(out)
            rcode, rout, rsecs = run(browser)
            row = {
                'mutant': f'{name} x {browser}',
                'target': target,
                'patch': os.path.relpath(patch, HERE),
                'killed': code != 0,
                'mutant_exit': code,
                'mutant_summary': summary(out),
                'first_failing_property': fails[0] if fails else None,
                'failing_cases': [f['case'] for f in fails],
                'failures': fails[:5],
                'restored_exit': rcode,
                'restored_summary': summary(rout),
                'restored_ok': rcode == 0,
                'sha_before': before,
                'sha_after_restore': after,
                'restored_identical': before == after,
                'seconds': {'mutant': round(secs), 'restored': round(rsecs)},
            }
            log.write(json.dumps(row) + '\n')
            log.flush()
            print(row['mutant'], 'KILLED' if row['killed'] else 'SURVIVED',
                  row['first_failing_property'] and row['first_failing_property']['invariant'],
                  'restored exit', rcode, flush=True)
