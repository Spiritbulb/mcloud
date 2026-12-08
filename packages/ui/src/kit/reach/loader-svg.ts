// The Reach loader's drawing, as SVG markup: the shapes `paint` (loader-logic.ts) moves, found by their data-k
// names. Only the render script (scripts/render-reach-loader.ts) draws it now, to make the loader's videos; the
// page plays those (loader.tsx), because a video keeps moving while the page's JavaScript is busy and this
// SVG, moved by script, does not.

const E = `
    <rect x="482" y="111" width="43" height="411" />
    <rect x="482" y="111" width="279" height="37" />
    <rect x="482" y="296" width="255" height="34" />
    <rect x="482" y="484" width="290" height="38" />`
const A = `
    <path d="M813 522 L1001 111 H1039 L1228 522 H1184 L1019 153 L853 522 Z" />
    <path d="M879 377 H1162 L1178 412 H863 Z" />`

/** The loader at rest (paint puts every frame on it), `width` by `height` pixels, drawn in `currentColor` and gold. */
export function reachLoaderSvg(width: number, height: number, letters: readonly { id: string }[]): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet">
<defs>
    <clipPath id="rl-up" clipPathUnits="userSpaceOnUse"><rect data-k="clip-up" x="-5000" y="-3000" width="12000" height="3000" /></clipPath>
    <clipPath id="rl-down" clipPathUnits="userSpaceOnUse"><rect data-k="clip-down" x="-5000" y="0" width="12000" height="4000" /></clipPath>
    <filter id="rl-white" x="-5%" y="-5%" width="110%" height="110%"><feFlood flood-color="#fff" /><feComposite in2="SourceAlpha" operator="in" /></filter>
    <linearGradient id="rl-shine-grad" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset=".45" stop-color="#fff8e2" stop-opacity=".85" />
        <stop offset=".55" stop-color="#fff" stop-opacity=".95" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
    </linearGradient>
    <mask id="rl-shine-mask" maskUnits="userSpaceOnUse" x="-5000" y="-3000" width="12000" height="7000">
        <use href="#rl-logo" filter="url(#rl-white)" />
    </mask>
</defs>
<g data-k="world">
    <g id="rl-logo">
        <g clip-path="url(#rl-up)" fill="currentColor">
            ${letters.map((l) => `<g data-k="${l.id}">${l.id.startsWith('E') ? E : A}</g>`).join('\n            ')}
        </g>
        <g clip-path="url(#rl-down)" fill="currentColor">
            <g data-k="C"><path d="M1616.6 320.8 A188 188 0 1 0 1616.6 591.2" fill="none" stroke="currentColor" stroke-width="42" /></g>
            <g data-k="H">
                <rect x="1733" y="250" width="41" height="411" />
                <rect x="2035" y="250" width="40" height="411" />
                <rect x="1774" y="435" width="261" height="36" />
            </g>
        </g>
        <rect data-k="bottom" />
        <rect data-k="top" />
        <g data-k="word-r" fill="currentColor">
            <rect x="57" y="111" width="41" height="411" />
            <path d="M57 111 H225 C320 111 380 165 380 251 C380 337 320 391 225 391 H57 V355 H225 C297 355 338 316 338 251 C338 186 297 148 225 148 H57 Z" />
            <path d="M230 373 H278 L382 522 H339 Z" />
        </g>
        <path data-k="mark-r" fill="currentColor" fill-rule="evenodd" d="M383 355 H520 C607 355 660 402 660 471 C660 521 634 557 593 573 L666 675 H586 L525 586 H457 V675 H383 Z M457 414 H519 C563 414 586 436 586 471 C586 506 563 528 519 528 H457 Z" />
    </g>
    <g mask="url(#rl-shine-mask)">
        <g data-k="shine"><rect x="0" y="-400" width="460" height="1600" fill="url(#rl-shine-grad)" /></g>
    </g>
</g>
</svg>`
}
