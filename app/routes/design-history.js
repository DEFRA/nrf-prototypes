//
// Design history: /tools/history shows how each page changed and why. Local
// only for now: it reads git, and findings stay on the machine that
// imported them (see docs/design-history.md).
//

const fs = require('fs')
const path = require('path')
const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()
const { dispatch, canMarkHandoffs, today } = require('../lib/journey-engine')
const { loadJourneyAt } = require('../lib/journey-engine/snapshots')
const { skipReload } = require('../lib/journey-engine/watch')
const {
  MOUNT,
  SHA_RE,
  mountFor,
  pastPageUrl
} = require('../lib/design-history/past-page')
const {
  buildHistory,
  changeDetail,
  findChange,
  wordsAfter
} = require('../lib/design-history')
const {
  REASONS,
  readRounds,
  readFindings,
  setReason,
  removeReason,
  scrub
} = require('../lib/design-history/research')

const PAGE = '/tools/history'
const JOURNEY_RE = /^[a-z0-9-]+$/

router.use(PAGE, (req, res, next) => {
  if (!canMarkHandoffs()) {
    return res
      .status(404)
      .type('text/plain')
      .send('Design history runs on a local copy of the prototype')
  }
  next()
})

// The same lookup as app/routes.js
function hooksFor(id) {
  const file = path.join(__dirname, '../lib', id, 'hooks.js')
  return fs.existsSync(file) ? require(file) : {}
}

router.get(PAGE, (req, res) => {
  res.render('tools/history', {
    // `<` escaped so no text in it can close the script element
    historyJson: JSON.stringify(buildHistory()).replace(/</g, '\\u003c')
  })
})

router.get(`${PAGE}/data`, (req, res) => res.json(buildHistory()))

router.get(`${PAGE}/change`, (req, res) => {
  const detail = changeDetail(String(req.query._id))
  if (!detail) {
    return res.status(404).json({ error: 'No such change' })
  }
  res.json(detail)
})

// The words alone, for a page today's templates can no longer draw
function showWords(res, id) {
  res.render('tools/history-words', { lines: wordsAfter(id) })
}

// A page as a change left it: finds where it lived that day
router.get(`${PAGE}/page`, (req, res) => {
  const id = String(req.query._id)
  const found = findChange(id)
  if (!found || !found.change.after) {
    return res.status(404).type('text/plain').send('No such page')
  }
  const url = found.page.isPartial ? null : pastPageUrl(found.change)
  if (!url) {
    return showWords(res, id)
  }
  res.redirect(`${url}&_change=${encodeURIComponent(id)}`)
})

// Say why a change was made. The answer is a line in a committed file
router.post(`${PAGE}/reason`, (req, res) => {
  // The kit stores any field without the underscore in the session
  const { _change: change, _reason: reason, _note: note } = req.body
  const findings = [].concat(req.body._findings || []).filter(Boolean)
  const found = findChange(change)
  if (!found) {
    return res.status(404).json({ error: 'No such change' })
  }
  if (reason !== 'none' && !Object.hasOwn(REASONS, reason)) {
    return res.status(400).json({ error: 'Select why this changed' })
  }
  if (reason === 'research') {
    const known = new Set(
      readRounds()
        .filter(({ from }) => String(from) <= found.change.date)
        .flatMap(({ id }) => readFindings(id).map((finding) => finding.id))
    )
    if (!findings.length || !findings.every((id) => known.has(id))) {
      return res
        .status(400)
        .json({ error: 'Select the finding that led to this change' })
    }
  }
  skipReload('design-history/reasons.yaml')
  if (reason === 'none') {
    removeReason(change)
  } else {
    setReason({
      change,
      reason,
      findings: reason === 'research' ? findings : [],
      note: scrub(
        String(note || '')
          .replace(/\s+/g, ' ')
          .trim()
      ).slice(0, 300),
      decided: today()
    })
  }
  res.json(buildHistory())
})

// A page as it was at a commit. Only ever a preview with sample answers, so
// looking at the past never changes the session
router.use(`${MOUNT}/:commit/:journeyId`, (req, res, next) => {
  const { commit, journeyId } = req.params
  const isPreview = new URLSearchParams(req.url.split('?')[1]).get('preview')
  if (
    req.method !== 'GET' ||
    isPreview !== '1' ||
    !SHA_RE.test(commit) ||
    !JOURNEY_RE.test(journeyId)
  ) {
    return res.status(404).type('text/plain').send('No such page')
  }
  let journey
  try {
    journey = loadJourneyAt(journeyId, commit, mountFor(commit, journeyId))
  } catch (error) {
    return res.status(404).type('text/plain').send(error.message)
  }
  // A page whose template has since gone cannot be drawn: show its words
  const change = new URLSearchParams(req.url.split('?')[1]).get('_change')
  const orWords = (error) => {
    if (!error || !change || res.headersSent) {
      return next(error)
    }
    res.status(200)
    showWords(res, change)
  }
  req.next = orWords
  return dispatch(
    journey,
    journey.basePath,
    hooksFor(journeyId),
    req,
    res,
    orWords
  )
})

module.exports = router
