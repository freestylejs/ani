import type { TimingFunction } from '@freestylejs/ani-core/adapter'
import { supportsLinearEasing } from './feature'

const EASING_SAMPLES = 48

/** Samples a core timing function for both CSS and analytic plan evaluation. */
function easingValues(timingFunction: TimingFunction): number[] {
    const samples: number[] = []
    for (let i = 0; i <= EASING_SAMPLES; i++)
        samples.push(timingFunction.ease(i / EASING_SAMPLES))
    return samples
}

/** Samples a core timing function to a CSS easing string. */
export function cssEasing(timingFunction: TimingFunction): string {
    if (!supportsLinearEasing()) return 'ease-out'
    return `linear(${easingValues(timingFunction).join(',')})`
}
