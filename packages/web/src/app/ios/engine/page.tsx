import type { Metadata } from 'next'
import { EngineLab } from '../../../components/ios/engine_lab'

export const metadata: Metadata = {
    title: 'Ani — WAAPI engine device lab',
    robots: { index: false, follow: false },
}

/**
 * A top-level page for measuring the native (WAAPI) engine on a real device:
 * refresh rate, idle frame gaps, and the frame gap after a value that the
 * browser draws sets off.
 */
export default function EngineLabPage() {
    return <EngineLab />
}
