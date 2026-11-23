// Pure reduced-motion and velocity-scaling policy shared by RAF engines; depends only on core policy types.
import type { ReducedMotionPolicy } from '~/ani/core'

export function shouldJump(
    policy: ReducedMotionPolicy,
    reduced: boolean
): boolean {
    return reduced && policy === 'jump'
}

export function motionSpeed(
    policy: ReducedMotionPolicy,
    reduced: boolean,
    duration: number
): number {
    const maxDuration =
        reduced && typeof policy === 'object' ? policy.maxDuration : Infinity
    return Number.isFinite(duration) && duration > maxDuration
        ? duration / maxDuration
        : 1
}

export function scaleVelocitySeed(
    seed: number[],
    speed: number,
    copy: boolean
): number[] {
    if (copy) return seed.map((value) => value / speed)
    for (let i = 0; i < seed.length; i++) seed[i] = seed[i]! / speed
    return seed
}
