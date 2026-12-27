import type { MotionSpec, SubjectSpec, Values } from './spec.ts'

/**
 * One step of a run. Ops are plain data and never consult the RNG when they
 * execute, so a recorded op list replays exactly. Ops that name an object that
 * is gone (a reduced replay) do nothing.
 */
export type Op =
    | { k: 'create'; id: number; watched: boolean; spec: SubjectSpec }
    // `stagger`: a list's items one after another; `at`: one item of a list
    | {
          k: 'to'
          s: number
          motion: MotionSpec
          velocity: Values | null
          stagger: number | null
          at: number | null
          line: number
      }
    | { k: 'set'; s: number; to: Values; at: number | null }
    | { k: 'stop' | 'dispose'; s: number }
    | { k: 'pause' | 'play' | 'finish'; s: number; line: number }
    | { k: 'seek'; s: number; line: number; time: number }
    | { k: 'resize'; s: number; count: number }
    // `many`: a list's `bind` of that many targets from the first
    | {
          k: 'bind'
          s: number
          b: number
          at: number
          many: number | null
      }
    | { k: 'unbind'; s: number; b: number }
    | { k: 'sub'; s: number; l: number; seed: number }
    | { k: 'unsub'; s: number; l: number }
    | { k: 'frame' }
    | { k: 'advance'; ms: number }
    | { k: 'hidden'; on: boolean }
    | { k: 'rm'; on: boolean }

export type OpKind = Op['k']

export const OP_KINDS: readonly OpKind[] = [
    'create',
    'to',
    'set',
    'stop',
    'pause',
    'play',
    'finish',
    'seek',
    'resize',
    'dispose',
    'bind',
    'unbind',
    'sub',
    'unsub',
    'frame',
    'advance',
    'hidden',
    'rm',
]
