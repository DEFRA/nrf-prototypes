/**
 * AI 2I: a second pair of eyes on the copy
 *
 * Named after Whitehall's "2i" check, where a second person reads a page
 * before it is published. See docs/ai-2i.md for why it works the way it does.
 *
 *   copy.js          the words of each page, with their line numbers
 *   house-checks.js  what can be checked without AI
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

// The house findings on every page, or on `only` some, split into those
// still open and those already decided
function check({ only = null, mocks = false } = {}) {
  const style = readStyle()
  const entries = collectCopy({ mocks, style })
  const pages = new Map(entries.map((entry) => [entry.file, entry.page]))
  const decisions = readDecisions()
  const findings = houseChecks(entries, style, { only }).map((finding) => ({
    ...finding,
    page: pages.get(finding.file) || null,
    seeAlso: (finding.seeAlso || []).map((file) => ({
      file,
      page: pages.get(file) || null
    })),
    decision: decisionFor(finding, decisions)
  }))
  return {
    files: entries.filter((entry) => !only || only.has(entry.file)).length,
    open: findings.filter((finding) => !finding.decision),
    settled: findings.filter((finding) => finding.decision)
  }
}

module.exports = {
  check,
  toIssues,
  scopeOf,
  toText,
  whereIs,
  addDecision,
  removeDecision
}
