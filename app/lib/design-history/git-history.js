/**
 * Design history: what changed on each page, from git
 *
 * Git knows every edit, but not in a form anyone can read: several commits
 * called "Update" in an afternoon, journeys copied whole into a new version
 * folder, files renamed. This turns the log into the story of each page:
 *
 *   - One change is one page on one day. Commits on the same page in a day
 *     are one change, and an edit undone the same day is none.
 *   - A page keeps its story when its journey is copied to a new version
 *     (nrf-quote-7 to nrf-quote-7-1) or its file is renamed. After a copy
 *     only the newest version is followed.
 *   - Only what a user could notice counts: the words, and where the page
 *     leads. Comments and settings do not.
 *
 * A change is named `<page key>@<date>`, such as
 * `request-to-use/accept-levy@2026-10-14`, so a reason can point at it.
 */

const path = require('path')
const { execFileSync } = require('child_process')
const yaml = require('js-yaml')
const { copyLines } = require('../ai-2i/copy')
const { parseMarkdownFile, getJourneyIds } = require('../journey-engine/loader')
const { getJourneys } = require('../../config/shared/journeys')

const REPO_ROOT = path.join(__dirname, '../../..')
const GIT_OPTIONS = {
  cwd: REPO_ROOT,
  maxBuffer: 512 * 1024 * 1024,
  stdio: ['pipe', 'pipe', 'ignore']
}
const NO_BLOB = /^0+$/

const git = (args, input) =>
  execFileSync('git', args, { ...GIT_OPTIONS, input }).toString('utf8')

/**
 * Every commit that touched content/ or a journey's templates, oldest
 * first, with the files it changed and the version of each it left behind
 */
function readCommits(ref = 'HEAD') {
  const out = git([
    'log',
    '--no-merges',
    '--date-order',
    '--reverse',
    '--raw',
    '--no-abbrev',
    '-M',
    '--date=format:%Y-%m-%d',
    '--format=%x01%H%x09%ad%x09%an%x09%s',
    ref,
    '--',
    'content',
    'app/views'
  ])
  return out
    .split('\x01')
    .filter(Boolean)
    .map((block) => {
      const [head, ...lines] = block.split('\n')
      const [hash, date, author, ...subject] = head.split('\t')
      const files = lines.filter(Boolean).map((line) => {
        // :100644 100644 <old blob> <new blob> R090 <tab> from <tab> to
        const [meta, ...paths] = line.split('\t')
        const [, , , blob, status] = meta.split(' ')
        return {
          status: status[0],
          blob: NO_BLOB.test(blob) ? null : blob,
          from: paths[0],
          file: paths[paths.length - 1]
        }
      })
      return { hash, date, author, subject: subject.join('\t'), files }
    })
}

// The text of many versions of files in one call to git
function readBlobs(blobs) {
  const wanted = [...new Set(blobs.filter(Boolean))]
  const texts = new Map()
  if (!wanted.length) {
    return texts
  }
  const out = execFileSync('git', ['cat-file', '--batch'], {
    ...GIT_OPTIONS,
    input: `${wanted.join('\n')}\n`
  })
  let at = 0
  for (const blob of wanted) {
    const end = out.indexOf('\n', at)
    const size = Number(out.toString('utf8', at, end).split(' ')[2])
    texts.set(blob, out.toString('utf8', end + 1, end + 1 + size))
    at = end + 1 + size + 1
  }
  return texts
}

// Which family and version each content journey belongs to
function journeyFamilies() {
  const content = new Set(getJourneyIds())
  return new Map(
    getJourneys()
      .filter((journey) => content.has(journey.id))
      .map((journey) => [
        journey.id,
        { family: journey.family, version: Number(journey.version) || 0 }
      ])
  )
}

/**
 * What a path is: a page's copy, a journey's flow or a page's template
 */
