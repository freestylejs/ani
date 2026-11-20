/**
 * A Maps-like sheet over a stage, holding a native list: the one fixture the
 * G-7.5 browser cases run on, and the shape the Maps bed adopts (G4). Plain
 * DOM, no framework; the binding is attached by the caller.
 */
import {
    NATIVE_SCROLLER_CLASS,
    NATIVE_SCROLLER_CSS,
} from './sheet_list_binding'

export interface SheetListFixtureOptions {
    /** The stage's size (CSS px). */
    readonly width?: number
    readonly height?: number
    /** The sheet's top bound (px from the stage's top) and its travel below it. */
    readonly top?: number
    readonly travel?: number
    /** The list's rows and their height (px). */
    readonly rows?: number
    readonly rowHeight?: number
    /** Leave out the binding's stylesheet: the scroller keeps `touch-action: auto` (the control of case (a)). */
    readonly withoutBindingCss?: boolean
}

export interface SheetListFixture {
    readonly stage: HTMLElement
    readonly sheet: HTMLElement
    /** The sheet's head with the grabber (a button: the non-drag path). */
    readonly head: HTMLElement
    readonly grabber: HTMLButtonElement
    readonly scroller: HTMLElement
    readonly content: HTMLElement
    readonly travel: number
    /** Removes the fixture and its stylesheets. */
    remove(): void
}

const FIXTURE_CSS = `
.ani-sl-stage{position:relative;overflow:hidden;background:#f2efe9;font:15px -apple-system,system-ui,sans-serif}
.ani-sl-sheet{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;border-radius:14px 14px 0 0;background:#f9f9f9;box-shadow:0 -8px 30px #0002}
.ani-sl-head{flex:none;height:56px;display:grid;place-items:center}
.ani-sl-grabber{width:36px;height:5px;padding:0;border:0;border-radius:3px;background:#3c3c4352}
.ani-sl-list{flex:1;min-height:0}
.ani-sl-row{box-sizing:border-box;display:flex;align-items:center;padding:0 16px;border-top:.5px solid #3c3c432e}
`

/** Builds the fixture in `parent` (default `document.body`). */
export function mountSheetList(
    options: SheetListFixtureOptions = {},
    parent: HTMLElement = document.body
): SheetListFixture {
    const {
        width = 390,
        height = 700,
        top = 60,
        travel = 360,
        rows = 120,
        rowHeight = 44,
    } = options
    const document = parent.ownerDocument
    const styles: HTMLStyleElement[] = []
    const style = (text: string) => {
        const element = document.createElement('style')
        element.textContent = text
        document.head.append(element)
        styles.push(element)
    }
    style(FIXTURE_CSS)
    if (!options.withoutBindingCss) style(NATIVE_SCROLLER_CSS)

    const stage = document.createElement('div')
    stage.className = 'ani-sl-stage'
    stage.style.cssText = `width:${width}px;height:${height}px`
    const sheet = document.createElement('div')
    sheet.className = 'ani-sl-sheet'
    sheet.style.top = `${top}px`
    const head = document.createElement('div')
    head.className = 'ani-sl-head'
    const grabber = document.createElement('button')
    grabber.className = 'ani-sl-grabber'
    grabber.type = 'button'
    grabber.setAttribute('aria-label', 'Expand or collapse the sheet')
    head.append(grabber)
    const scroller = document.createElement('div')
    scroller.className = options.withoutBindingCss
        ? 'ani-sl-list'
        : `ani-sl-list ${NATIVE_SCROLLER_CLASS}`
    if (options.withoutBindingCss) scroller.style.overflowY = 'auto'
    scroller.tabIndex = 0
    scroller.setAttribute('role', 'list')
    const content = document.createElement('div')
    for (let i = 0; i < rows; i++) {
        const row = document.createElement('div')
        row.className = 'ani-sl-row'
        row.setAttribute('role', 'listitem')
        row.style.height = `${rowHeight}px`
        row.textContent = `Place ${i + 1}`
        content.append(row)
    }
    scroller.append(content)
    sheet.append(head, scroller)
    stage.append(sheet)
    parent.append(stage)
    return {
        stage,
        sheet,
        head,
        grabber,
        scroller,
        content,
        travel,
        remove() {
            stage.remove()
            for (const element of styles) element.remove()
        },
    }
}
