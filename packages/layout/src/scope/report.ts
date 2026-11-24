import type { LayoutStatus } from '../plan'
import type { LayoutReport } from '../types'

export function resolved(
    status: LayoutStatus,
    snapped: LayoutReport['snapped'] = []
): Promise<LayoutReport> {
    return Promise.resolve({ status, snapped })
}
