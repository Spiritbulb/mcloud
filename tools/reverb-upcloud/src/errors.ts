export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function errorBody(code: string, message: string): { error: { error_code: string; error_message: string } } {
  return { error: { error_code: code, error_message: message } }
}
