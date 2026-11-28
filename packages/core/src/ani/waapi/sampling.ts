/**
 * The sampling step of core's native compilers, in seconds (ARCHITECTURE
 * C-7.1, C-11.6): `compileToKeyframes` and `waapiFollow` take a keyframe every
 * `SAMPLE_RATE` of their timeline, and the WAAPI compiler hands it to stepped
 * timings as `TimingFunctionContext.dt`.
 *
 * Between keyframes the browser interpolates linearly, so the drawn path is a
 * chain of chords whose error is about `|x″|·SAMPLE_RATE²/8`. At 1/120 s the
 * canonical springs of C-11.6 stay within 0.5 px.
 */
export const SAMPLE_RATE = 1 / 120
