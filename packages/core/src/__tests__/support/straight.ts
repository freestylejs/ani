import { ani } from '~/index'
import type { AnimationClockInterface } from '~/loop'

/** `x` going straight from 0 to 100 in `seconds`: what a test of a clock reads its time from. */
export function straight(clock: AnimationClockInterface, seconds: number) {
    const value = ani.value({ x: 0 }, { clock })
    const line = value.timeline(
        ani.sequence([
            ani.set({ x: 0 }),
            ani.to(
                { x: 100 },
                ani.curve({ duration: seconds, ease: 'linear' })
            ),
        ])
    )
    return {
        play: () => line.play(),
        get value() {
            return value.value
        },
        get status() {
            return line.status
        },
        dispose: () => value.dispose(),
    }
}
