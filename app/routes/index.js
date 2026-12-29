const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()
const {
  groupJourneysByFamily,
  isMounted
} = require('../config/shared/journeys')
const { canMarkHandoffs } = require('../lib/journey-engine')

/**
 * Homepage route
 * Builds the tabs from the journey registry on every request, so edits to
 * app/config/shared/journeys.yaml or a content journey's `homepage:` block
 * show up on refresh without a restart.
 */
router.get('/', function (req, res) {
  const families = groupJourneysByFamily().map((family) => ({
    ...family,
    all: family.all.map((journey) => ({
      ...journey,
      mounted: isMounted(journey.id)
    }))
  }))
  for (const family of families) {
    family.latest = family.versioned ? family.all[0] : undefined
    family.previous = family.versioned ? family.all.slice(1) : []
  }
  // AI 2I writes decisions to content/, so it is local only, like marking a
  // page ready for dev
  res.render('index', { families, showAi2i: canMarkHandoffs() })
})

module.exports = router
