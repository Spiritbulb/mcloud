// Errors the agent sends to the platform. Messages are customer-facing: no paths, stacks or secrets.
import type { ServerResponse } from 'node:http'
import type { AgentErrorCode } from '@mcloud/agent-protocol/types'

export class HttpError extends Error {
  readonly status: number
  readonly code: AgentErrorCode
  constructor(status: number, code: AgentErrorCode, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

export function sendError(res: ServerResponse, err: unknown): void {
  if (res.headersSent) {
    res.end()
    return
  }
  if (err instanceof HttpError) {
    sendJson(res, err.status, { error: { code: err.code, message: err.message.slice(0, 300) } })
    return
  }
  console.error('agent: unhandled error', err)
  sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong on the server.' } })
}
