#!/usr/bin/env python3
"""CP2-J-002 negative controls: engine mutants that each emit a wrong event
multiset, run through the sequence tier (PR budget, jsdom). Each must fail
I7. scope.ts is restored and verified by shasum after every mutant.

usage: python3 cp2_fix_J002_mutants.py <worktree> <log>
"""
import hashlib
import json
import subprocess
import sys

WT = sys.argv[1]
LOG = sys.argv[2]
SCOPE = f"{WT}/packages/layout/src/scope.ts"

FLUSH_GEOMETRY = """            diagnose('unsupported-geometry', 'snap', {
                element,
                reason,
            })
        }
        if (capped && result.status === 'capped') {"""

TAKE_SNAP = """        if (layoutRuntime.mode === 'snap') {
            diagnose('runtime-disabled', 'snap', {
                element,
                reason: 'disabled',
            })
            return terminalHandle()
        }"""

SETMODE_MOVER = """                diagnose('runtime-disabled', 'snap', {
                    element: mover.participant.element,
                    reason: 'disabled',
                })"""

MUTANTS = {
    # one unsupported snap reported twice
    "M-J2-DUP": (FLUSH_GEOMETRY, FLUSH_GEOMETRY.replace(
        "            })\n        }\n        if (capped",
        "            })\n            diagnose('unsupported-geometry', 'snap', { element, reason })\n        }\n        if (capped",
    )),
    # a take under the kill switch reports nothing
    "M-J2-MISS": (TAKE_SNAP, TAKE_SNAP.replace(
        "            diagnose('runtime-disabled', 'snap', {\n                element,\n                reason: 'disabled',\n            })\n", "")),
    # after the scale is undone, a flush still reports its first participant
    "M-J2-SPURIOUS": (FLUSH_GEOMETRY, FLUSH_GEOMETRY.replace(
        "        if (capped && result.status === 'capped') {",
        "        if (snapped.length === 0 && list.length > 0 && list[0]!.element.isConnected && (globalThis as { __seqScaledOnce?: boolean }).__seqScaledOnce)\n"
        "            diagnose('unsupported-geometry', 'snap', { element: list[0]!.element, reason: 'unsupported' })\n"
        "        if (snapped.some((s) => s.reason === 'unsupported')) (globalThis as { __seqScaledOnce?: boolean }).__seqScaledOnce = true\n"
        "        if (capped && result.status === 'capped') {",
    )),
    # the kill switch reports every mover under the first mover's element (a
    # permutation of the subjects would keep the multiset: an equivalent mutant)
    "M-J2-SUBJECT": (SETMODE_MOVER, SETMODE_MOVER.replace(
        "element: mover.participant.element,",
        "element: movers[0]!.participant.element,",
    )),
}


def sha(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def main() -> None:
    original = open(SCOPE).read()
    clean = sha(SCOPE)
    records = []
    for name, (anchor, mutated) in MUTANTS.items():
        assert original.count(anchor) == 1, f"{name}: anchor not unique"
        open(SCOPE, "w").write(original.replace(anchor, mutated))
        try:
            run = subprocess.run(
                ["npx", "vitest", "run", "packages/layout/src/__tests__/sequence"],
                cwd=WT, capture_output=True, text=True, timeout=900,
            )
        finally:
            open(SCOPE, "w").write(original)
        out = run.stdout + run.stderr
        i7 = [l.strip() for l in out.splitlines() if " I7 " in l and "the model predicts" in l][:3]
        records.append({
            "mutant": name,
            "exit": run.returncode,
            "killed": run.returncode != 0 and len(i7) > 0,
            "evidence": i7,
            "restored": sha(SCOPE) == clean,
        })
    with open(LOG, "w") as f:
        f.write(f"CP2-J-002 engine mutants on {WT} (scope.ts sha256 {clean})\n")
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    for r in records:
        print(r["mutant"], "KILLED" if r["killed"] else "SURVIVED", "restored" if r["restored"] else "NOT RESTORED")


if __name__ == "__main__":
    main()
