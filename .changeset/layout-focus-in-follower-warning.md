---
"@freestylejs/ani-layout": minor
---

New development warning `ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER`: when focus is inside the departing element of a `layoutId` handoff, layout skips the pair's crossfade and the new element appears in place. That degradation used to be silent; the warning names the rule and the remedy (move focus into the new element in the same commit), once per departing element. Behaviour is unchanged and production builds print nothing.
