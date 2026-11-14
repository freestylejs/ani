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
