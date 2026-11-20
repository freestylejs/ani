/**
 * Ambient declarations for docs examples.
 * Only DOM fixtures and variables defined in surrounding prose; never an ANI name.
 */

declare const element: HTMLElement
declare const scroller: HTMLElement
declare const items: HTMLElement[]
declare const container: HTMLElement
declare const box: HTMLElement

// Helpers and elements the surrounding prose of a README or API.md defines (application code, never an ANI name)
declare const hero: HTMLElement
declare const list: HTMLElement
declare const swatch: HTMLElement
declare const card: HTMLElement
declare const thumb: { x: number; y: number }
declare const baseScale: number
declare const baseAngle: number
declare function place(x: number): void
declare function settle(position: number, velocity: number): void
declare function coastTo(target: number, velocity: number): void
declare function zoomAbout(focal: { x: number; y: number }, scale: number): void
declare function turnTo(angle: number): void
declare function openMenu(): void
declare const source: string
