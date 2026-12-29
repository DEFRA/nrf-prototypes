/**
 * AI 2I: what we decided about a finding
 *
 * "Leave as it is" is an answer worth keeping: without it the same finding
 * comes back after every push and people stop reading them. Decisions live
 * in content/2i/decisions.yaml, committed like any other content, so one
 * person's answer counts for everyone and the reason is on record.
 *
 * A decision is about the wording, not the line, so it holds when the page
 * is rearranged and lapses when the words change.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const { CONTENT_DIR } = require('../journey-engine/loader')

const DECISIONS_FILE = path.join(CONTENT_DIR, '2i/decisions.yaml')
const EVERYWHERE = '*'

const normalise = (quote) =>
  String(quote).replace(/\s+/g, ' ').trim().toLowerCase()

function readDecisions(file = DECISIONS_FILE) {
  if (!fs.existsSync(file)) {
    return []
  }
  const { decisions } = yaml.load(fs.readFileSync(file, 'utf8')) || {}
  return decisions || []
}

function decisionFor(finding, decisions) {
  return (
    decisions.find(
      (decision) =>
        normalise(decision.quote) === normalise(finding.quote) &&
        (decision.file === EVERYWHERE || decision.file === finding.file)
    ) || null
  )
}

/**
 * Record that a finding's wording stays. Added to the end of the file as
 * text, so its comments survive
 */
function addDecision(
  { file: page, quote, why, by, on },
  file = DECISIONS_FILE
) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (decisionFor({ file: page, quote }, readDecisions(file))) {
    return false
  }
  const entry = yaml
    .dump([{ file: page, quote, why: why || '', by: by || '', on }], {
      lineWidth: -1,
      // The date stays text, not a YAML timestamp
      quotingType: "'"
    })
    .replace(/^/gm, '  ')
    .trimEnd()
  const base = /^decisions:\s*\[\]\s*$/m.test(text)
    ? text.replace(/^decisions:\s*\[\]\s*$/m, 'decisions:')
    : /^decisions:/m.test(text)
      ? text
      : `${text}decisions:\n`
  fs.writeFileSync(file, `${base.trimEnd()}\n${entry}\n`)
  return true
}

/**
 * Take a decision back, so its wording is checked again. The comments
 * above the list survive; any written inside it do not
 */
function removeDecision({ file: page, quote }, file = DECISIONS_FILE) {
  const text = fs.readFileSync(file, 'utf8')
  const decisions = readDecisions(file)
  const kept = decisions.filter(
    (decision) =>
      decision.file !== page || normalise(decision.quote) !== normalise(quote)
  )
  if (kept.length === decisions.length) {
    return false
  }
  const above = text.slice(0, text.search(/^decisions:/m))
  fs.writeFileSync(file, `${above}decisions: []\n`)
  kept.forEach((decision) => addDecision(decision, file))
  return true
}

module.exports = {
  DECISIONS_FILE,
  EVERYWHERE,
  readDecisions,
  decisionFor,
  addDecision,
  removeDecision
}
