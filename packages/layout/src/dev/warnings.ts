/**
 * The words of every development warning layout prints (ARCHITECTURE §7.5):
 * one entry per code, here and nowhere else. A code without words, or words
 * without a code, does not compile. The words say what was measured and what
 * to do, in the names an application knows (a group, a participant, a jump);
 * the whole explanation is the code's section on the error reference page.
 */
import type { AniDevWarningCode } from '@freestylejs/ani-core'
import { DEV } from '../env'

/** The codes layout prints; a nested group and a presence are the bindings' own. */
type LayoutWarningCode = Exclude<
    Extract<
        AniDevWarningCode,
        `ANI_DEV_${'LAYOUT' | 'DRIVE' | 'VIEW_TRANSITION'}_${string}`
    >,
    'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION'
>

const NARROW = 'Narrow the group (one LayoutGroup per region) or raise'

/** Read behind `DEV` only: a production build has none of it. */
export const WARNINGS = (
    DEV
        ? ({
              ANI_DEV_LAYOUT_UNCAPTURED: (
                  participant: string,
                  [dx, dy, dw, dh]: readonly number[]
              ) =>
                  `A layout participant (${participant}) moved ${dx}, ${dy} px and resized ${dw} × ${dh} px after a DOM change that no capture covered, so it jumped instead of animating. React: call useLayoutTrigger() in the component that owns the state, render a LayoutGroup inside it, or wrap the change in useLayoutGroup().update(fn). Solid: pass what moves the elements to \`on\` of the LayoutGroup. Elsewhere: use group.update(fn), or call group.capture() before the change and group.flush() after it.`,
              ANI_DEV_LAYOUT_OWNED_WRITE: (
                  participant: string,
                  property: string,
                  writer: 'layout' | 'presence'
              ) =>
                  property === 'inert'
                      ? `A crossfade follower layout holds (${participant}) had its \`inert\` attribute changed by code that is not Ani. While the attribute is present, the follower cannot be focused or clicked. Layout restores the authored attribute when it lets the follower go. Leave \`inert\` on that element to layout until then.`
                      : writer === 'presence'
                        ? `A layout participant (${participant}) had its \`opacity\` changed by code that is not Ani while presence animates it. Presence writes that opacity every frame of its enter or exit, so the change is overwritten; animate the opacity of a child, or leave it to presence.`
                        : `A layout participant (${participant}) had its \`${property}\` changed by code that is not Ani at layout's own \`!important\` priority while layout owns it. Layout cannot take that value in as the author's: its next write replaces it, and the end of the motion restores the authored value. Replace a translate, scale or radius with a plain inline write (taken in at the next flush), or animate transform, filter, clip-path or custom properties instead.`,
              ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM: (
                  participant: string,
                  ancestor: string,
                  found: string
              ) =>
                  `A non-participant ancestor (${ancestor}) of a layout participant (${participant}) has more than a translation (${found}), so this participant animates at the wrong scale. Make that ancestor a participant, or remove its transform.`,
              ANI_DEV_LAYOUT_FIXED_DESCENDANT: (
                  participant: string,
                  descendant: string
              ) =>
                  `A layout participant (${participant}) contains a position: fixed descendant (${descendant}). While layout moves the participant, it is what that descendant is fixed to, so it moves and scales with the participant. Render it through a portal outside the participant.`,
              ANI_DEV_LAYOUT_IN_FRAME_CAPTURE: () =>
                  'capture() or update() ran while the clock runs a frame (a requestAnimationFrame callback), so its capture is aged and the change does not animate. Call it from an ordinary task: an event handler, a timer or a promise callback.',
              ANI_DEV_LAYOUT_STALE: () =>
                  'A flush had no valid capture of what was presented, so participants that moved appear at their new layout without motion. In the task that changes the DOM, use update(), or call capture() right before the change.',
              ANI_DEV_LAYOUT_UNSUPPORTED: (why: string | null) =>
                  `A participant cannot be animated exactly (${why ?? 'unsupported'}), so it jumps; inside a parent that changes its size it is stretched with the parent.`,
              ANI_DEV_LAYOUT_SPRING_TIMEOUT: (
                  spring?: Readonly<{ duration: number; bounce: number }>
              ) =>
                  `A spring would take longer than 10 s to settle${spring ? ` (duration ${spring.duration} s, bounce ${spring.bounce})` : ''}, so the element jumps ('unsupported'). Lower the bounce or the duration.`,
              ANI_DEV_LAYOUT_MOVER_CAP: (maxNodes: number) =>
                  `More than ${maxNodes} visible participants moved at once, so the whole change jumps. ${NARROW} maxNodes after measuring on your slowest device.`,
              ANI_DEV_LAYOUT_MOVER_HEADROOM: (
                  movers: number,
                  maxNodes: number
              ) =>
                  `A flush moved ${movers} visible participants, at least 80 % of maxNodes (${maxNodes}). Past ${maxNodes} the whole change jumps instead of animating. ${NARROW} maxNodes after measuring on your slowest device.`,
              ANI_DEV_LAYOUT_PARTICIPANT_CAP: (maxParticipants: number) =>
                  `The group has more than ${maxParticipants} connected participants, so the whole change jumps without a read. ${NARROW} maxParticipants.`,
              ANI_DEV_LAYOUT_DUPLICATE_ID: (layoutId: string) =>
                  `Two live participants share layoutId "${layoutId}": the newest leads and the other animates on its own. Give each its own id, or unmount the old one first.`,
              ANI_DEV_LAYOUT_PRESENCE_OPACITY: () =>
                  'Presence animates opacity on a layoutId participant, so it hands off without a crossfade. Animate the opacity of a child instead.',
              ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER: () =>
                  'Focus is inside the departing element of a layoutId handoff, so the pair does not animate: the new element appears in place. Move focus out of it in the same commit (for example into the new element, from a layout effect).',
              ANI_DEV_LAYOUT_REDUCED_NO_FIT: () =>
                  "No motion fits the maxDuration of reducedMotion, so the element is at its layout at once. Raise maxDuration, or use 'jump'.",
              ANI_DEV_DRIVE_FOLLOWER_TAKE: () =>
                  'take() refused an exiting crossfade follower: it is inert and being removed. Take the new lead of the layoutId instead.',
              ANI_DEV_DRIVE_TERMINAL_MOVE: (state: string) =>
                  `move() on a drive handle that is ${state} does nothing. Check handle.state before you move it.`,
              ANI_DEV_DRIVE_HOLD_UNSUPPORTED: () =>
                  'A held element can no longer be drawn exactly (a transform, a CSS animation or transition of translate or scale, or a new size), so the hold ends and the element jumps to its layout. Remove the cause while the element is held.',
              ANI_DEV_DRIVE_RELEASE_ORDER: () =>
                  'release() or cancel() ran while a capture was open and not flushed, so the landing starts toward the old layout and the flush retargets it. Commit first (group.update(commit), or let the framework flush), then release.',
              ANI_DEV_VIEW_TRANSITION_NAME_LIMIT: (limit: number) =>
                  `viewTransition names at most ${limit} shared elements; the others are part of the page's snapshot. Share fewer elements at once.`,
              ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE: () =>
                  'The update of viewTransition took more than 100 ms, and the page is frozen while it runs. Load data before starting the transition.',
          } satisfies Record<LayoutWarningCode, (...facts: never[]) => string>)
        : null
)!
