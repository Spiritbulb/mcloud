import http from 'node:http'
import { createApp } from './app.ts'
import { createSocketLxd } from './lxd.ts'

const token = process.env.REVERB_UPCLOUD_TOKEN?.trim()
if (!token) {
  console.error('REVERB_UPCLOUD_TOKEN is not set; refusing to start')
  process.exit(1)
}

const hosts = (process.env.REVERB_UPCLOUD_HOSTS ?? '100.93.136.94')
  .split(',')
  .map(h => h.trim())
  .filter(Boolean)
const port = Number(process.env.REVERB_UPCLOUD_PORT ?? 8731)
const maxMemoryMiB = Number(process.env.REVERB_UPCLOUD_MAX_MEMORY_MIB ?? 8192)
const socketPath = process.env.LXD_SOCKET ?? '/var/snap/lxd/common/lxd/unix.socket'

if (!Number.isInteger(port) || port <= 0 || !Number.isFinite(maxMemoryMiB) || maxMemoryMiB <= 0) {
  console.error('REVERB_UPCLOUD_PORT and REVERB_UPCLOUD_MAX_MEMORY_MIB must be positive numbers')
  process.exit(1)
}

const log = (msg: string) => console.log(msg)
const app = createApp({ lxd: createSocketLxd(socketPath), token, maxMemoryMiB, log })

const listener: http.RequestListener = (req, res) => {
  res.on('finish', () => log(`${req.method} ${req.url?.split('?')[0]} ${res.statusCode}`))
  app(req, res)
}

for (const host of hosts) {
  http.createServer(listener).listen(port, host, () => log(`reverb-upcloud listening on http://${host}:${port}/1.3`))
}

process.on('unhandledRejection', err => log(`unhandled rejection: ${err instanceof Error ? err.stack : String(err)}`))
