//
// AI 2I: /tools/2i lists what a second read of the copy found, and records
// "Leave as it is" decisions in content/2i/decisions.yaml. Local only: a
// decision is a change to a file, committed like any other.
//

const path = require('path')
const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()
const { canMarkHandoffs, today } = require('../lib/journey-engine')
const { git } = require('../lib/journey-engine/history')
const { skipReload } = require('../lib/journey-engine/watch')
const {
  check,
  toIssues,
  scopeOf,
  toText,
  whereIs,
  addDecision,
  removeDecision
} = require('../lib/ai-2i')

const { recentPushes } = require('../lib/ai-2i/pushes')

const PAGE = '/tools/2i'
const DECISIONS = path.join('2i', 'decisions.yaml')

const when = (iso) =>
  iso &&
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  })

router.use(PAGE, (req, res, next) => {
  if (!canMarkHandoffs()) {
    return res
      .status(404)
      .type('text/plain')
      .send('AI 2I runs on a local copy of the prototype')
  }
  next()
})

function show(res, { failed = null, why = '' } = {}) {
  const result = check()
  const issues = toIssues(result.open)
  res.render('tools/ai-2i', {
    files: result.files,
    claude: result.claude,
    fixes: issues.filter((issue) => issue.level === 'fix'),
    considers: issues.filter((issue) => issue.level !== 'fix'),
    settled: toIssues(result.settled),
    whereIs,
    shareText: toText(issues),
    // The issue whose reason was left empty
    failed,
    why
  })
}

router.get(PAGE, (req, res) => show(res))

// What each push to main brought, read by scripts/ai-2i-watch.js
router.get(`${PAGE}/pushes`, (req, res) => {
  const { pushes, checkedAt, failure } = recentPushes()
  res.render('tools/ai-2i-pushes', {
    checkedAt: when(checkedAt),
    failure,
    pushes: pushes.map((push) => {
      const fresh = toIssues(push.findings.filter((finding) => finding.isNew))
      return {
        ...push,
        at: when(push.at),
        fresh,
        before: toIssues(push.findings.filter((finding) => !finding.isNew)),
        shareText: toText(fresh)
      }
    }),
    whereIs
  })
})

router.post(`${PAGE}/leave`, (req, res) => {
  // Only an issue that is open now can be settled, so nothing typed into a
  // request ends up in the file but the reason
  const issue = toIssues(check().open).find(
    (item) => item.id === req.body.issue
  )
  if (!issue) {
    return res.redirect(PAGE)
  }
  const why = String(req.body.why || '').trim()
  if (!why) {
    return show(res, { failed: issue.id })
  }
  skipReload(DECISIONS)
  addDecision({
    file: scopeOf(issue),
    quote: issue.quote,
    why,
    by: git(['config', 'user.name']) || '',
    on: today()
  })
  res.redirect(PAGE)
})

router.post(`${PAGE}/reopen`, (req, res) => {
  const issue = toIssues(check().settled).find(
    (item) => item.id === req.body.issue
  )
  if (issue) {
    skipReload(DECISIONS)
    removeDecision(issue.decision)
  }
  res.redirect(PAGE)
})

module.exports = router
