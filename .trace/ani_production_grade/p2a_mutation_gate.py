# P2 2.A mutation gate (design note §5, review conditions 1 and R-B).
# For each hand-written semantic mutant in mutants/: shasum the target, apply
# the patch forward (`patch -p1`), run the generated tiers in gate mode (first
# kill, shrunk), revert (`patch -p1 -R`), and require the shasum to match.
# L4/L5/L7 sub-mutants also run the 1.C false-positive corpus in Chromium
# (equivalence: the substitute mutant must reproduce the original defect).
# The unmutated tree is the control: each command must pass there (findings
# F1/F2 are known and filtered by the suite). No git command is used.
import hashlib, json, os, re, subprocess, sys, tempfile, time

WT = sys.argv[1] if len(sys.argv) > 1 else '/Users/june/Documents/project/freestylejs/ani-wt/p2a'
ONLY = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
HERE = os.path.dirname(os.path.abspath(__file__))
MUT = os.path.join(HERE, 'mutants')

VT = 'npx vitest run --testTimeout=900000'
SEQ = 'packages/layout/src/__tests__/sequence'
K = {k: f'{VT} {SEQ}/seq_{k.lower()}.test.ts' for k in ['K1', 'K2', 'K3', 'K4']}
K['K5'] = f'{VT} packages/react/src/layout/__tests__/seq_react.test.tsx'
CORPUS = 'node tests/browser/run.ts --browser chromium --case "fp_corpus:*"'

# mutant -> (target file, tiers to try in order, corpus rows that reproduce the original defect)
ROWS = {
    'L1': ('packages/layout/src/scope.ts', ['K1'], None),
    'L3': ('packages/layout/src/drawn_velocity.ts', ['K3', 'K2', 'K1'], None),
    'L2': ('packages/layout/src/scope.ts', ['K3'], None),
    'L4a': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['L4SsrStyleReserialization']),
    'L5a': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['L5GestureStyleOnHeldElement', 'HeldOnlyBatchThenPaint']),
    'L5b': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['HeldOnlyBatchThenPaint']),
    'L5c': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['L5GestureStyleOnHeldElement', 'HeldOnlyBatchThenPaint']),
    'L7a': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['L7PaintOnlyFrames', 'PresenceFilterOpacity', 'FollowerSiblingWidth']),
    'L7b': ('packages/layout/src/dev/uncaptured.ts', ['K1', 'K2', 'K3', 'K4'], ['L7PaintOnlyFrames', 'PresenceFilterOpacity', 'FollowerSiblingWidth', 'L4SsrStyleReserialization']),
    'L8': ('packages/react/src/layout/flush_schedule.ts', ['K5'], None),
    'L6': ('packages/react/src/layout/presence.tsx', ['K5'], None),
    'MORIGIN': ('packages/layout/src/drawn_velocity.ts', ['K1', 'K2', 'K3', 'K4'], None),
}

def sha(path):
    return hashlib.sha1(open(os.path.join(WT, path), 'rb').read()).hexdigest()

def run(cmd, env=None):
    t = time.time()
    r = subprocess.run(cmd, cwd=WT, shell=True, capture_output=True, text=True, timeout=3600, env={**os.environ, **(env or {})})
    return r.returncode, r.stdout + r.stderr, time.time() - t

def corpus_rows(out):
    rows = {}
    for line in out.splitlines():
        m = re.match(r'\s*(PASS|FAIL)\s+fp_corpus:(\w+)', line)
        if m: rows[m.group(2)] = m.group(1)
    return rows

def patch(name, reverse=False):
    flag = '-R' if reverse else '--forward'
    r = subprocess.run(f'patch -p1 {flag} < {os.path.join(MUT, name + ".patch")}', cwd=WT, shell=True, capture_output=True, text=True)
    if r.returncode != 0: raise SystemExit(f'{name}: patch {flag} failed: {r.stdout}{r.stderr}')

table = []
for name, (target, tiers, corpus) in ROWS.items():
    if ONLY and name not in ONLY: continue
    before = sha(target)
    patch(name)
    kill = None
    tried = []
    corpus_result = None
    try:
        for tier in tiers:
            out_file = tempfile.NamedTemporaryFile(delete=False, suffix='.jsonl').name
            code, out, secs = run(K[tier], {'ANI_SEQUENCE_GATE': '1', 'ANI_SEQUENCE_GATE_OUT': out_file, 'ANI_SEQUENCE_SEEDS': '200'})
            tried.append(f'{tier}:exit {code} {secs:.0f}s')
            lines = [json.loads(l) for l in open(out_file) if l.strip()]
            os.unlink(out_file)
            if lines:
                kill = lines[0]
                kill['tier'] = tier
                break
        if corpus:
            code, out, secs = run(CORPUS)
            rows = corpus_rows(out)
            corpus_result = {row: rows.get(row, 'missing') for row in corpus}
    finally:
        patch(name, reverse=True)
    after = sha(target)
    if after != before: raise SystemExit(f'{name}: {target} not restored ({before} -> {after})')
    table.append({'mutant': name, 'killed': kill is not None, 'kill': kill, 'tried': tried, 'corpus': corpus_result, 'sha': before})
    print(json.dumps(table[-1]), flush=True)

out = os.path.join(HERE, 'p2a_mutation_gate.json')
old = {r['mutant']: r for r in json.load(open(out))} if ONLY and os.path.exists(out) else {}
for r in table: old[r['mutant']] = r
json.dump(list(old.values()) if ONLY else table, open(out, 'w'), indent=1)
