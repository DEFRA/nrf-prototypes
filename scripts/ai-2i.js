#!/usr/bin/env node
/**
 * AI 2I from the command line: a second read of the copy.
 *
 *   npm run 2i                      every page of the latest journeys
 *   npm run 2i -- --since <ref>     only pages changed since a commit
 *   npm run 2i -- --mocks           the sign-in mocks as well
 *   npm run 2i -- --claude          Claude reads what has changed since it
 *                                   last looked (--all: everything again)
 *
 * Reports only: it never changes copy and always exits 0, because a second
 * read is advice, not a gate.
 */

const { execFileSync } = require('child_process')
const { check, askClaude } = require('../app/lib/ai-2i')

const args = process.argv.slice(2)
const valueOf = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1] || null
}

function changedSince(ref) {
  // --end-of-options keeps a ref that starts with a dash from being read
  // as an option
  const out = execFileSync(
    'git',
    ['diff', '--name-only', '--end-of-options', ref, '--', 'content'],
    { encoding: 'utf8' }
  )
  return new Set(out.split('\n').filter(Boolean))
}

const since = valueOf('--since')
if (args.includes('--since') && !since) {
  console.error('--since needs a commit, branch or tag')
  process.exit(1)
}
const scope = {
  only: since ? changedSince(since) : null,
  mocks: args.includes('--mocks')
}

function report() {
  const { files, open, settled } = check(scope)

  let file = null
  for (const finding of [...open].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line
  )) {
    if (finding.file !== file) {
      file = finding.file
      console.log(`\n${file}`)
    }
    const mark = finding.level === 'fix' ? 'fix     ' : 'consider'
    console.log(`  ${mark} line ${finding.line}: “${finding.quote}”`)
    console.log(`           ${finding.message}`)
  }
  const fixes = open.filter((finding) => finding.level === 'fix').length
  console.log(
    `\n${files} pages read: ${fixes} to fix, ${open.length - fixes} to consider, ${settled.length} already decided`
  )
}

async function main() {
  if (args.includes('--claude')) {
    const { files, dropped } = await askClaude({
      ...scope,
      all: args.includes('--all'),
      onBatch: ({ number, of, files }) =>
        console.log(`Claude is reading ${files} files (${number} of ${of})`)
    })
    console.log(
      files
        ? `Claude read ${files} files${dropped ? `; ${dropped} findings dropped because their quote was not on the page` : ''}`
        : 'Claude has already read this copy'
    )
  }
  report()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
