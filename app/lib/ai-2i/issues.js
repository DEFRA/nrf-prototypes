/**
 * AI 2I: findings gathered into issues
 *
 * "Habitat Regulations" on six pages is one thing to decide, not twelve.
 * Findings with the same words and the same problem become one issue with
 * a list of places.
 */

const { createHash } = require('crypto')
const { wordDiff } = require('../word-diff')
const { EVERYWHERE } = require('./decisions')

const CHECK_NAMES = {
  spelling: 'Spelling',
  'repeated-word': 'Repeated word',
  'a-or-an': 'A or an',
  'house-style': 'House style',
  'open-block': 'Block left open',
  'borrowed-error': 'Error message from another question',
  drifted: 'Nearly the same as another page',
  claude: 'Claude'
}

const normalise = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase()

// A link that opens the page with the words highlighted by the browser
// (a text fragment). Words around a {{ placeholder }} are left out
function linkTo(page, quote) {
  if (!page) {
    return null
  }
  const [run] = quote
    .split(/\s{2,}|[*_[\]]+/)
    .filter((part) => part.trim())
    .sort((a, b) => b.length - a.length)
  const words = (run || '').trim().split(' ').slice(0, 8).join(' ')
  const fragment = words
    ? `#:~:text=${encodeURIComponent(words).replace(/-/g, '%2D')}`
    : ''
  return `${page.path}?preview=1${page.query}${fragment}`
}

// What to call a page: its heading, unless that is filled in as it is shown
function nameOf(page, file) {
  if (!page) {
    return file.split('/').pop().replace(/\.md$/, '')
  }
  return page.heading && !page.heading.includes('{{')
    ? page.heading
    : page.pageId
}

function toIssues(findings) {
  const issues = new Map()
  for (const finding of findings) {
    const key = `${finding.check}|${normalise(finding.quote)}`
    if (!issues.has(key)) {
      issues.set(key, {
        id: createHash('sha256').update(key).digest('hex').slice(0, 12),
        check: finding.check,
        checkName: CHECK_NAMES[finding.check] || finding.check,
        level: finding.level,
        by: finding.by,
        quote: finding.quote,
        suggestion: finding.suggestion,
        message: finding.message,
        // For wording that has drifted: what differs from the other pages
        // or for Claude's, the change it suggests
        diff:
          finding.compare || (finding.by === 'claude' && finding.suggestion)
            ? wordDiff(finding.quote, finding.compare || finding.suggestion)
            : null,
        seeAlso: (finding.seeAlso || []).map(({ file, page }) => ({
          file,
          name: nameOf(page, file),
          href: linkTo(page, finding.compare || finding.quote)
        })),
        decision: finding.decision || null,
        places: []
      })
    }
    const { places } = issues.get(key)
    const seen = places.find((place) => place.file === finding.file)
    if (seen) {
      seen.lines.push(finding.line)
      continue
    }
    places.push({
      file: finding.file,
      lines: [finding.line],
      name: nameOf(finding.page, finding.file),
      href: linkTo(finding.page, finding.quote)
    })
  }
  const order = { fix: 0, consider: 1 }
  return [...issues.values()].sort(
    (a, b) =>
      order[a.level] - order[b.level] || b.places.length - a.places.length
  )
}

function whereIs({ file, lines }) {
  const last = lines[lines.length - 1]
  return lines.length > 1
    ? `${file}, lines ${lines.slice(0, -1).join(', ')} and ${last}`
    : `${file}, line ${last}`
}

// Settling an issue settles it where it was seen, or everywhere when it
// was seen on more than one page
function scopeOf(issue) {
  const files = new Set(issue.places.map((place) => place.file))
  return files.size > 1 ? EVERYWHERE : issue.places[0].file
}

/**
 * The open issues as plain text, to paste into a message
 */
function toText(issues) {
  const section = (title, list) =>
    list.length
      ? [
          `${title} (${list.length})`,
          ...list.map((issue, i) => {
            const where = issue.places
              .map((place) => `   ${place.name} (${whereIs(place)})`)
              .join('\n')
            const suggested =
              issue.by === 'claude' && issue.suggestion
                ? `\n   Suggestion: “${issue.suggestion}”`
                : ''
            return `${i + 1}. “${issue.quote}”\n   ${issue.message}${suggested}\n${where}`
          })
        ].join('\n\n')
      : ''
  return [
    section(
      'To fix',
      issues.filter((issue) => issue.level === 'fix')
    ),
    section(
      'To consider',
      issues.filter((issue) => issue.level !== 'fix')
    )
  ]
    .filter(Boolean)
    .join('\n\n\n')
}

module.exports = { toIssues, scopeOf, toText, whereIs }
