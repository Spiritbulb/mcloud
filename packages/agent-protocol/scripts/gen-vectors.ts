// Writes vectors/*.json from src/vectors.ts. Run: npm run gen:vectors -w @mcloud/agent-protocol
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildVectors } from '../src/vectors.ts'

const dir = new URL('../vectors/', import.meta.url)
mkdirSync(dir, { recursive: true })
const v = buildVectors()
writeFileSync(new URL('signing.json', dir), JSON.stringify(v.signing, null, 2) + '\n')
writeFileSync(new URL('validation.json', dir), JSON.stringify(v.validation, null, 2) + '\n')
writeFileSync(new URL('heartbeat.json', dir), JSON.stringify(v.heartbeat, null, 2) + '\n')
writeFileSync(new URL('relay.json', dir), JSON.stringify(v.relay, null, 2) + '\n')
writeFileSync(new URL('update.json', dir), JSON.stringify(v.update, null, 2) + '\n')
console.log('wrote vectors/signing.json, vectors/validation.json, vectors/heartbeat.json, vectors/relay.json and vectors/update.json')
