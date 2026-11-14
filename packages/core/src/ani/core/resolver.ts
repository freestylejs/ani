import type {
    AnimePrimitive,
    Groupable,
    GroupableRecord,
} from '~/ani/core/interface/core_types'

export function resolveGroup(group: Groupable): {
    keyMap: Map<string, number> | null
    values: AnimePrimitive
} {
    if (Array.isArray(group)) {
        return { keyMap: null, values: group }
    }
    const typedGroup = group as GroupableRecord
    const keys = Object.keys(typedGroup)
    const keyMap = new Map(keys.map((key, i) => [key, i]))
    const values = keys.map((key) => typedGroup[key]!)
    return { keyMap, values }
}

export function resolveStateToGroup(
    state: AnimePrimitive,
    keyMap: Map<string, number> | null
): Groupable {
    if (!keyMap) {
        return state
    }
    const group: Record<string, number> = {}
    for (const [key, index] of keyMap.entries()) {
        group[key] = state[index]!
    }
    return group
}
