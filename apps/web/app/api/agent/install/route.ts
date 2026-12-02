// @route-kind: public — the agent install script holds no secrets; the person supplies the token
// `curl -fsSL <platform>/api/agent/install | MCLOUD_ENROL_TOKEN=<token> sh`, the command the panel's
// "Reinstall agent" shows (lib/server-agent/install-script.ts).
import { agentInstallConfig, AGENT_RELEASE } from '@/lib/server-agent/agent-cloud-init'
import { installScript } from '@/lib/server-agent/install-script'

export const dynamic = 'force-dynamic'

export async function GET() {
  const install = agentInstallConfig(process.env)
  if (!install) return new Response('echo "Agent install is not set up on this platform." >&2; exit 1\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  return new Response(installScript({ platformUrl: install.platformUrl, release: AGENT_RELEASE }), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}
