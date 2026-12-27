import { transformAsync } from '@babel/core'
// @ts-expect-error -- it has no types
import solid from '@solidjs/babel-plugin'

/**
 * Compiles the JSX of Solid 2 as applications do, with Solid's own compiler.
 * The types stay: whoever asks strips them.
 */
export async function compileSolid(
    code: string,
    filename: string,
    options: {
        readonly generate?: 'dom' | 'ssr'
        readonly hydratable?: boolean
        readonly dev?: boolean
    } = {}
): Promise<{ code: string; map: object | null | undefined }> {
    const result = await transformAsync(code, {
        filename,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        parserOpts: { plugins: ['jsx', 'typescript'] },
        plugins: [[solid, options]],
    })
    return { code: result!.code!, map: result!.map }
}

/**
 * For Vite: the `.tsx` files of `packages/solid`. `?ssr` is one as a server
 * renders it, `?hydrate` as the page then takes it over.
 */
export const solidJsx = () => ({
    name: 'ani:solid-jsx',
    enforce: 'pre' as const,
    async transform(code: string, id: string) {
        const [file, query] = id.split('?')
        if (!/\/packages\/solid\/.*\.tsx$/.test(file!)) return null
        const ssr = query === 'ssr'
        return compileSolid(code, file!, {
            generate: ssr ? 'ssr' : 'dom',
            hydratable: ssr || query === 'hydrate',
        })
    },
})
