---
"@freestylejs/ani-core": minor
---

Add `physics.springConstants(spring | { duration, bounce? }, mass = 1)`, which returns the `{ m, k, c }` (`m = mass`, `k = m·ω₀²`, `c = 2·m·ζ·ω₀`) that `follow({ spring })` takes, from the same `omega` and `zeta` as `physics.spring`. It is the single conversion between the perceptual `{ duration, bounce }` vocabulary and the mass-spring-damper one. New type `SpringConstants`.
