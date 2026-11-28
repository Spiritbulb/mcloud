import { siDocker, siMariadb, siN8n, siNginx, siPostgresql, siRedis, type SimpleIcon } from 'simple-icons'
import { cn } from '@mcloud/ui/utils'

// Brand marks come from the simple-icons package (CC0 artwork; the logos stay their owners'
// trademarks, shown here only to name the software). Named imports, so only these icons are bundled.
const LOGOS: Record<string, SimpleIcon> = {
    nginx: siNginx,
    postgres: siPostgresql,
    mariadb: siMariadb,
    redis: siRedis,
    n8n: siN8n,
    docker: siDocker,
}

/**
 * A software logo on a light tile, so dark marks (MariaDB, Docker's navy) stay readable in dark mode.
 * Unknown ids fall back to the Docker mark, since everything on a server runs in a container.
 */
export function BrandLogo({ id, name, size = 40, className }: { id: string; name: string; size?: number; className?: string }) {
    const icon = LOGOS[id] ?? siDocker
    return (
        <span
            className={cn('inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-white', className)}
            style={{ width: size, height: size }}
        >
            <svg role="img" aria-label={name} viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} fill={`#${icon.hex}`}>
                <path d={icon.path} />
            </svg>
        </span>
    )
}