function classify(file, families) {
  const copy = file.match(/^content\/([^/]+)\/(.+)\.md$/)
  if (copy && !/(^|\/)readme$/i.test(copy[2])) {
    const [, folder, name] = copy
    if (folder === 'shared') {
      return { kind: 'copy', family: 'shared', folder, id: name }
    }
    const known = families.get(folder)
    return known
      ? {
          kind: 'copy',
          ...known,
          folder,
          id: name.replace(/^pages\//, '')
        }
      : null
  }
  const flow = file.match(/^content\/([^/]+)\/journey\.yaml$/)
  if (flow && families.has(flow[1])) {
    return { kind: 'flow', ...families.get(flow[1]), folder: flow[1] }
  }
  const view = file.match(/^app\/views\/([^/]+)\/([^/_][^/]*)\.html$/)
  if (view && families.has(view[1])) {
    return {
      kind: 'template',
      ...families.get(view[1]),
      folder: view[1],
      id: view[2]
    }
  }
  return null
}

const keyOf = (what) => `${what.family}/${what.id}`

// What the reader sees, one line each
const wordsOf = (source) =>
  source === null ? [] : copyLines(source).map((line) => line.text.trim())

// Where each page leads, from the text of a journey.yaml. A path into
// another journey names its family, so copying that journey to a new
// version folder is not a change of route
function routesOf(source, families = new Map()) {
  let journey
  try {
    journey = yaml.load(source) || {}
  } catch (error) {
    return new Map()
  }
  const targets = (next) =>
    []
      .concat(next || [])
      .map((rule) => (typeof rule === 'string' ? rule : (rule || {}).goto))
      .filter((goto) => typeof goto === 'string')
      .map((goto) =>
        goto.replace(/^\/([^/?#]+)/, (whole, id) =>
          families.has(id) ? `/${families.get(id).family}` : whole
        )
      )
  const pages = Array.isArray(journey.pages) ? journey.pages : []
  return new Map(
    pages
      .filter((page) => page && page.id)
      .map((page) => [page.id, targets(page.next)])
  )
}

function headingOf(source) {
  try {
    const { frontmatter, body } = parseMarkdownFile(source, '')
    const heading = body.match(/^#\s+(.*)$/m)
    const title = (heading && heading[1].trim()) || frontmatter.title || ''
    return title.includes('{{') ? '' : title
  } catch (error) {
    return ''
  }
}

/**
 * The story of every page: { commit, versions, pages }. Each page is
 * { key, family, id, folder, file, title, removed, was, changes }, and each
 * change { id, date, kind, commit, folder, pageId, authors, subjects, commits, before,
 * after, routes, template }, oldest first. `before` and `after` are blobs
 * to read with readBlobs.
 */
function readHistory(ref = 'HEAD') {
  const families = journeyFamilies()
  const commits = readCommits(ref)
  const pages = new Map()
  // The version folder each family is at, as the log is walked
  const at = new Map()
  const versions = []
  const flows = []

  const pageFor = (what) => {
    const key = keyOf(what)
    if (!pages.has(key)) {
      pages.set(key, {
        key,
        family: what.family,
        id: what.id,
        was: [],
        blob: null,
        days: new Map()
      })
    }
    return pages.get(key)
  }
  const touchesLater = (day, commit) =>
    day.commits.every((other) => order.get(other) <= order.get(commit))
  const order = new Map(commits.map((commit, i) => [commit, i]))
  // `folder` is where the page lived that day, to show it as it was
  const dayOf = (page, commit, folder) => {
    if (!page.days.has(commit.date)) {
      page.days.set(commit.date, {
        date: commit.date,
        before: page.blob,
        commits: [],
        template: false,
        routes: null
      })
    }
    const day = page.days.get(commit.date)
    if (!day.folder || touchesLater(day, commit)) {
      day.folder = folder
      day.pageId = page.id
    }
    if (!day.commits.includes(commit)) {
      day.commits.push(commit)
      day.commits.sort((a, b) => order.get(a) - order.get(b))
    }
    return day
  }

  for (const commit of commits) {
    const touched = commit.files
      .map((file) => ({
        ...file,
        what: classify(file.file, families),
        old: file.status === 'R' ? classify(file.from, families) : null
      }))
      .filter(({ what }) => what)

    // A newer version folder: from here on the family's story is told there
    for (const { what } of touched) {
      const now = at.get(what.family)
      if (
        what.kind === 'copy' &&
        what.family !== 'shared' &&
        (!now || what.version > now.version)
      ) {
        const arrived = new Set(
          touched
            .filter((file) => file.what.folder === what.folder && file.blob)
            .map((file) => file.what.id)
        )
        versions.push({
          family: what.family,
          version: what.version,
          journeyId: what.folder,
          date: commit.date,
          commit: commit.hash
        })
        at.set(what.family, what)
        // Pages not carried over were dropped by the new version
        for (const page of pages.values()) {
          if (
            now &&
            page.family === what.family &&
            page.blob &&
            !arrived.has(page.id)
          ) {
            dayOf(page, commit, now.folder)
            page.blob = null
          }
        }
      }
    }

    for (const { what, old, blob } of touched) {
      const now = at.get(what.family)
      if (what.family !== 'shared' && (!now || now.folder !== what.folder)) {
        continue
      }
      if (what.kind === 'flow') {
        flows.push({ commit, family: what.family, folder: what.folder, blob })
        continue
      }
      if (what.kind === 'template') {
        // Only a page with copy of its own; the rest are parts of pages
        const page = pages.get(keyOf(what))
        if (page && page.blob) {
          dayOf(page, commit, page.folder).template = true
        }
        continue
      }
      // A renamed page takes its story along
      if (old && old.kind === 'copy' && keyOf(old) !== keyOf(what)) {
        const page = pages.get(keyOf(old))
        const takesOver = !pages.has(keyOf(what))
        const oldNow = at.get(old.family)
        const followed =
          old.family === 'shared' || (oldNow && oldNow.folder === old.folder)
        if (page && takesOver && followed) {
          pages.delete(page.key)
          page.was.push(page.key)
          Object.assign(page, {
            key: keyOf(what),
            family: what.family,
            id: what.id
          })
          pages.set(page.key, page)
        }
      }
      const page = pageFor(what)
      dayOf(page, commit, what.folder)
      page.blob = blob
      page.folder = what.folder
      page.days.get(commit.date).after = blob
    }
  }

  // The flow: which pages led somewhere else after each edit
  const texts = readBlobs([
    ...flows.map((flow) => flow.blob),
    ...[...pages.values()].flatMap((page) =>
      [...page.days.values()].flatMap((day) => [day.before, day.after])
    )
  ])
  const text = (blob) => (blob ? texts.get(blob) : null)
  const leads = new Map()
  for (const { commit, family, folder, blob } of flows) {
    const next = routesOf(text(blob) || '', families)
    const before = leads.get(family)
    leads.set(family, next)
    if (!before) {
      continue
    }
    for (const [id, targets] of next) {
      const page =
        pages.get(`${family}/${id}`) || pages.get(`shared/pages/${id}`)
      const old = before.get(id)
      if (page && old && old.join() !== targets.join()) {
        const day = dayOf(
          page,
          commit,
          page.family === 'shared' ? 'shared' : folder
        )
        day.routes = { from: day.routes ? day.routes.from : old, to: targets }
      }
    }
  }

  return {
    commit: git(['rev-parse', ref]).trim(),
    versions,
    pages: [...pages.values()]
      .map((page) => tellStory(page, text))
      .filter((page) => page.changes.length)
      .sort((a, b) => a.key.localeCompare(b.key))
  }
}

// A page's days as the changes a user could notice
function tellStory(page, text) {
  const changes = []
  let shown = null
  const days = [...page.days.values()].sort((a, b) =>
    a.date.localeCompare(b.date)
  )
  for (const day of days) {
    // `after` is missing on a day only the flow or template moved, or when
    // the page was dropped; what it was before tells which
    const touchedCopy = 'after' in day
    const dropped = !touchedCopy && !day.template && !day.routes
    const after = touchedCopy ? day.after : dropped ? null : shown
    const words = wordsOf(text(after)).join('\n')
    const reworded = words !== wordsOf(text(shown)).join('\n')
    const routes =
      day.routes && day.routes.from.join() !== day.routes.to.join()
        ? day.routes
        : null
    // A page made and moved elsewhere on the same day was never here
    const wasHere = shown || after
    const kind = !wasHere
      ? null
      : !shown
        ? 'new'
        : shown && !after
          ? 'removed'
          : reworded
            ? 'words'
            : routes
              ? 'flow'
              : day.template
                ? 'layout'
                : null
    if (kind) {
      const { commits } = day
      changes.push({
        id: `${page.key}@${day.date}`,
        date: day.date,
        kind,
        commit: commits[commits.length - 1].hash,
        folder: day.folder,
        pageId: day.pageId,
        commits: commits.map(({ hash }) => hash.slice(0, 7)),
        authors: [...new Set(commits.map(({ author }) => author))],
        subjects: [...new Set(commits.map(({ subject }) => subject))],
        before: shown,
        after,
        routes,
        layout: day.template
      })
    }
    shown = after
  }
  const last = [...days].reverse().find((day) => day.after)
  const isPartial = /(^|\/)partials\//.test(page.id)
  return {
    key: page.key,
    family: page.family,
    id: page.id,
    folder: page.folder,
    title: (last && headingOf(text(last.after))) || page.id,
    isPartial,
    // An alternative wording of another page (accept-levy~table)
    copyOf: page.id.includes('~') ? page.key.replace(/~.*/, '') : null,
    removed: !shown,
    was: page.was,
    changes
  }
}

module.exports = { readHistory, readBlobs, wordsOf, classify, routesOf }
