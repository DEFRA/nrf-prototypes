/**
 * Design history: a page as it was
 *
 * Shows a page from the content at any commit, through the same engine as
 * the live journey (the way /handoffs shows a page as handed over). The
 * words, options and order are exact; templates and code are today's.
 */

const fs = require('fs')
const path = require('path')
const { loadJourneyAt, ensureSnapshot } = require('../journey-engine/snapshots')

const MOUNT = '/tools/history/at'
const SHA_RE = /^[0-9a-f]{40}$/

const mountFor = (commit, journeyId) => `${MOUNT}/${commit}/${journeyId}`

function journeysAt(commit) {
  const dir = ensureSnapshot(commit)
  if (!dir) {
    return []
  }
  const content = path.join(dir, 'content')
  return (
    fs
      .readdirSync(content)
      .filter((id) => fs.existsSync(path.join(content, id, 'journey.yaml')))
      .sort()
      // The newest version first, so a shared page is seen in the latest
      .reverse()
  )
}

/**
 * The address of a page as it was at `commit`, or null when it was not a
 * screen then (a part of a page, or a journey that no longer loads).
 * `folder` is the journey it lived in, or `shared`
 */
function pastPageUrl({ commit, folder, pageId }) {
  if (!SHA_RE.test(commit)) {
    return null
  }
  const [id, copy] = pageId.split('~')
  const candidates = folder === 'shared' ? journeysAt(commit) : [folder]
  for (const journeyId of candidates) {
    let journey
    try {
      journey = loadJourneyAt(journeyId, commit, mountFor(commit, journeyId))
    } catch (error) {
      continue
    }
    const page =
      folder === 'shared'
        ? journey.pages.find(
            ({ contentFile }) =>
              contentFile &&
              contentFile
                .split(path.sep)
                .join('/')
                .endsWith(`content/shared/${id}.md`)
          )
        : journey.byId.get(id)
    if (page) {
      return `${page.path}?preview=1&embed=1${copy ? `&_copy=${copy}` : ''}`
    }
  }
  return null
}

module.exports = { MOUNT, mountFor, pastPageUrl, SHA_RE }
