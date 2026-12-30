/** Where the site is: the address the errors and the packages link to, unless the deployment says another. */
const siteUrl = (): string => {
    const said = process.env.VERCEL_PROD_URL
    if (said) return said.includes('://') ? said : `https://${said}`
    return process.env.NODE_ENV === 'development'
        ? 'http://localhost:3000'
        : 'https://ani.freestylejs.dev'
}

export const CONFIG = {
    libName: 'Ani',
    siteName: 'Ani - Powerful Declarative Animation Library.',
    authorName: 'freestylejs',
    repoUrl: 'https://github.com/freestylejs/ani',
    siteUrl: siteUrl(),
    mainBannerUrl: '/ani-banner.png',
    supportedLang: [
        'en',
        // 'ko'
    ],
    majorLang: 'en',
} as const
