export type Prettify<T> = { [K in keyof T]: T[K] } & {}

export type UnionToIntersection<Union> = (
    Union extends any
        ? (k: Union) => void
        : never
) extends (k: infer I) => void
    ? I
    : never

export type WithLiteral<Literal extends string> = Literal | (string & {})

export type WithLiteralRecord<Literal extends string, Value> = {
    [key: string]: Value
} & {
    [Key in Literal]?: Value
}
