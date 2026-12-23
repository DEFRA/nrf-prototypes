/**
 * The Environmental Delivery Plans (EDPs) in content/shared/edps.yaml, and
 * the nature restoration levy each charges, shared by the quote
 * (nrf-quote-7-1), request to use (nrf-request-to-use-1-1) and assume
 * liability (assume-liability-1) journeys so a participant's amount is the
 * same in all three.
 *
 * The levy is the EDP's `levyPerHome` times the number of homes, before
 * indexation and VAT, written as the pages show it (267,500, no £). Without
 * a number of homes, or an EDP with a rate, it is the X,XXX placeholder.
 */
const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')

const EDPS_FILE = path.join(__dirname, '../../content/shared/edps.yaml')

// What the pages show when there is no amount to work out
const LEVY_PLACEHOLDER = 'X,XXX'

let edpsCache = null

// content/shared/edps.yaml's EDPs, re-read whenever it changes so edits
// show on the next page load without a restart
function loadEdps() {
  let mtime = 0
  try {
    mtime = fs.statSync(EDPS_FILE).mtimeMs
  } catch (error) {
    return []
  }
  if (!edpsCache || edpsCache.mtime !== mtime) {
    const raw = yaml.load(fs.readFileSync(EDPS_FILE, 'utf8')) || {}
    edpsCache = { mtime, edps: raw.edps || [] }
  }
  return edpsCache.edps
}

// The EDP the pages show as `{{ edp.name }}` and `{{ edp.obligation }}`.
// One edps.yaml does not list takes the first one's obligation and rate.
function edpFor(name) {
  const edps = loadEdps()
  const found = edps.find((edp) => edp.name === name) || edps[0] || {}
  return { ...found, name }
}

// The levy for a number of homes in an EDP, e.g. levyFor(100, name) is
// '267,500' at £2,675 a home
function levyFor(units, edpName) {
  const homes = Number(units)
  const rate = Number(edpFor(edpName).levyPerHome)
  if (!(homes > 0) || !(rate > 0)) {
    return LEVY_PLACEHOLDER
  }
  return Math.round(homes * rate).toLocaleString('en-GB')
}

module.exports = { loadEdps, edpFor, levyFor, LEVY_PLACEHOLDER }
