// The Reach mark for the store dashboard header: the lotus in Reach's colours, and the name.
// Plain <img>: a static SVG in /public, no next/image host config needed.
export function ReachLogo() {
    return (
        <span className="flex items-center gap-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/reach-lotus.svg" alt="" width={31} height={20} className="h-5 w-auto" />
            <span className="text-[17px] font-extrabold leading-none tracking-tight text-foreground">Reach</span>
        </span>
    )
}
