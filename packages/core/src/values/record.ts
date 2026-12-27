import {
    assertFiniteValues,
    type Codec,
    type CodecValue,
    mismatch,
} from './codec'

declare const __ANI_DEV__: boolean

/**
 * Composes codecs into one codec for an object. Members are laid out in
 * `Object.keys(codecs)` order and `size` is the sum of the member sizes.
 * `encode` ignores extra keys; `decode` splits the vector.
 */
export function record<R extends Record<string, Codec<unknown>>>(
    codecs: R
): Codec<{ [K in keyof R]: CodecValue<R[K]> }> {
    type Value = { [K in keyof R]: CodecValue<R[K]> }
    const members = Object.entries(codecs)
    const size = members.reduce((sum, [, member]) => sum + member.size, 0)

    return {
        size,
        encode(value) {
            const encoded: number[] = []
            for (const [key, member] of members)
                for (const item of member.encode(value[key as keyof R]))
                    encoded.push(item)
            return encoded
        },
        decode(values) {
            if (values.length !== size) {
                throw mismatch(
                    __ANI_DEV__
                        ? `This record decodes ${size} numbers, received ${values.length}.`
                        : ''
                )
            }
            assertFiniteValues(values)
            let offset = 0
            return Object.fromEntries(
                members.map(([key, member]) => [
                    key,
                    member.decode(
                        values.slice(offset, (offset += member.size))
                    ),
                ])
            ) as Value
        },
    }
}
