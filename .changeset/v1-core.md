---
"@freestylejs/ani-core": major
---

Ani v1: one stable, snapshot-pinned public surface. `@freestylejs/ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number (a fixed group; the first lockstep release is 3.0.0); `@freestylejs/ani-gesture` is versioned alone.

- **Breaking: the adapter entry.** `createAniError`, `createTimelineController`, `createStyleSheet`, `devKey`, `devWarn`, `noteOwnedWrite`, `ownedWritesOf`, `DEV`, `normalizeRepeatCount` and `toIterationCount` leave the root entry for `@freestylejs/ani-core/adapter`, the entry of Ani's own sibling packages. It is not application API and is stable only within one release of the group. `AniError`, `isAniError` and the code unions stay public.
- **Breaking: explicit entries.** The `"./*"` export pattern is removed: the entries are `.`, `./values`, `./testing` and `./adapter`.
- **Surface lock.** The declaration snapshot of every entry (`surface/*.txt`, read from the packed declarations) is committed; a change to it needs a changeset at least as large as the change (a removed or changed declaration is major, an added one minor, a removed development or error code major).
- Core is a peer dependency of layout and of every adapter.
