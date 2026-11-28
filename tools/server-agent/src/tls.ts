// The agent's self-signed certificate. The platform pins it at enrolment.
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export async function ensureCertificate(dir: string): Promise<{ keyPem: string; certPem: string }> {
  const keyFile = path.join(dir, 'tls.key')
  const certFile = path.join(dir, 'tls.crt')
  if (!(existsSync(keyFile) && existsSync(certFile))) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    await new Promise<void>((resolve, reject) => {
      execFile(
        'openssl',
        [
          'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
          '-days', '3650', '-subj', '/CN=mcloud-agent', '-keyout', keyFile, '-out', certFile,
        ],
        (err) => {
          if (!err) return resolve()
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            return reject(new Error('openssl is not installed; the agent cannot create its certificate'))
          }
          reject(new Error('openssl failed to create the agent certificate'))
        },
      )
    })
    chmodSync(keyFile, 0o600)
  }
  return { keyPem: readFileSync(keyFile, 'utf8'), certPem: readFileSync(certFile, 'utf8') }
}
