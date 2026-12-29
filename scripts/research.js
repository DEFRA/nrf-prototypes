#!/usr/bin/env node
/**
 * User research for the design history.
 *
 *   npm run research:import -- <file.xlsx|file.csv> --round r3
 *       [--sheet "Findings"] [--finding "What we saw"] [--page "Screen"]
 *     Reads the findings of a round into research/, which git ignores.
 *     Columns that look like they are about participants are never read.
 *
 *   npm run research:suggest [-- --all]
 *     Claude suggests why each change was made. Nothing counts until a
 *     person confirms it. --all asks again about changes already suggested.
 */

const { readSpreadsheet } = require('../app/lib/design-history/spreadsheet')
const {
  matchColumns,
  toFindings,
  readRounds,
  readFindings,
  writeFindings,
  readReasons,
  readSuggestions,
  writeSuggestions
} = require('../app/lib/design-history/research')
const {
  readHistory,
  readBlobs,
  wordsOf
} = require('../app/lib/design-history/git-history')
const { suggestReasons } = require('../app/lib/design-history/suggest')

const [command, ...args] = process.argv.slice(2)
const valueOf = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1] || null
}

function importFindings() {
  const [file] = args
  const round = valueOf('--round')
  if (!file || file.startsWith('--') || !round) {
    throw new Error(
      'Give a file and a round: npm run research:import -- findings.xlsx --round r3'
    )
  }
  const { rows, sheet, sheets } = readSpreadsheet(file, {
    sheet: valueOf('--sheet')
  })
  const chosen = {}
  for (const field of ['finding', 'page', 'recommendation', 'theme']) {
    if (valueOf(`--${field}`)) {
      chosen[field] = valueOf(`--${field}`)
    }
  }
  const columns = matchColumns(rows, chosen)
  if (!columns) {
    throw new Error(
      `Could not tell which column holds the findings${sheet ? ` on the sheet '${sheet}' (it has: ${sheets.join(', ')})` : ''}. Name it with --finding "Column heading"`
    )
  }
  const before = readFindings(round)
  const findings = toFindings(rows, columns, round, before)
  writeFindings(round, findings)
  console.log(`${findings.length} findings imported for ${round}`)
  for (const [field, heading] of Object.entries(columns.kept)) {
    console.log(`  ${field}: “${heading}”`)
  }
  if (columns.ignored.length) {
    console.log(`Not read: ${columns.ignored.join(', ')}`)
  }
  console.log(
    'They are in research/, which git ignores. Emails, phone numbers and postcodes were taken out, but check for names.'
  )
  if (!readRounds().some(({ id }) => id === round)) {
    console.log(
      `Add ${round} and its dates to content/design-history/rounds.yaml to use them.`
    )
  }
}

async function suggest() {
  const rounds = readRounds().map((round) => ({
    ...round,
    findings: readFindings(round.id)
  }))
  const { pages } = readHistory()
  const decided = new Set(readReasons().map(({ change }) => change))
  const suggestions = readSuggestions()
  // Findings that came in since a change was last looked at may explain it
  const roundsBefore = (change) =>
    rounds
      .filter(
        ({ from, findings }) => findings.length && String(from) <= change.date
      )
      .map(({ id }) => id)
  const isStale = (change) => {
    const suggestion = suggestions[change.id]
    const considered = (suggestion && suggestion.considered) || []
    return (
      !suggestion || roundsBefore(change).some((id) => !considered.includes(id))
    )
  }
  // The day a journey was first built is a beginning, not a change
  const began = new Map()
  for (const page of pages) {
    const first = page.changes[0].date
    const date = began.get(page.family)
    began.set(page.family, !date || first < date ? first : date)
  }
  const wanted = pages
    // The mocks of other services are theirs to explain, not ours
    .filter(({ family, id }) => family !== 'shared' || id.startsWith('pages/'))
    .flatMap((page) => page.changes.map((change) => ({ page, change })))
    .filter(
      ({ page, change }) =>
        !decided.has(change.id) &&
        (args.includes('--all') || isStale(change)) &&
        !(change.kind === 'new' && change.date === began.get(page.family))
    )
    .sort((a, b) => a.change.date.localeCompare(b.change.date))
  if (!wanted.length) {
    console.log('Every change has a reason or a suggestion')
    return
  }
  const texts = readBlobs(
    wanted.flatMap(({ change }) => [change.before, change.after])
  )
  const words = (blob) => (blob ? wordsOf(texts.get(blob)).join('\n') : '')
  console.log(`Claude is looking at ${wanted.length} changes`)
  const counts = {}
  await suggestReasons(
    wanted.map(({ page, change }) => ({
      page,
      change,
      before: words(change.before),
      after: words(change.after)
    })),
    rounds,
    (answers, { number, of }) => {
      for (const [id, answer] of Object.entries(answers)) {
        const date = id.split('@')[1]
        suggestions[id] = { ...answer, considered: roundsBefore({ date }) }
      }
      writeSuggestions(suggestions)
      for (const { reason } of Object.values(answers)) {
        counts[reason] = (counts[reason] || 0) + 1
      }
      console.log(`  ${number} of ${of}`)
    }
  )
  console.log(
    Object.entries(counts)
      .map(([reason, count]) => `${reason}: ${count}`)
      .join(', ')
  )
}

const commands = { import: importFindings, suggest }
Promise.resolve()
  .then(() => {
    if (!commands[command]) {
      throw new Error('Use import or suggest')
    }
    return commands[command]()
  })
  .catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
