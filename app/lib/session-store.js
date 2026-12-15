/**
 * Makes the Prototype Kit's session file store safe when a page loads many
 * files at once.
 *
 * The kit keeps each session in `.tmp/sessions/<id>.json` and runs its
 * session middleware for every request, static files included. It writes
 * the file in place, so a request that reads it mid-write (the map pages'
 * dozens of ES modules, still loading while the user presses Continue)
 * finds half a file, which the kit takes for a broken session and deletes:
 * the user is suddenly signed out, or their answers vanish. Saving also
 * reads every other session file and deletes the ones it cannot parse,
 * which catches sessions mid-write in the same way.
 *
 * Here a session is written to a temporary file and renamed over the old
 * one, so a reader only ever sees a whole file, and saving deletes only
 * expired sessions. Everything else is the kit's own store.
 *
 * Requests for the same session also overlap. The kit's autoStoreData step
 * runs for plugin assets, and copies any query string into the session, so
 * an asset such as MapLibre's `im-maplibre-worker.js?v=6.14.0` saves the
 * session as it read it when the asset was requested. When the user
 * presses Continue while that slow download is still running, the asset
 * request finishes last and writes back the session from before the
 * answer: the answer is lost (kit 14 lost the LPA journey's decision this
 * way every time). So each load remembers the session as it was read, and
 * a save that finds the file changed since then writes only the keys the
 * request itself changed onto what is there now. Saves of one session run
 * one at a time.
 *
 * Since kit 13.20.6 the store keeps every string base64 encoded, so session
 * data cannot be tampered with through crafted values, and its `get` decodes
 * them; `escapeString` and `unescapeString` mirror its private helpers.
 */

const crypto = require('crypto')
const fs = require('fs/promises')
const path = require('path')
const FileStore = require('govuk-prototype-kit/lib/session-file-store')

const noop = () => {}

// Fingerprints of the session as each request read it, under a token the
// request carries in its session (express-session copies every key of what
// `get` returns), so its save can tell what it changed. Loads that never
// save are forgotten after LOAD_TTL.
const LOAD_TOKEN = '_loadToken'
const LOAD_TTL = 10 * 60 * 1000
const loads = new Map()
let loadCount = 0

// Saves of each session, queued one after another
const saving = new Map()

function escapeString(key, value) {
  if (typeof value === 'string') {
    return Buffer.from(value).toString('base64')
  }
  return value
}

function unescapeString(key, value) {
  if (typeof value === 'string') {
    return Buffer.from(value, 'base64').toString()
  }
  return value
}

function isExpired(session) {
  const expires = session && session.cookie && session.cookie.expires
  return Boolean(expires) && new Date(expires).valueOf() < Date.now()
}

async function removeExpired(dir) {
  let files = []
  try {
    files = await fs.readdir(dir)
  } catch (error) {
    return
  }
  await Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .map(async (file) => {
        const filename = path.join(dir, file)
        try {
          const session = JSON.parse(
            await fs.readFile(filename, 'utf8'),
            unescapeString
          )
          if (isExpired(session)) {
            await fs.rm(filename, { force: true })
          }
        } catch (error) {
          // Gone already, or never whole: left alone
        }
      })
  )
}

function forgetOldLoads() {
  const cutoff = Date.now() - LOAD_TTL
  for (const [token, load] of loads) {
    if (load.at < cutoff) {
      loads.delete(token)
    }
  }
}

// A short fingerprint of a value as JSON stores it (undefined for none)
function fingerprint(value) {
  const json = JSON.stringify(value)
  return json === undefined
    ? undefined
    : crypto.createHash('sha1').update(json).digest('base64')
}

function fingerprints(object = {}) {
  const prints = {}
  for (const [key, value] of Object.entries(object)) {
    prints[key] = fingerprint(value)
  }
  return prints
}

// What a save needs to know about the session as a request read it: all of
// it, the session's own keys and its data's keys, each as a fingerprint
function loadOf(sessionId, session) {
  const { data, ...rest } = session
  return {
    sessionId,
    at: Date.now(),
    whole: fingerprint(session),
    keys: fingerprints(rest),
    data: fingerprints(data)
  }
}

// The keys of `mine` the request changed since it read `before` (their
// fingerprints), applied to `theirs`: a key it set or changed takes its
// value, a key it removed goes, and every other key keeps what another
// request saved meanwhile
function mergeKeys(before, mine = {}, theirs = {}) {
  const merged = { ...theirs }
  for (const key of new Set([...Object.keys(before), ...Object.keys(mine)])) {
    if (fingerprint(mine[key]) === before[key]) {
      continue
    }
    if (key in mine) {
      merged[key] = mine[key]
    } else {
      delete merged[key]
    }
  }
  return merged
}

function mergeSession(load, mine, theirs) {
  const { data: mineData, ...mineRest } = mine
  const { data: theirData, ...theirRest } = theirs
  const merged = mergeKeys(load.keys, mineRest, theirRest)
  merged.cookie = mine.cookie
  merged.data = mergeKeys(load.data, mineData, theirData)
  return merged
}

async function readSession(filename) {
  try {
    return JSON.parse(await fs.readFile(filename, 'utf8'), unescapeString)
  } catch (error) {
    return null
  }
}

const kitGet = FileStore.prototype.get

FileStore.prototype.get = function get(sessionId, callback = noop) {
  return kitGet.call(this, sessionId, (error, session) => {
    if (!error && session) {
      forgetOldLoads()
      delete session[LOAD_TOKEN]
      loadCount += 1
      const token = `${Date.now().toString(36)}.${loadCount.toString(36)}`
      loads.set(token, loadOf(sessionId, session))
      session[LOAD_TOKEN] = token
    }
    callback(error, session)
  })
}

FileStore.prototype.set = function set(sessionId, session, callback = noop) {
  const previous = saving.get(sessionId) || Promise.resolve()
  const current = previous.then(() => save(this.path, sessionId, session))
  const queued = current.catch(noop)
  saving.set(sessionId, queued)
  current.then(
    () => callback(),
    (error) => callback(error)
  )
  queued.then(() => {
    if (saving.get(sessionId) === queued) {
      saving.delete(sessionId)
    }
  })
  return current.catch(noop)
}

async function save(dir, sessionId, session) {
  await removeExpired(dir)
  await fs.mkdir(dir, { recursive: true })
  const filename = path.join(dir, `${sessionId}.json`)
  const token = session[LOAD_TOKEN]
  const load = token && loads.get(token)
  loads.delete(token)
  let body
  try {
    // A plain copy, as JSON stores it, without the load token
    let toSave = JSON.parse(JSON.stringify(session))
    delete toSave[LOAD_TOKEN]
    if (load && load.sessionId === sessionId) {
      const stored = await readSession(filename)
      if (stored && fingerprint(stored) !== load.whole) {
        toSave = mergeSession(load, toSave, stored)
      }
    }
    body = JSON.stringify(toSave, escapeString)
  } catch (error) {
    // A session that has grown past V8's string limit (map GeoJSON in
    // preview, for example) locks every later request on stringify.
    await fs.rm(filename, { force: true })
    throw error
  }
  const temporary = `${filename}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2)}.tmp`
  await fs.writeFile(temporary, body)
  await fs.rename(temporary, filename)
}

module.exports = FileStore
