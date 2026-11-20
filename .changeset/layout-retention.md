---
"@freestylejs/ani-layout": patch
---

A layout group no longer keeps removed elements alive. Before, the last capture's support pass and capture scratch kept every participant that had left since, until two later captures replaced them. That held a whole removed list after its last unmount, and kept it alive indefinitely after `dispose()` while the application still referenced the group. Now a departed participant is released by the flush that consumes its departure, and an empty or disposed group holds no element at all. Animation is unchanged: a support pass that holds a departed participant could never be reused, and the flush still reads the departed participants' scroll containers from its capture.
