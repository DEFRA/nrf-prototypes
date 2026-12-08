/**
 * Journey engine: content watcher (development only)
 *
 * The Prototype Kit's own watchers never look at content/: nodemon restarts
 * on app/**\/*.js and browser-sync reloads on app/views, app/assets and
 * .tmp/public. Content is re-read per request already (see loader.js), so
 * all that is missing is a nudge to the browser. On any change under
 * content/ this touches a file inside .tmp/public, which browser-sync is
 * watching, and the open tab reloads itself.
 *
 * The handoff tags on the homepage and the wall come from a snapshot of
 * git (history.js). A change refreshes it in the background after the
 * reload, and the tab reloads once more only if a tag now reads
 * differently, so a save never waits on git.
 */

const fs = require('fs')
const path = require('path')
const { CONTENT_DIR, getJourneyIds, loadJourney } = require('./loader')
const { journeyHandoffs, refreshHistory } = require('./history')

const RELOAD_FILE = path.join(
  __dirname,
  '../../../.tmp/public/journey-engine-reload.txt'
)
const DEBOUNCE_MS = 150
// How long a write made by the app itself is kept from reloading the tabs
const SKIP_MS = 1000

let started = false
const skipped = new Map()

/**
 * Keep the next change to a file under content/ (relative to it) from
 * reloading the open tabs, for a write the app makes itself and whose page
 * reloads in its own way (marking a page ready for dev on the wall)
 */
function skipReload(file) {
  skipped.set(path.normalize(file), Date.now() + SKIP_MS)
}

function isSkipped(filename) {
  const until = filename && skipped.get(path.normalize(filename))
  return Boolean(until) && Date.now() < until
}

function isDevelopment() {
  const env = (process.env.NODE_ENV || 'development').toLowerCase()
  return env === 'development'
}

// How every handoff tag reads now, to compare before and after a refresh
function handoffTags() {
  const tags = []
  for (const id of getJourneyIds()) {
    try {
      for (const item of journeyHandoffs(loadJourney(id))) {
        tags.push(
          [
            id,
            item.id,
            item.changed,
            item.uncommitted,
            item.stampCommit,
            item.lastChangedOn
          ].join(' ')
        )
      }
    } catch (error) {}
  }
  return tags.sort().join('\n')
}

function pokeBrowserSync(changed) {
  try {
    fs.mkdirSync(path.dirname(RELOAD_FILE), { recursive: true })
    fs.writeFileSync(RELOAD_FILE, String(Date.now()))
    console.log(`content/ changed (${changed}), reloading browser`)
  } catch (error) {
    console.warn(`journey engine: could not trigger reload (${error.message})`)
  }
}

/**
 * Start watching content/ once. Safe to call repeatedly; a no-op outside
 * development or when content/ does not exist.
 */
function watchContent() {
  if (started || !isDevelopment() || !fs.existsSync(CONTENT_DIR)) {
    return false
  }
  started = true

  let timer = null
  let lastChanged = ''
  try {
    const watcher = fs.watch(
      CONTENT_DIR,
      { recursive: true },
      (eventType, filename) => {
        if (isSkipped(filename)) {
          return
        }
        lastChanged = filename || eventType
        clearTimeout(timer)
        timer = setTimeout(() => {
          const changed = lastChanged
          const before = handoffTags()
          pokeBrowserSync(changed)
          refreshHistory().then(() => {
            if (handoffTags() !== before) {
              pokeBrowserSync(`${changed}, handoff tags`)
            }
          })
        }, DEBOUNCE_MS)
      }
    )
    watcher.on('error', (error) => {
      console.warn(`journey engine: content watcher stopped (${error.message})`)
    })
  } catch (error) {
    console.warn(
      `journey engine: could not watch content/ (${error.message}); refresh by hand`
    )
    return false
  }
  // The first handoff snapshot, taken now so no page waits for it
  refreshHistory()
  return true
}

module.exports = { watchContent, skipReload, RELOAD_FILE }
