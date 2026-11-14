# P2 2.A mutation gate: writes one hand-written semantic patch per gate row
# (decision of the 2.A design review, condition 1). Each patch is produced
# from a semantic edit of the CURRENT source of the worktree given as argv[1]
# (the p2a line), never from `git show | git apply -R`. Its first line names
# the original 0.B hunk and where that hunk's semantics live now.
# Re-run against a refactored tree (2.B, 2.D) after updating the anchors.
import difflib, os, sys

WT = sys.argv[1] if len(sys.argv) > 1 else '/Users/june/Documents/project/freestylejs/ani-wt/p2a'
OUT = os.path.dirname(os.path.abspath(__file__))

SCOPE = 'packages/layout/src/scope.ts'
UNC = 'packages/layout/src/dev/uncaptured.ts'
CTX = 'packages/react/src/layout/context.ts'
PRES = 'packages/react/src/layout/presence.tsx'

DV = 'packages/layout/src/drawn_velocity.ts'
SCHED = 'packages/react/src/layout/flush_schedule.ts'

# Anchors for feat/ani-pg-p2a at 2cc1395 (2.D moved L1 into adoptPresented and
# L3 into drawn_velocity.ts; 2.B moved L8 into flush_schedule.ts; CP1-J-001
# added the covered-participant marking to the §7.5 check).
MUTANTS = [
    ('L1', '92eb0a4 scope.ts hunk @@-2346 (held re-layout move takes the presented size into the hold); now scope.ts readHolds re-layout branch, adoptPresented (2.D)',
     SCOPE, [("""                        // size like a resize in place
                        adoptPresented(p, hold, rect, measured)""",
              """                        // size like a resize in place
                        adoptHeldGeometry(p, heldTakeGeometry(p, rect, measured))""")]),
    ('L3', '92eb0a4 scope.ts hunk @@-5916 (a rider under a live hold carries residual + h-dot); now drawn_velocity.ts carriesDrawnVelocity, the rider clause (2.D; = 2.D mutant M-L3)',
     DV, [("""        (state.ownTrack && !state.delayed) || (state.underHold && !state.held)""",
           """        state.ownTrack && !state.delayed""")]),
    ('L2', '92eb0a4 scope.ts hunk @@-7169 (a held/landing node that becomes a crossfade follower leaves its hold); now scope.ts handoff actions',
     SCOPE, [("""            if (!isLiveHold(p.hold)) return
            invalidateHold(p)
            holds.delete(p)""",
              """            if (!isLiveHold(p.hold)) return""")]),
    ('L4a', 'df53338 context.ts canonicalStyle hunks (deleted by 1.C); now dev/uncaptured.ts changedLonghands: compares raw declaration text instead of CSSOM longhands',
     UNC, [("""            const scratch = this.declaration(element)
            scratch.cssText = text ?? ''
            const values = new Map<string, string>()
            for (let i = 0; i < scratch.length; i++) {
                const name = scratch.item(i)
                values.set(
                    name,
                    `${scratch.getPropertyValue(name)}!${scratch.getPropertyPriority(name)}`
                )
            }
            scratch.cssText = ''
            return values""",
              """            void this.declaration(element)
            const values = new Map<string, string>()
            for (const part of (text ?? '').split(';')) {
                const at = part.indexOf(':')
                if (at < 0) continue
                values.set(part.slice(0, at).trim(), part.slice(at + 1).trim())
            }
            return values""")]),
    ('L5a', 'df53338 context.ts holds/heldTarget hunks (deleted by 1.C); now dev/uncaptured.ts evaluate: a participant a hold covers is measured and judged (the covered skip and its wasHeld marking)',
     UNC, [("""        const covered = this.heldParticipants(held)
        for (const element of covered) this.wasHeld.add(element)""",
            """        const covered = new Set<HTMLElement>()"""),
           ("""            if (covered.has(element)) continue
""", "")]),
    ('L5b', 'df53338 context.ts holds/heldTarget hunks (deleted by 1.C); now dev/uncaptured.ts evaluate: the wasHeld re-baseline after a hold',
     UNC, [("""            if (this.wasHeld.has(element)) {
                this.wasHeld.delete(element)
                continue
            }
""", "")]),
    ('L5c', 'df53338 context.ts holds/heldTarget hunks (deleted by 1.C); now dev/uncaptured.ts evaluate: the check does not know the holds (heldElements ignored)',
     UNC, [("""        const held = this.view.heldElements()""",
            """        const held: readonly HTMLElement[] = []""")]),
    ('L7a', 'df53338 context.ts OWNED_STYLE paint entries (deleted by 1.C); now dev/uncaptured.ts ownedLonghands: the Ani write ledger is not subtracted',
     UNC, [("""        const written = ownedWritesOf(element)
        const longhands = new Set<string>()
        if (written === undefined) return longhands""",
              """        const written = ownedWritesOf(element)
        const longhands = new Set<string>()
        if (written === undefined || longhands.size === 0) return longhands""")]),
    ('L7b', 'df53338 context.ts OWNED_STYLE paint entries (deleted by 1.C); now dev/uncaptured.ts evaluate: an authored batch warns without the measured comparison',
     UNC, [("""            if (
                Math.max(
                    Math.abs(dx),
                    Math.abs(dy),
                    Math.abs(dw),
                    Math.abs(dh)
                ) < 1
            )
                continue""", """            void [dx, dy, dw, dh]""")]),
    ('L8', '8d28303 context.ts (the run takes the mount\'s pending capture); now react flush_schedule.ts #run: the owed capture before the first flush (2.B)',
     SCHED, [("""            if (this.#owesCapture) {
                this.#owesCapture = false
                group.capture()
            }
""", "")]),
    ('L6', '98ba56d presence.tsx hunk (the initial style through the presence resolver); now react presence.tsx initialStyle',
     PRES, [("""                      motion.initial as Record<string, number>,
                      resolver
                  ) as CSSProperties)""", """                      motion.initial as Record<string, number>
                  ) as CSSProperties)""")]),
    ('MORIGIN', '2.D mutant M-ORIGIN: drawn_velocity.ts originVelocity without its size term (fx·w, fy·h)',
     DV, [("""    return { x: v.x + fx * v.w, y: v.y + fy * v.h }""",
           """    void [fx, fy]
    return { x: v.x, y: v.y }""")]),
]

for name, header, path, edits in MUTANTS:
    if len(sys.argv) > 2 and name not in sys.argv[2].split(','):
        continue
    src = open(os.path.join(WT, path)).read()
    out = src
    for old, new in edits:
        if out.count(old) != 1:
            sys.exit(f'{name}: anchor not found exactly once in {path}')
        out = out.replace(old, new)
    diff = difflib.unified_diff(src.splitlines(True), out.splitlines(True), f'a/{path}', f'b/{path}')
    with open(os.path.join(OUT, f'{name}.patch'), 'w') as f:
        f.write(f'# {name}: {header}\n')
        f.writelines(diff)
    print(f'{name}.patch')
