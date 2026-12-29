/**
 * AI 2I: a second pair of eyes on the copy
 *
 * Named after Whitehall's "2i" check, where a second person reads a page
 * before it is published. See docs/ai-2i.md for why it works the way it does.
 *
 *   copy.js          the words of each page, with their line numbers
 *   house-checks.js  what can be checked without AI
 *   claude-read.js   what needs judgement, read by Claude
 *   claude-report.js what Claude last said about each page
 *   decisions.js     findings we have answered "leave as it is"
 *   issues.js        findings gathered into things to decide
 */

const { collectCopy, readStyle } = require('./copy')
const { houseChecks } = require('./house-checks')
const {
  readDecisions,
  decisionFor,
  addDecision,
  removeDecision
} = require('./decisions')
const { toIssues, scopeOf, toText, whereIs } = require('./issues')

const {
  readReport,
  isUnread,
  currentFindings,
  readAndSave
} = require('./claude-report')

// The findings on every page, or on `only` some, split into those still
// open and those already decided. The house checks run now; Claude's are
// from the last time it read each page
function check({ only = null, mocks = false, root } = {}) {
  const style = readStyle()
  const entries = collectCopy({ mocks, style, root })
  const pages = new Map(entries.map((entry) => [entry.file, entry.page]))
  const decisions = readDecisions()
  const house = houseChecks(entries, style, { only })
  const wanted = entries.filter((entry) => !only || only.has(entry.file))
  const report = readReport()
  const claude = currentFindings(wanted, house, report)
  const findings = [...house, ...claude].map((finding) => ({
    ...finding,
    page: pages.get(finding.file) || null,
    seeAlso: (finding.seeAlso || []).map((file) => ({
      file,
      page: pages.get(file) || null
    })),
    decision: decisionFor(finding, decisions)
  }))
  return {
    files: wanted.length,
    // How much of the copy as it is now Claude has read, and when
    claude: {
      at: report.at || null,
      unread: wanted.filter((entry) => isUnread(entry, report)).length
    },
    open: findings.filter((finding) => !finding.decision),
    settled: findings.filter((finding) => finding.decision)
  }
}

/**
 * Have Claude read the pages it has not seen in their present form, or
 * `all` of them. Resolves with { files, findings, dropped }
 */
async function askClaude({
  only = null,
  all = false,
  mocks = false,
  root,
  onBatch
} = {}) {
  const style = readStyle()
  const entries = collectCopy({ mocks, style, root })
  const report = readReport()
  const unread = entries.filter(
    (entry) =>
      (!only || only.has(entry.file)) && (all || isUnread(entry, report))
  )
  if (!unread.length) {
    return { files: 0, findings: [], dropped: 0 }
  }
  const result = await readAndSave(unread, {
    style,
    decisions: readDecisions(),
    known: houseChecks(entries, style),
    onBatch
  })
  return { files: unread.length, ...result }
}

module.exports = {
  check,
  askClaude,
  toIssues,
  scopeOf,
  toText,
  whereIs,
  addDecision,
  removeDecision
}
