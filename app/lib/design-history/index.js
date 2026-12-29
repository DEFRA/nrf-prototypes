/**
 * Design history: everything /tools/history shows
 *
 * Each journey's pages with their changes, the reason for each (given by a
 * person, or suggested by Claude and waiting for one), the rounds of
 * research and which changes answer each finding.
 */

const path = require('path')
const { loadJourney } = require('../journey-engine/loader')
const { git } = require('../journey-engine/history')
const { wordDiff } = require('../word-diff')
const { readHistory, readBlobs, wordsOf } = require('./git-history')
const {
  REASONS,
  readRounds,
  readFindings,
  readReasons,
  readSuggestions
} = require('./research')

const FAMILIES = {
  quote: 'Quote',
  'request-to-use': 'Request to use',
  lpa: 'LPA',
  'assume-liability': 'Assume liability'
}

let cached = null
function currentHistory() {
  const commit = git(['rev-parse', 'HEAD']).trim()
  if (!cached || cached.commit !== commit) {
    cached = readHistory(commit)
  }
  return cached
}

/**
 * The reason to show for a change: { reason, label, findings, note, state }
 * where state is `given` (a person said so), `suggested` or `none`
 */
function reasonFor(id, reasons, suggestions) {
  const given = reasons.get(id)
  const found = given || suggestions[id]
  const known = found && REASONS[found.reason]
  return {
    reason: known ? found.reason : 'unknown',
    label: known || 'Not known',
    findings: (found && found.findings) || [],
    note: (given ? given.note : found && found.summary) || '',
    state: given ? 'given' : known ? 'suggested' : 'none',
    sure: Boolean(given || (found && found.sure))
  }
}

// The latest version's own order, with the shared pages it uses in place.
// The mock sign-in pages belong to other services, so they are left out
function pageOrder(journeyId) {
  const order = new Map()
  for (const page of loadJourney(journeyId).pages) {
    const file = (page.contentFile || '').split(path.sep).join('/')
    const shared = file.match(/content\/shared\/(pages\/[^/]+)\.md$/)
    order.set(shared ? `shared/${shared[1]}` : page.id, order.size)
  }
  return order
}

// A page whose heading depends on answers has no title of its own: its id
// in words will do
const titleOf = ({ id, title }) => {
  if (title && title !== id) {
    return title
  }
  const words = id.split('/').pop().replace(/[-~]/g, ' ')
  return words[0].toUpperCase() + words.slice(1)
}

function buildHistory() {
  const history = currentHistory()
  const reasons = new Map(readReasons().map((entry) => [entry.change, entry]))
  const suggestions = readSuggestions()
  const rounds = readRounds().map((round) => ({
    ...round,
    findings: readFindings(round.id)
  }))

  const families = Object.entries(FAMILIES)
    .map(([id, name]) => {
      const versions = history.versions.filter(({ family }) => family === id)
      if (!versions.length) {
        return null
      }
      const order = pageOrder(versions[versions.length - 1].journeyId)
      // The day a journey was first built is a beginning, not a change
      const began = versions[0].date
      const pages = history.pages
        .filter((page) => page.family === id || order.has(page.key))
        .map((page) => {
          // A copy variant sits beside its page
          const [base] = page.id.split('~')
          const place = order.get(page.family === 'shared' ? page.key : base)
          return {
            key: page.key,
            title: titleOf(page),
            part: page.isPartial,
            place: place === undefined ? Infinity : place,
            changes: page.changes.map((change) => ({
              id: change.id,
              date: change.date,
              kind: change.kind,
              shown: change.kind !== 'removed',
              first: change.kind === 'new' && change.date === began,
              ...reasonFor(change.id, reasons, suggestions)
            }))
          }
        })
        .sort((a, b) => a.place - b.place || a.key.localeCompare(b.key))
        .map(({ place, ...page }) => page)
      return {
        id,
        name,
        versions: versions.map(({ version, date }) => ({ version, date })),
        rounds: rounds
          .filter(({ journeys }) => (journeys || []).includes(id))
          .map((round) => round.id),
        pages
      }
    })
    .filter(Boolean)

  // Which changes answer each finding
  const answers = {}
  for (const page of history.pages) {
    for (const change of page.changes) {
      const { reason, findings, state } = reasonFor(
        change.id,
        reasons,
        suggestions
      )
      for (const finding of reason === 'research' ? findings : []) {
        answers[finding] = answers[finding] || []
        answers[finding].push({
          change: change.id,
          title: titleOf(page),
          date: change.date,
          state
        })
      }
    }
  }

  return {
    reasons: REASONS,
    rounds: rounds.map(({ findings, ...round }) => ({
      ...round,
      from: String(round.from),
      findings: findings.map((finding) => ({
        ...finding,
        changes: answers[finding.id] || []
      }))
    })),
    families
  }
}

function findChange(id) {
  for (const page of currentHistory().pages) {
    const change = page.changes.find((each) => each.id === id)
    if (change) {
      return { page, change }
    }
  }
  return null
}

/**
 * One change up close: who, the commit messages and the words
 */
function changeDetail(id) {
  const found = findChange(id)
  if (!found) {
    return null
  }
  const { change } = found
  const texts = readBlobs([change.before, change.after])
  const words = (blob) => (blob ? wordsOf(texts.get(blob)).join('\n') : '')
  return {
    id,
    authors: change.authors,
    subjects: change.subjects,
    routes: change.routes,
    diff: ['words', 'new', 'removed'].includes(change.kind)
      ? wordDiff(words(change.before), words(change.after))
      : []
  }
}

/** The words of a page after a change, for one that cannot be drawn */
function wordsAfter(id) {
  const found = findChange(id)
  const blob = found && found.change.after
  return blob ? wordsOf(readBlobs([blob]).get(blob)) : []
}

module.exports = { buildHistory, changeDetail, findChange, wordsAfter }
