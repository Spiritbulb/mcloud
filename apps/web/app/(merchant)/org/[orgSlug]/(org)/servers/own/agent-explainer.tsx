// What the agent is, what it can reach, and how to take it away, in plain words, on Add your own
// server. Keep it in step with docs/server-agent.md ("Running without root", "Own servers").
import { Panel } from '@mcloud/ui/kit/panel'
import { CopyableText } from '@/components/copy'

const STOP_COMMAND = 'sudo systemctl disable --now mcloud-agent mcloud-docker-filter.socket mcloud-docker-filter.service'

export default function AgentExplainer() {
    return (
        <Panel>
            <div className="max-w-2xl space-y-4 text-[13px]">
                <section className="space-y-1">
                    <h2 className="text-sm font-medium text-foreground">What the agent does</h2>
                    <p className="text-muted-foreground">
                        The install command puts a small program, the mcloud agent, on your server and runs it as a service.
                        It connects out to mcloud, so you open no ports. It reports the server’s CPU, memory and disk, and lets
                        the owners and admins of this organization see, start, stop, restart and remove its Docker containers,
                        read their logs, and pull images to run new ones.
                    </p>
                </section>
                <section className="space-y-1">
                    <h2 className="text-sm font-medium text-foreground">What it can reach</h2>
                    <p className="text-muted-foreground">
                        The install needs sudo once, to install Docker if it is missing and to set up the service. After that the
                        agent runs as its own user, mcloud-agent, not root. It reaches Docker only through a filter that refuses
                        privileged containers, mounts of the server’s files and sharing the server’s own network, and it can’t open a shell
                        in a container, so it can’t read your files or log in as anyone. Every member of this organization can see the server’s health; only owners and admins can change it.
                    </p>
                </section>
                <section className="space-y-2">
                    <h2 className="text-sm font-medium text-foreground">How to remove it</h2>
                    <p className="text-muted-foreground">
                        Open the server’s Settings and choose Remove from mcloud. mcloud forgets the server and the agent stops
                        on its own. To stop it on the machine as well, run:
                    </p>
                    <CopyableText text={STOP_COMMAND} />
                    <p className="text-muted-foreground">Docker and your containers stay as they are.</p>
                </section>
            </div>
        </Panel>
    )
}
