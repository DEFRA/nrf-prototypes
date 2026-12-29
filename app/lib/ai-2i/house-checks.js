/**
 * AI 2I: the house checks
 *
 * The part of a second read that needs no AI: spelling, repeated words,
 * "a" or "an", wording we have settled on, blocks left open, an error
 * message borrowed from another question and sentences that were the same on
 * several pages until one of them was edited. Instant, free and the same
 * every time.
 */

const fs = require('fs')
const path = require('path')
const { parseMarkdownFile } = require('../journey-engine/loader')

// Said with a consonant sound ("a user") or a vowel sound ("an hour")
const A_BEFORE = /^(uni([^mn]|$)|us(e|a|ing|u)|eu|one|once|ut|u[A-Z])/i
const AN_BEFORE = /^(hour|honest|honou?r|heir)/i
const DOUBLED_ON_PURPOSE = new Set(['that', 'had'])
// Sentences shorter than this are alike by chance
const TWIN_WORDS = 9
const TWIN_EDITS = 2
// and must share this much of their wording to count as one sentence
const TWIN_DIFFERENCE = 0.15
// An error message whose words are this scarce in its own question is
// likely to belong to another
const BORROWED_OVERLAP = 0.34

let speller

// A development dependency, so there is no spell check in the deployed app
function getSpeller() {
  if (speller === undefined) {
    try {
      const nspell = require('nspell')
      const dir = path.join(__dirname, '../../../node_modules/dictionary-en-gb')
      speller = nspell(
        fs.readFileSync(path.join(dir, 'index.aff')),
        fs.readFileSync(path.join(dir, 'index.dic'))
      )
    } catch (error) {
      speller = null
    }
  }
  return speller
}

