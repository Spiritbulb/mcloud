// The Reach wordmark for the store dashboard header: REACH with its two gold bars, drawn from the
// brand's logo (spiritbulb's reach.png / reach-w.png). The letters are currentColor, so they follow
// the dashboard's text colour in light and dark; the bars are the brand gold in both.
// Standalone files for other uses: /brand/reach-wordmark-light.svg and -dark.svg.
export function ReachLogo({ className = 'h-[30px] w-auto text-foreground' }: { className?: string }) {
    return (
        <svg viewBox="40 90 2052 590" role="img" aria-label="Reach" className={className}>
            <g fill="currentColor">
                <rect x="57" y="111" width="41" height="411" />
                <path d="M57 111 H225 C320 111 380 165 380 251 C380 337 320 391 225 391 H57 V355 H225 C297 355 338 316 338 251 C338 186 297 148 225 148 H57 Z" />
                <path d="M230 373 H278 L382 522 H339 Z" />
                <rect x="482" y="111" width="43" height="411" />
                <rect x="482" y="111" width="279" height="37" />
                <rect x="482" y="296" width="255" height="34" />
                <rect x="482" y="484" width="290" height="38" />
                <path d="M813 522 L1001 111 H1039 L1228 522 H1184 L1019 153 L853 522 Z" />
                <path d="M879 377 H1162 L1178 412 H863 Z" />
                <path d="M1616.6 320.8 A188 188 0 1 0 1616.6 591.2" fill="none" stroke="currentColor" strokeWidth="42" />
                <rect x="1733" y="250" width="41" height="411" />
                <rect x="2035" y="250" width="40" height="411" />
                <rect x="1774" y="435" width="261" height="36" />
            </g>
            <g fill="#BFB082">
                <rect x="1243" y="104" width="833" height="58" />
                <rect x="56" y="605" width="1187" height="58" />
            </g>
        </svg>
    )
}

// The Reach app icon's mark (/brand/reach-mark-light.svg): an R between two gold bars. The R is
// currentColor, so it follows the store's text colour on any colour scheme; the bars are brand gold.
// Used where the wordmark would pull attention from the store (the shopper sign-in and account pages).
export function ReachIcon({ className = 'h-6 w-6 text-foreground' }: { className?: string }) {
    return (
        <svg viewBox="307 310 410 410" role="img" aria-label="Reach" className={className}>
            <g fill="#C0B243">
                <rect x="311" y="325" width="402" height="81" />
                <rect x="311" y="623" width="402" height="82" />
            </g>
            <path fill="currentColor" fillRule="evenodd" d="M383 355 H520 C607 355 660 402 660 471 C660 521 634 557 593 573 L666 675 H586 L525 586 H457 V675 H383 Z M457 414 H519 C563 414 586 436 586 471 C586 506 563 528 519 528 H457 Z" />
        </svg>
    )
}
