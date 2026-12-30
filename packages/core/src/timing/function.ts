/** A curve as the layout engine reads it: eased progress for a progress from 0 to 1. */
export abstract class TimingFunction {
    public abstract ease(progress: number): number
}

export interface Coord {
    x: number
    y: number
}