const plain = (text) => text.replace(/[*_`#>|[\]]/g, ' ')

function spelling(entry, style) {
  const spell = getSpeller()
  if (!spell) {
    return []
  }
  const accepted = new Set(style.words.map((word) => word.toLowerCase()))
  const found = []
  for (const { line, text } of entry.lines) {
    // References, file names and email addresses are not words
    const words = plain(text)
      .replace(/\S*[@/\\\d]\S*|\.\w+\b|\w+\.\w+/g, ' ')
      .match(/[A-Za-z][A-Za-z'’]*/g)
    for (const written of words || []) {
      const word = written.replace(/’/g, "'").replace(/'s?$/, '')
      if (
        word.length < 3 ||
        /^[A-Z]+s?$/.test(word) ||
        accepted.has(word.toLowerCase()) ||
        spell.correct(word)
      ) {
        continue
      }
      // An unknown name is only worth raising when it is one slip away
      // from a word: people and places are not in a dictionary
      const [suggestion] = spell.suggest(word)
      const isName = /^[A-Z]/.test(word)
      if (isName && !(suggestion && /^[a-z]/.test(suggestion))) {
        continue
      }
      found.push({
        check: 'spelling',
        level: 'fix',
        line,
        quote: written,
        suggestion: suggestion || null,
        message: `“${written}” is not in the British English dictionary`
      })
    }
  }
  return found
}

function words(entry) {
  const found = []
  for (const { line, text } of entry.lines) {
    for (const match of text.matchAll(/\b([A-Za-z]+) +\1\b/gi)) {
      const isPlaceholder = /^x+$/i.test(match[1])
      if (!isPlaceholder && !DOUBLED_ON_PURPOSE.has(match[1].toLowerCase())) {
        found.push({
          check: 'repeated-word',
          level: 'fix',
          line,
          quote: match[0],
          suggestion: match[1],
          message: `“${match[1]}” is written twice`
        })
      }
    }
    for (const match of text.matchAll(/\b(an?) ([A-Za-z][\w-]*)/gi)) {
      const [quote, article, next] = match
      // Letters said one by one (an NRL reference, an EDP) follow how the
      // letter sounds
      const initials = /^[A-Z]{2,}s?$/.test(next)
      const wantsAn = initials
        ? /^[AEFHILMNORSX]/.test(next)
        : AN_BEFORE.test(next) ||
          (/^[aeiou]/i.test(next) && !A_BEFORE.test(next))
      const isAn = article.toLowerCase() === 'an'
      // "option A is": a capital A mid-sentence is a name
      const isName = article === 'A' && match.index > 0
      if (wantsAn !== isAn && !isName && next.length > 1) {
        const right = wantsAn ? `${article}n` : article.slice(0, 1)
        found.push({
          check: 'a-or-an',
          level: 'fix',
          line,
          quote,
          suggestion: `${right} ${next}`,
          message: `“${quote}” should be “${right} ${next}”`
        })
      }
    }
  }
  return found
}

function terms(entry, style) {
  return style.terms.flatMap(({ avoid, use, why }) => {
    const escaped = avoid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`\\b${escaped}\\b`, 'gi')
    return entry.lines.flatMap(({ line, text }) =>
      [...text.matchAll(pattern)].map((match) => ({
        check: 'house-style',
        level: 'fix',
        line,
        quote: match[0],
        suggestion: use,
        message: `We write “${use}”. ${why || ''}`.trim()
      }))
    )
  })
}

// A ::: block with no closing ::: swallows the rest of the page. A block
// that holds others is written with more colons (::::)
function blocks(entry) {
  const open = []
  entry.source.split(/\r?\n/).forEach((text, i) => {
    if (/^\s*:{3,}\s*[^:\s]/.test(text)) {
      open.push({ line: i + 1, quote: text.trim() })
    } else if (/^\s*:{3,}\s*$/.test(text)) {
      open.pop()
    }
  })
  return open.map(({ line, quote }) => ({
    check: 'open-block',
    level: 'fix',
    line,
    quote,
    suggestion: null,
    message: 'This block is never closed with ::: on a line of its own'
  }))
}

const headingOf = (entry) => {
  const { body } = parseMarkdownFile(entry.source, entry.file)
  const match = body.match(/^#\s+(.*)$/m)
  return match ? match[1].trim() : null
}

// Files that say the same thing in the same words on purpose: the copies
// of one page (page.md and page~table.md)
const pageOf = (file) => file.replace(/~[^/]*\.md$/, '.md')

// The words that carry a sentence's meaning, cut short so that "accept"
// and "accepting" agree
const LITTLE_WORDS = new Set(
  'select enter yes your you the that this these with will and for from must like correct format have are would'.split(
    ' '
  )
)
const meaning = (text) =>
  new Set(
    (text.toLowerCase().match(/[a-z]{3,}/g) || [])
      .filter((word) => !LITTLE_WORDS.has(word))
      .map((word) => word.slice(0, 5))
  )

// What a page asks: its heading, its options and its other settings, but
// not its error messages
function questionOf(entry, frontmatter, heading) {
  const { errors, ...rest } = frontmatter
  return meaning(`${heading || ''} ${JSON.stringify(rest)}`)
}

// Two different questions with one error message, where the message shares
// little with the question it is on: it was copied and never changed
function borrowedErrors(entries) {
  const byMessage = new Map()
  for (const entry of entries) {
    const { frontmatter } = parseMarkdownFile(entry.source, entry.file)
    for (const message of Object.values(frontmatter.errors || {})) {
      if (typeof message === 'string') {
        const users = byMessage.get(message) || []
        const heading = headingOf(entry)
        users.push({
          entry,
          heading,
          asks: questionOf(entry, frontmatter, heading)
        })
        byMessage.set(message, users)
      }
    }
  }
  const found = []
  for (const [message, users] of byMessage) {
    const headings = new Set(users.map((user) => user.heading))
    if (headings.size < 2) {
      continue
    }
    const says = [...meaning(message)]
    for (const { entry, heading, asks } of users) {
      const shared = says.filter((word) => asks.has(word)).length
      if (!says.length || shared / says.length > BORROWED_OVERLAP) {
        continue
      }
      const others = users.filter((user) => user.heading !== heading)
      const at = entry.lines.find(({ raw }) => raw.includes(message))
      found.push({
        entry,
        check: 'borrowed-error',
        level: 'consider',
        line: at ? at.line : 1,
        quote: message,
        suggestion: null,
        message: `The same error message answers a different question, “${others[0].heading}”. Check it fits this one`,
        seeAlso: [...new Set(others.map((other) => other.entry.file))]
      })
    }
  }
  return found
}

function sentencesOf(entry) {
  return entry.lines.flatMap(({ line, text }) =>
    plain(text)
      .split(/(?<=[.?!:])\s+/)
      .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
      .filter((sentence) => sentence.split(' ').length >= TWIN_WORDS)
      .map((text) => ({ entry, line, text }))
  )
}

// How many words differ between two sentences, giving up past `limit`
function wordEdits(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1
  }
  let row = b.map((_, i) => i + 1)
  row.unshift(0)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    if (Math.min(...next) > limit) {
      return limit + 1
    }
    row = next
  }
  return row[b.length]
}

/**
 * Sentences that are almost, but not quite, the same on different pages.
 * The wording used on fewer pages is the one raised, pointing at the other
 */
function drifted(entries) {
  const groups = new Map()
  for (const sentence of entries.flatMap(sentencesOf)) {
    const group = groups.get(sentence.text) || {
      text: sentence.text,
      words: sentence.text.split(' '),
      uses: []
    }
    group.uses.push(sentence)
    groups.set(sentence.text, group)
  }
  const all = [...groups.values()]
  const found = []
  const raised = new Set()
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const edits = wordEdits(all[i].words, all[j].words, TWIN_EDITS)
      const length = Math.max(all[i].words.length, all[j].words.length)
      if (
        edits === 0 ||
        edits > TWIN_EDITS ||
        edits / length > TWIN_DIFFERENCE
      ) {
        continue
      }
      const files = (group) =>
        new Set(group.uses.map((use) => pageOf(use.entry.file)))
      const [fewer, more] =
        files(all[i]).size <= files(all[j]).size
          ? [all[i], all[j]]
          : [all[j], all[i]]
      const elsewhere = [...files(more)].filter(
        (file) => !files(fewer).has(file)
      )
      if (!elsewhere.length) {
        continue
      }
      for (const use of fewer.uses) {
        const key = `${use.entry.file}:${use.text}`
        if (raised.has(key)) {
          continue
        }
        raised.add(key)
        found.push({
          entry: use.entry,
          check: 'drifted',
          level: 'consider',
          line: use.line,
          quote: use.text,
          suggestion: null,
          compare: more.text,
          message: `${elsewhere.length === 1 ? 'Another page says' : `${elsewhere.length} other pages say`} nearly the same thing: “${more.text}”`,
          seeAlso: elsewhere
        })
      }
    }
  }
  return found
}

/**
 * Every house finding on `entries` (see copy.js). `only` limits what is
 * reported to some files; the whole service is still read, because a page
 * can only have drifted from the others
 */
function houseChecks(entries, style, { only = null } = {}) {
  const wanted = (entry) => !only || only.has(entry.file)
  const own = entries
    .filter(wanted)
    .flatMap((entry) =>
      [
        ...terms(entry, style),
        ...words(entry),
        ...spelling(entry, style),
        ...blocks(entry)
      ].map((finding) => ({ entry, ...finding }))
    )
  const across = [...borrowedErrors(entries), ...drifted(entries)].filter(
    (finding) => wanted(finding.entry)
  )
  return [...own, ...across].map(({ entry, ...finding }) => ({
    file: entry.file,
    by: 'house',
    ...finding
  }))
}

module.exports = { houseChecks, wordEdits }
