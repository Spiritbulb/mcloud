// Builds dist/mcloud-agent-linux-x64: esbuild bundle -> Node SEA blob -> injected into a copy of node.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const major = Number(process.versions.node.split('.')[0])
if (major !== 24) {
  console.error(`build: the agent binary embeds the Node that builds it; use Node 24 (this is ${process.version}).`)
  process.exit(1)
}

const root = dirname(fileURLToPath(import.meta.url))
const dist = join(root, 'dist')
const name = 'mcloud-agent-linux-x64'
const bin = join(dist, name)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

await build({
  entryPoints: [join(root, 'src/main.ts')],
  outfile: join(dist, 'agent.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  define: { __AGENT_VERSION__: JSON.stringify(version) },
  logLevel: 'warning',
})

execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], { cwd: root, stdio: 'inherit' })

copyFileSync(process.execPath, bin)
chmodSync(bin, 0o755)
execFileSync(
  process.execPath,
  [
    createRequire(import.meta.url).resolve('postject/dist/cli.js'),
    bin,
    'NODE_SEA_BLOB',
    join(dist, 'agent.blob'),
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ],
  { stdio: 'inherit' },
)

const hex = createHash('sha256').update(readFileSync(bin)).digest('hex')
writeFileSync(join(dist, `${name}.sha256`), `${hex}  ${name}\n`)
console.log(`built ${name} ${version} sha256 ${hex}`)
