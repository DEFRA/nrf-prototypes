const fs = require('fs')
const os = require('os')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { copyLines } = require('../../app/lib/ai-2i/copy')
const { houseChecks } = require('../../app/lib/ai-2i/house-checks')
const {
  addDecision,
  decisionFor,
  readDecisions
} = require('../../app/lib/ai-2i/decisions')

/**
 * AI 2I's house checks, on pages made up here: the real copy is meant to
 * change, so no test depends on what it says or on it being free of slips.
 */

const style = {
  terms: [{ avoid: 'shape file', use: 'shapefile', why: 'One word' }],
  words: ['Defra']
}
const page = (file, source) => ({ file, source, lines: copyLines(source) })
const checksOn = (...pages) => houseChecks(pages, style)
const only = (findings, check) =>
  findings.filter((finding) => finding.check === check)

const question = (heading, error, body = '') => `---
# A comment with a mispeling is not copy
type: radios
options:
  - label: Yes
    value: yess
errors:
  required: ${error}
---

# ${heading}

${body}
`

test.describe('AI 2I house checks', () => {
  test('reads the words of a page and none of its settings', () => {
    const text = copyLines(
      question('A title', 'Choose one', 'See {{ levyAmuont }} [here](/wrnog)')
    )
      .map((line) => line.text)
      .join('\n')
    expect(text).toContain('Choose one')
    expect(text).toContain('here')
    for (const hidden of ['mispeling', 'yess', 'levyAmuont', 'wrnog']) {
      expect(text).not.toContain(hidden)
    }
  })

  test('finds a misspelling on its line, with a suggestion', () => {
    const [finding, ...rest] = checksOn(
      page('a.md', '# Title\n\nYou assume liabilty with Defra.\n')
    )
    expect(rest).toEqual([])
    expect(finding).toMatchObject({
      check: 'spelling',
      line: 3,
      quote: 'liabilty',
      suggestion: 'liability'
    })
  })

  test('finds a wrong article and leaves the right ones', () => {
    const found = checksOn(
      page(
        'a.md',
        'Pay with a instalment plan. Get an NRL reference, a user, an hour, a unit, a UK address.\n'
      )
    )
    expect(found.map((finding) => finding.suggestion)).toEqual([
      'an instalment'
    ])
  })

  test('finds repeated words but not placeholders', () => {
    const found = checksOn(page('a.md', 'Pay the the levy to XXXX XXXX.\n'))
    expect(found.map((finding) => finding.quote)).toEqual(['the the'])
  })

  test('finds wording the house style has settled', () => {
    const [finding] = only(
      checksOn(page('a.md', 'Download the Shape file\n')),
      'house-style'
    )
    expect(finding).toMatchObject({ line: 1, suggestion: 'shapefile' })
  })

  test('finds a block left open, allowing for nested ones', () => {
    const nested = '::::if shown\n:::details More\nText\n:::\n::::\n'
    expect(checksOn(page('a.md', nested))).toEqual([])
    const [finding] = checksOn(page('a.md', ':::details More\nText\n'))
    expect(finding).toMatchObject({ check: 'open-block', line: 1 })
  })

  test('finds an error message left over from another question', () => {
    const found = only(
      checksOn(
        page(
          'levy.md',
          question(
            'Do you accept the amount?',
            'Select yes if you accept the amount'
          )
        ),
        page(
          'terms.md',
          question('Confirm these terms', 'Select yes if you accept the amount')
        )
      ),
      'borrowed-error'
    )
    expect(found.map((finding) => finding.file)).toEqual(['terms.md'])
  })

  test('finds a sentence that has drifted from the other pages', () => {
    const says = (verb) =>
      `This quote ${verb} not commit you to pay the levy for your development.\n`
    const found = only(
      checksOn(
        page('a.md', says('does')),
        page('b.md', says('will')),
        page('c.md', says('will'))
      ),
      'drifted'
    )
    expect(found).toHaveLength(1)
    expect(found[0].file).toBe('a.md')
    expect(found[0].seeAlso).toEqual(['b.md', 'c.md'])
  })
})

test.describe('AI 2I decisions', () => {
  test('remember an answer until the wording changes', () => {
    const file = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'ai-2i-')),
      'decisions.yaml'
    )
    fs.writeFileSync(file, '# Kept\ndecisions: []\n')
    const settle = (page, quote) =>
      addDecision(
        {
          file: page,
          quote,
          why: 'It\'s right: "plus"',
          by: 'A',
          on: '2026-12-29'
        },
        file
      )
    expect(settle('a.md', '(plus VAT)')).toBe(true)
    expect(settle('a.md', '(plus  VAT)')).toBe(false)
    expect(settle('*', 'Everywhere: this')).toBe(true)
    expect(fs.readFileSync(file, 'utf8')).toContain('# Kept')

    const decisions = readDecisions(file)
    expect(decisions).toHaveLength(2)
    expect(decisions[0]).toMatchObject({ on: '2026-12-29' })
    const decided = (page, quote) =>
      Boolean(decisionFor({ file: page, quote }, decisions))
    expect(decided('a.md', '(plus VAT)')).toBe(true)
    expect(decided('b.md', '(plus VAT)')).toBe(false)
    expect(decided('b.md', 'Everywhere: this')).toBe(true)
    expect(decided('a.md', '(excluding VAT)')).toBe(false)
  })
})
