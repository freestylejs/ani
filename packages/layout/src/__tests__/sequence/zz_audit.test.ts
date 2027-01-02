// @vitest-environment jsdom
// temporary: shrinks every failing seed (rehearsal/audit)
import { it, vi } from 'vitest'
import { runSequence } from './exec'
import { seededCase, shrink } from './generate'
import { createJsdomPlatform } from './jsdom'
vi.mock('../../dev', async (original) => (await import('./jsdom')).mockDev(original as any))
const run = async (ctx: any, ops: any, firstOnly = false) => {
    const platform = createJsdomPlatform()
    try { return await runSequence(ctx, ops, platform, { firstOnly }) } finally { platform.dispose() }
}
for (const id of (process.env.SEEDS ?? '').trim().split(' ').filter(Boolean))
    it(id, async () => {
        const [ctx, s] = id.split(':') as [any, string]
        const c = seededCase(ctx, Number(s))
        const r = await run(ctx, c.ops)
        const v = r.violations[0]
        if (!v) return console.log(`AUDIT ${id} passes`)
        const min = v.invariant === 'I9' ? c.ops : await shrink(ctx, c.ops, v, async (ops) => (await run(ctx, ops, true)).violations)
        const again = await run(ctx, min)
        console.log(`AUDIT ${id} ${v.invariant} ${v.subject} ${JSON.stringify(min)} :: ${again.violations.slice(0, 3).map((x) => `${x.invariant} ${x.subject}@${x.at} ${x.detail}`).join(' | ')}`)
    }, 600000)
