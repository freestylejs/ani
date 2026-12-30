import { createI18nMiddleware } from 'fumadocs-core/i18n/middleware'
import { i18n } from '@/lib/i18n/i18n'

export const config = {
    // Everything but what has no language: `api`, `_next`, `ios`, the blog, the
    // share images, and files (a last segment with a dot outside `/en`)
    matcher: [
        '/((?!api/|_next/|ios(?:/|$)|ios-assets/|blog(?:/|$)|og/|[^/]+\\.[^/]+$).*)',
    ],
}

export const proxy = createI18nMiddleware(i18n)
