---
"@freestylejs/ani-core": minor
---

`value.follow()`, `ani.instant` and `settled()` for motions told where to go again and again, such as a pointer or a drag; `ani.css` and `ani.style` to draw a value from text with keys in it, which the auto engine hands to the browser like a key's own style; and `ani.animate(element, goal, how)`, a motion put straight on elements that goes on from where the last one left it. A value also keeps less memory of its own.

size budget: motion follow, ani.css and ani.style, ani.animate and the reads outside the page (get, readInto, layout, a transition's at, velocityAt and endsAt); approved by the maintainer on 2027-01-01.
size budget: motion-browser carries the motion entry's growth.
size budget: motion-react motion-react-all motion-react-layout carry the motion entry's growth.
size budget: motion-vue motion-svelte motion-solid motion-solid-all motion-solid-layout carry the motion entry's growth.
size budget: layout react-layout carry the core they bundle.
size budget: adapter-react adapter-vue adapter-svelte carry a transition's at, velocityAt and endsAt, methods of its class.
size budget: everything carries all of the above.
size budget: motion motion-browser, raised again: a launch on the browser is one animation of the whole curve that `linear()` easings and trimmed keyframes carry, a hand draws what is sent again and again, and items of a list that move alike share their lanes; approved by the maintainer on 2027-01-02.
size budget: motion-react motion-react-all motion-react-layout motion-vue motion-svelte motion-solid motion-solid-all motion-solid-layout layout everything, raised again: they carry the motion entry's growth; approved by the maintainer on 2027-01-02.
size budget: motion-react-layout motion-solid-layout everything, raised once more by about 0.7 %: they carry the fixes of the audit (where an exit that is lifted out lands, a held size, a landing caught at its end); part of the raise that the maintainer asked for on 2027-01-02.
