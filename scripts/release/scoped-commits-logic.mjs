// Which commits a release counts, by the paths they touch. Pure; used by scoped-commits.mjs and tested from
// packages/agent-protocol/src/release-scope.test.ts. Design: docs/superpowers/specs/2026-12-03-agent-semantic-release-design.md.

/** The server agent's release counts only commits touching these; the platform's release ignores commits touching only these. */
export const AGENT_PATHS = ['tools/server-agent/', 'packages/agent-protocol/']

/**
 * Whether a commit that changed `files` counts for a release scoped by `include` and/or `exclude` path prefixes.
 * - `include`: at least one file is under an include prefix.
 * - `exclude`: at least one file is under none of the exclude prefixes.
 * A commit touching both scopes counts for both. A commit with no files (an empty or merge commit) counts only
 * for an exclude-scoped release, so the platform never loses one.
 */
export function keepCommit(files, { include, exclude } = {}) {
  const under = (file, prefixes) => prefixes.some((p) => file.startsWith(p))
  if (include?.length && !files.some((f) => under(f, include))) return false
  if (exclude?.length && files.length > 0 && !files.some((f) => !under(f, exclude))) return false
  return true
}
