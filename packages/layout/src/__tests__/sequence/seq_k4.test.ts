// @vitest-environment jsdom

// Model-based sequence testing, context K4 (ARCHITECTURE §11.3, P2 task 2.A).
import { describe, vi } from 'vitest'
import { sequenceSuite } from './suite'

// the development checks read the rect model through a counting reader (I7b)
vi.mock('../../dev', async (original) =>
    (await import('./jsdom')).mockDev(original)
)

describe('sequence K4', () => sequenceSuite('K4'))
