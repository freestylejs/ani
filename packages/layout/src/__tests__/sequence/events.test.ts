import { describe, expect, it } from 'vitest'
import { EventLedger } from './events'

const diag = (code: string, subject: string) => ({ code, subject })

describe('I7 event ledger (CP2-J-002)', () => {
    it('a predicted event passes once and the ledger is empty after the drain', () => {
        const ledger = new EventLedger()
        ledger.diagnostic('runtime-disabled', 'a')
        expect(ledger.settle([], [diag('runtime-disabled', 'a')])).toEqual([])
        // nothing stays allowed once its op drained
        expect(ledger.settle([], [diag('runtime-disabled', 'a')])).toHaveLength(
            1
        )
    })

    it('a missing definite event fails', () => {
        const ledger = new EventLedger()
        ledger.diagnostic('unsupported-geometry', 'a')
        expect(ledger.settle([], [])).toEqual([
            {
                subject: 'a',
                detail: 'diagnostic unsupported-geometry ×0, the model predicts 1',
            },
        ])
    })

    it('a duplicate fails, also for a possible event', () => {
        const ledger = new EventLedger()
        ledger.maybeDiagnostic('runtime-disabled', 'b')
        const failures = ledger.settle(
            [],
            [diag('runtime-disabled', 'b'), diag('runtime-disabled', 'b')]
        )
        expect(failures.map((f) => f.detail)).toEqual([
            'diagnostic runtime-disabled ×2, the model predicts 0–1',
        ])
    })

    it('a predicted code on another subject fails', () => {
        const ledger = new EventLedger()
        ledger.diagnostic('unsupported-geometry', 'a')
        const failures = ledger.settle([], [diag('unsupported-geometry', 'c')])
        expect(failures.map((f) => f.subject).sort()).toEqual(['a', 'c'])
    })

    it('two predictions in one drain need two events', () => {
        const ledger = new EventLedger()
        ledger.diagnostic('runtime-disabled', 'a')
        ledger.diagnostic('runtime-disabled', 'a')
        expect(ledger.settle([], [diag('runtime-disabled', 'a')])).toHaveLength(
            1
        )
    })

    it('warnings are counted per code within the predicted range', () => {
        const ledger = new EventLedger()
        ledger.warning('ANI_DEV_LAYOUT_UNSUPPORTED', 1, 2)
        const w =
            '[ANI_DEV_LAYOUT_UNSUPPORTED] a participant cannot be animated <url>'
        expect(ledger.settle([w], [])).toEqual([])
        ledger.warning('ANI_DEV_LAYOUT_UNSUPPORTED', 1, 2)
        expect(ledger.settle([w, w, w], [])).toHaveLength(1)
        ledger.warning('ANI_DEV_LAYOUT_UNSUPPORTED', 1)
        expect(ledger.settle([], [])).toHaveLength(1)
        // an unpredicted warning code fails
        expect(ledger.settle(['[ANI_DEV_LAYOUT_STALE] x'], [])).toHaveLength(1)
    })
})
