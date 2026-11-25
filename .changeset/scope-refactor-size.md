---
---

The scope engine of `@freestylejs/ani-layout` (`scope.ts`), the RAF timeline, group and clock of `@freestylejs/ani-core`, and `AnimatePresence` of `@freestylejs/ani-react` are split into single-owner units (classes with private state and constructor-injected ports) behind unchanged entry points. No public surface and no behaviour changes, so this changeset releases nothing; it carries the size approval of that structure.

size budget: layout the scope engine as single-owner classes with constructor ports instead of one closure: class, field and method names survive minification where closure locals did not. Measured 65325 B gzip, 57129 B brotli (base 4d917f4: 60345 / 53251, +4980 B gzip); budget at measured + 3 %.
size budget: react-layout carries the layout entry's growth; react's own presence split adds about 110 B gzip. Measured 59118 B gzip, 51725 B brotli (base 4d917f4: 54052 / 47610, +5066 B gzip); budget at measured + 3 %.
size budget: everything core, layout and react/layout with the same restructuring (core +19 B gzip). Measured 84731 B gzip, 73663 B brotli (base 4d917f4: 79623 / 69635, +5108 B gzip); budget at measured + 3 %.
