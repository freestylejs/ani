import { transformAsync } from '@babel/core'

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
        plugins: [['@solidjs/babel-plugin', options]],
    })
    return { code: result!.code!, map: result!.map }
}

/** For Vite: the `.tsx` files of `packages/solid`. */
export const solidJsx = () => ({
    name: 'ani:solid-jsx',
    enforce: 'pre' as const,
    async transform(code: string, id: string) {
        const [file] = id.split('?')
        if (!/\/packages\/solid\/.*\.tsx$/.test(file!)) return null
        return compileSolid(code, file!, {
            generate: file!.endsWith('.ssr.test.tsx') ? 'ssr' : 'dom',
            hydratable: file!.endsWith('.ssr.test.tsx'),
        })
    },
})
