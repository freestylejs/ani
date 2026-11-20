// @vitest-environment jsdom

// The development-warning catalogue of ani-gesture (G-8.1): the six
// `ANI_DEV_GESTURE_*` codes, triggered through the real recognizers and the
// package's own print site, with the registry's message text, subject, core's
// docs URL and the once-per-key rule.
import { afterEach, beforeEach, describe } from 'vitest'
import { defineCatalogue } from '../../../core/src/__tests__/dev_catalogue_kit'
import { Diagnostics } from '../diagnostics'
import { capture, gestureRecipes } from './dev_recipes'
import { stubPointerCapture } from './pointer'

stubPointerCapture({
    throwOnSet: () => (capture.refuse ? 'InvalidStateError' : false),
})

beforeEach(() => Diagnostics.defaultRoute(true))
afterEach(() => {
    Diagnostics.defaultRoute(false)
    document.body.innerHTML = ''
})

describe('development warning catalogue: ani-gesture', () => {
    defineCatalogue('gesture', gestureRecipes)
})
