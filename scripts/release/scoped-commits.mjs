// A semantic-release plugin that runs the standard commit analyzer and notes generator over only the commits
// that touch (or, for the platform, don't only touch) given paths, so one repo can cut two release streams.
// semantic-release has no path filter of its own. Options: { include?: string[], exclude?: string[] } plus any
// options for the wrapped plugins (preset, ...). Rule: scoped-commits-logic.mjs.
import { execFileSync } from 'node:child_process'
import { analyzeCommits as analyze } from '@semantic-release/commit-analyzer'
import { generateNotes as notes } from '@semantic-release/release-notes-generator'
import { keepCommit } from './scoped-commits-logic.mjs'

const filesCache = new Map()

function filesOf(hash, cwd) {
  if (!filesCache.has(hash)) {
    const out = execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', '--root', hash], { cwd, encoding: 'utf8' })
    filesCache.set(hash, out.split('\n').filter(Boolean))
  }
  return filesCache.get(hash)
}

function scoped(pluginConfig, context) {
  const { include, exclude, ...rest } = pluginConfig
  const commits = context.commits.filter((c) => keepCommit(filesOf(c.hash ?? c.commit?.long, context.cwd), { include, exclude }))
  context.logger.log('scoped-commits: %d of %d commits are in scope', commits.length, context.commits.length)
  return [rest, { ...context, commits }]
}

export async function analyzeCommits(pluginConfig, context) {
  return analyze(...scoped(pluginConfig, context))
}

export async function generateNotes(pluginConfig, context) {
  return notes(...scoped(pluginConfig, context))
}
