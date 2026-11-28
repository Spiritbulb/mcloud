// Replaced by a build-time define when the release binary is built.
declare const __AGENT_VERSION__: string | undefined
export const AGENT_VERSION = typeof __AGENT_VERSION__ === 'undefined' ? 'dev' : __AGENT_VERSION__
