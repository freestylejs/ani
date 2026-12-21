---
"@freestylejs/ani-core": patch
---

Size budget for the `linear()` keyframe easing of `waapiTimeline` and the `completion: 'rest'` option of `follow`, under the maintainer's approval of budget raises for this follow-up work.

size budget: everything the linear() collapse of sampled spring intervals in the keyframe compiler (+593 B gzip) and the rest completion of follow with its unbounded channel legs (+164 B gzip). Measured 105247 B gzip, 91192 B brotli (before 104490 gzip); budget at measured + 3 %.
