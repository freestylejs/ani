// Shared disposed-use warning helper for RAF timeline/group; depends only on the dev warning API.
import { devKey, devWarn } from '~/dev'

type DisposedKind = 'Timeline' | 'Group'

export function warnDisposed(
    owner: object,
    kind: DisposedKind,
    method: string
): void {
    const tail =
        kind === 'Timeline'
            ? 'on a disposed timeline is a no-op.'
            : 'on a disposed group is a no-op.'
    devWarn(
        'ANI_DEV_DISPOSED_USE',
        `[${kind}] \`${method}()\` ${tail}`,
        devKey(owner, method)
    )
}
