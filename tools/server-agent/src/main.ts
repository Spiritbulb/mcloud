// Agent entry point: enrol if needed, then serve the signed HTTPS API on 7443.
import https from 'node:https'
import os from 'node:os'
import { readFile, statfs } from 'node:fs/promises'
import { createAgentHandler } from './http'
import { createDockerClient } from './docker'
import { createStatsSampler } from './stats'
import {
  AgentConfigError,
  clearToken,
  exitCodeFor,
  loadConfig,
  loadNet,
  loadState,
  saveNet,
  saveState,
  startupPlan,
  type AgentState,
} from './state'
import { ensureCertificate } from './tls'
import { authFromEnrolment, enrolUntilDone } from './enrol'
import { AGENT_VERSION } from './version'
import type { AgentDeps } from './types'

const DIR = process.env.MCLOUD_AGENT_DIR || '/var/lib/mcloud/agent'
const PORT = 7443

const log = (msg: string) => console.log(`[mcloud-agent] ${msg}`)

async function main(): Promise<void> {
  const config = loadConfig(DIR)
  let state = loadState(DIR)
  const plan = startupPlan(config, state)
  if (plan === 'nothing') {
    throw new AgentConfigError('no enrolment token and no usable saved state; nothing to do until config.json has a token')
  }
  const { keyPem, certPem } = await ensureCertificate(DIR, { enrolled: state !== null })

  const stats = createStatsSampler({
    readFile: (p) => readFile(p, 'utf8'),
    statfs: (p) => statfs(p),
    cores: () => os.cpus().length,
    loadNet: () => loadNet(DIR),
    saveNet: (net) => saveNet(DIR, net),
    now: Date.now,
  })
  const deps: AgentDeps = {
    auth: state ? authFromEnrolment({ serverUuid: state.serverUuid, publicKeys: state.platformPublicKeys }) : null,
    version: AGENT_VERSION,
    startedAt: Date.now(),
    features: ['stats', 'containers'],
    docker: createDockerClient(),
    stats,
  }
  const server = https.createServer({ key: keyPem, cert: certPem }, createAgentHandler(deps))
  server.requestTimeout = 30_000
  server.headersTimeout = 15_000
  server.listen(PORT, '0.0.0.0', () => log(`listening on ${PORT}`))

  if (plan === 'enrol' && config?.enrolToken) {
    const res = await enrolUntilDone({
      platformUrl: config.platformUrl,
      token: config.enrolToken,
      certPem,
      version: AGENT_VERSION,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      log,
      readToken: () => loadConfig(DIR)?.enrolToken,
    })
    state = { serverUuid: res.serverUuid, platformPublicKeys: res.publicKeys } satisfies AgentState
    saveState(DIR, state)
    clearToken(DIR)
    deps.auth = authFromEnrolment(res)
    log('enrolled')
  }

  const tick = () => stats.sample().catch(() => {})
  void tick()
  setInterval(tick, 60_000).unref()
}

main().catch((err) => {
  log(`fatal: ${(err as Error).message}`)
  process.exit(exitCodeFor(err))
})
