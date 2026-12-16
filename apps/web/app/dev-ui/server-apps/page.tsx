// Dev-only preview of a server's Apps list with sample containers, so the in-between states
// ("Stopping…", "Removing…") can be checked (and screenshotted) without signing in, a database or
// a real agent. 404s in production.
// ?state=pending (default: one row of each in-between state, frozen) | live (press the buttons; a
// fake agent answers after ?delay= ms)
import { notFound } from "next/navigation"
import type { ShownContainer } from "@/lib/server-agent/pending-logic"
import ServerAppsDemo from "./demo"

export const dynamic = "force-dynamic"

const MB = 1024 ** 2

const row = (name: string, image: string, state: ShownContainer["state"], extra: Partial<ShownContainer> = {}): ShownContainer => ({
    id: name, name, image, state, status: "", ports: [], cpuPercent: 0, memoryBytes: 0, restartCount: 0, ...extra,
})

const SAMPLE: ShownContainer[] = [
    row("mcloud-agent-proxy", "mcloud/docker-filter:0.1", "running", { cpuPercent: 0.4, memoryBytes: 6 * MB, protected: true }),
    row("web", "nginx:alpine", "running", { app: "nginx", cpuPercent: 1.2, memoryBytes: 9 * MB, ports: [{ host: 8080, container: 80, protocol: "tcp" }] }),
    row("db", "postgres:17", "running", { app: "postgres", cpuPercent: 3.8, memoryBytes: 74 * MB, ports: [{ host: 5432, container: 5432, protocol: "tcp" }] }),
    row("cache", "redis:7-alpine", "exited", { app: "redis" }),
    row("keepme", "busybox", "running", { cpuPercent: 0, memoryBytes: 1 * MB }),
]

const FROZEN: ShownContainer[] = SAMPLE.map((c) =>
    c.name === "web" ? { ...c, pending: "stop" } : c.name === "cache" ? { ...c, pending: "start" } : c.name === "keepme" ? { ...c, pending: "remove" } : c,
)

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string; delay?: string }> }) {
    if (process.env.NODE_ENV === "production") notFound()
    const { state, delay } = await searchParams
    const live = state === "live"
    const delayMs = Math.min(10_000, Math.max(0, Number(delay) || 1500))
    return (
        <main className="mx-auto max-w-5xl p-6">
            <ServerAppsDemo
                key={live ? "live" : "frozen"}
                initial={live ? SAMPLE : FROZEN}
                delayMs={live ? delayMs : 0}
                title="Installed"
            />
        </main>
    )
}
