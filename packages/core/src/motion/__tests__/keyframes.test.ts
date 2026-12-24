import { describe, it } from 'vitest'
import { ani } from '..'
import { code, is, line, near } from './kit'

describe('ani.keyframes', () => {
    it('frames to play yourself, for a pseudo element', () => {
        const k = ani.keyframes(
            ani.sequence([
                ani.set({ opacity: 0 }),
                ani.to({ opacity: 1 }, line(0.5)),
                { opacity: 0 },
            ])
        )
        is(k.keyframes[0], { opacity: 0 })
        near((k.keyframes[60] as any).opacity, 1)
        is(k.keyframes.at(-1), { opacity: 0 })
        code(() => ani.keyframes(ani.to({ opacity: 1 })), 'ANI_INVALID_CONFIG')
    })

    it('a color', () => {
        const k = ani.keyframes(
            ani.sequence([
                ani.set({ backgroundColor: '#ffffff', width: '0%' }),
                ani.to({ backgroundColor: '#000000', width: '50%' }, line(0.1)),
            ])
        )
        is(k.keyframes.at(-1)!.width, '50%')
        if (typeof k.keyframes[0]!.backgroundColor !== 'string')
            throw Error('no color')
    })
})
