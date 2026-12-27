import { TimingFunction } from './function'

export class LinearTimingFunction extends TimingFunction {
    public ease(progress: number): number {
        return progress
    }
}
