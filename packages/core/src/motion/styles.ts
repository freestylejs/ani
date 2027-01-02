/**
 * Which keys of a value are drawn, and as what, told by types: a key that
 * would show nothing does not compile. What a number means is written by
 * `style/keys.ts`; `drawing.test.ts` holds the two against each other.
 */
/** The names of CSS, as `element.style` has them. */
type CssName = Exclude<TextKey<CSSStyleDeclaration> & string, 'cssText'>
type TextKey<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T]
type Prefixed<K> = K extends `webkit${infer Rest}` ? `Webkit${Rest}` : never
export type StyleName = CssName | Prefixed<CssName>
export type CustomName = `--${string}`

type Side = 'Top' | 'Right' | 'Bottom' | 'Left'
type Flow = `${'Block' | 'Inline'}${'' | 'Start' | 'End'}`
type Corner =
    | `${'Top' | 'Bottom'}${'Left' | 'Right'}`
    | `${'Start' | 'End'}${'Start' | 'End'}`
type Extent = 'Width' | 'Height' | 'InlineSize' | 'BlockSize'
/** The names whose number is a length, written in px. */
export type LengthName =
    | Uncapitalize<Extent | Side>
    | `${'min' | 'max'}${Extent}`
    | `${'margin' | 'padding' | 'scrollMargin' | 'scrollPadding'}${'' | Side | Flow}`
    | `inset${'' | Flow}`
    | `border${'' | Side | Flow}Width`
    | `border${'' | Corner}Radius`
    | 'backgroundPositionX'
    | 'backgroundPositionY'
    | 'borderSpacing'
    | 'columnGap'
    | 'columnRuleWidth'
    | 'columnWidth'
    | 'cx'
    | 'cy'
    | 'flexBasis'
    | 'fontSize'
    | 'gap'
    | 'letterSpacing'
    | 'offsetDistance'
    | 'outlineOffset'
    | 'outlineWidth'
    | 'perspective'
    | 'r'
    | 'rowGap'
    | 'rx'
    | 'ry'
    | 'textDecorationThickness'
    | 'textIndent'
    | 'textUnderlineOffset'
    | 'wordSpacing'
/** The names whose number has no unit, as React has them. */
export type PlainName =
    | 'animationIterationCount'
    | 'aspectRatio'
    | 'borderImageOutset'
    | 'borderImageSlice'
    | 'borderImageWidth'
    | 'columnCount'
    | 'columns'
    | 'fillOpacity'
    | 'flex'
    | 'flexGrow'
    | 'flexShrink'
    | 'floodOpacity'
    | 'fontWeight'
    | 'gridArea'
    | 'gridColumn'
    | 'gridColumnEnd'
    | 'gridColumnStart'
    | 'gridRow'
    | 'gridRowEnd'
    | 'gridRowStart'
    | 'lineClamp'
    | 'lineHeight'
    | 'opacity'
    | 'order'
    | 'orphans'
    | 'scale'
    | 'stopOpacity'
    | 'strokeDasharray'
    | 'strokeDashoffset'
    | 'strokeMiterlimit'
    | 'strokeOpacity'
    | 'strokeWidth'
    | 'tabSize'
    | 'WebkitLineClamp'
    | 'widows'
    | 'zIndex'
    | 'zoom'
/** The names a number says something of. */
type NumberName = LengthName | PlainName

type Axis = 'X' | 'Y' | 'Z'
/** Functions of `transform` that no style has the name of. */
type FunctionName =
    | `${'translate' | 'scale' | 'rotate'}${Axis}`
    | `skew${'' | 'X' | 'Y'}`
type TransformName = FunctionName | 'translate' | 'scale' | 'rotate'

/**
 * What a render function returns: CSS by camelCase name, or by custom
 * property. The number of a length is in px, any other has no unit.
 */
export type Style = {
    readonly [K in Exclude<StyleName, NumberName>]?: string | undefined
} & {
    readonly [K in NumberName | CustomName]?: string | number | undefined
} & {
    readonly [K in FunctionName]?: NoStyle | undefined
}
type NoStyle = 'is no style: write it in `transform`'

/** What a render function returned that is no style. Names worked out as it runs are nobody's to tell. */
export type OnlyStyles<S> = string extends keyof S
    ? unknown
    : { readonly [K in Exclude<keyof S, keyof Style>]: 'is no style' }

type IsAny<T> = 0 extends 1 & T ? true : false
/** The keys of a value that are no styles by their own name: only a render function can draw them. */
export type Undrawn<G> =
    IsAny<G> extends true
        ? never
        : string extends keyof G
          ? never
          : {
                [K in keyof G]-?: G[K] extends number
                    ? K extends NumberName | TransformName | CustomName
                        ? never
                        : K
                    : G[K] extends string
                      ? K extends StyleName | CustomName
                          ? never
                          : K
                      : K
            }[keyof G]

/** What stands in place of a value whose keys are no styles, where nobody says how to draw them. */
export interface NeedsRender<K> {
    readonly 'these keys are no styles: say how to draw them with a render function': K
}
/** `T`, unless `G` has keys that only a render function can draw. */
export type Drawable<G, T> = [Undrawn<G>] extends [never]
    ? T
    : NeedsRender<Undrawn<G>>
