const fs = require('fs')
const os = require('os')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { copyLines } = require('../../app/lib/ai-2i/copy')
const { houseChecks } = require('../../app/lib/ai-2i/house-checks')
const {
  verify,
  buildPrompt,
  toBatches
} = require('../../app/lib/ai-2i/claude-read')
const { currentFindings } = require('../../app/lib/ai-2i/claude-report')
const { toIssues, scopeOf } = require('../../app/lib/ai-2i/issues')
const { slackMessage, postToSlack } = require('../../app/lib/ai-2i/slack')
const { wordDiff } = require('../../app/lib/word-diff')
const {
  addDecision,
  removeDecision,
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

    // Taking one back leaves the rest, and the notes at the top
    expect(removeDecision({ file: 'a.md', quote: '(plus VAT)' }, file)).toBe(
      true
    )
    expect(readDecisions(file).map((decision) => decision.file)).toEqual(['*'])
    expect(fs.readFileSync(file, 'utf8')).toContain('# Kept')
  })
})

test.describe('AI 2I and what Claude says', () => {
  const entry = page('a.md', '---\nhint: Pay in the levy\n---\n\n# Pay\n')
  const said = (quote, more = {}) => ({
    file: 'a.md',
    quote,
    level: 'fix',
    message: 'Extra word',
    suggestion: 'Pay the levy',
    ...more
  })

  test('is kept only when it quotes the page', () => {
    const { kept, dropped } = verify(
      [
        said('Pay in  the levy'),
        said('Words nobody wrote'),
        said('Pay in the levy', { file: 'elsewhere.md' }),
        said('Pay in the levy', { suggestion: 'Pay in the levy' })
      ],
      [entry]
    )
    expect(dropped).toBe(3)
    expect(kept).toHaveLength(1)
    expect(kept[0].line).toBe(2)
  })

  test('goes away once the words are changed', () => {
    const report = {
      pages: { 'a.md': { findings: [said('Pay in the levy')] } }
    }
    expect(currentFindings([entry], [], report)).toHaveLength(1)
    const fixed = page('a.md', '---\nhint: Pay the levy\n---\n\n# Pay\n')
    expect(currentFindings([fixed], [], report)).toEqual([])
    // Nor is it raised beside a house finding about the same words
    const house = [{ file: 'a.md', quote: 'Pay in' }]
    expect(currentFindings([entry], house, report)).toEqual([])
  })

  test('starts from what is settled and already found', () => {
    const prompt = buildPrompt(
      [entry],
      { ...style, settled: ['Plus VAT is right'] },
      [
        { file: 'a.md', quote: 'Pay', why: 'Short on purpose' },
        { file: 'b.md', quote: 'Other page', why: 'Not here' }
      ],
      [{ file: 'a.md', quote: 'liabilty' }]
    )
    for (const part of ['Plus VAT is right', 'Short on purpose', 'liabilty']) {
      expect(prompt).toContain(part)
    }
    expect(prompt).not.toContain('Other page')
  })

  test('covers every page once, however long the pages', () => {
    const pages = ['a', 'b', 'c'].map((id) => page(id, 'x'.repeat(30000)))
    expect(toBatches(pages).flat()).toEqual(pages)
    expect(toBatches(pages)).toHaveLength(3)
  })
})

test.describe('AI 2I issues', () => {
  test('gather the same words on several pages into one', () => {
    const source = 'Get the shape file\n\nSend the shape file\n'
    const issues = toIssues(
      checksOn(page('a.md', source), page('b.md', source))
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].places.map((place) => [place.file, place.lines])).toEqual([
      ['a.md', [1, 3]],
      ['b.md', [1, 3]]
    ])
    expect(scopeOf(issues[0])).toBe('*')
  })

  test('show which words differ', () => {
    expect(wordDiff('it does not', 'it will not')).toEqual([
      { type: 'same', text: 'it ' },
      { type: 'removed', text: 'does' },
      { type: 'added', text: 'will' },
      { type: 'same', text: ' not' }
    ])
  })

  test('have a page each for the copy and for pushes', async ({ request }) => {
    for (const path of ['/tools/2i', '/tools/2i/pushes']) {
      expect((await request.get(path)).status(), path).toBe(200)
    }
  })

  test('are listed at /tools/2i, linked from the homepage', async ({
    page
  }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'AI 2I' }).click()
    await expect(page).toHaveURL(/\/tools\/2i$/)
    await expect(page).toHaveTitle(/^AI 2I/)
  })
})

test.describe('AI 2I on Slack', () => {
  const finding = {
    check: 'spelling',
    level: 'fix',
    by: 'house',
    quote: 'mistke',
    suggestion: 'mistake',
    message: 'Not in the dictionary <!channel>',
    file: 'content/made-up/pages/a.md',
    page: { path: '/made-up/a', query: '', heading: 'A page', pageId: 'a' },
    line: 3,
    isNew: true
  }

  test('says what is new, with the page and a suggestion', () => {
    const { text } = slackMessage({ authors: ['Sam'], findings: [finding] })
    expect(text).toContain('Sam pushed copy, 1 new thing to look at')
    expect(text).toContain('mistke')
    expect(text).toContain('“mistake”')
    expect(text).toMatch(/<https:\/\/[^|]+\/made-up\/a\?[^|]+\|A page>/)
    // Copy cannot notify the channel
    expect(text).not.toContain('<!channel>')
  })

  test('says nothing when a push brings nothing new', () => {
    const old = { ...finding, isNew: false }
    expect(slackMessage({ authors: ['Sam'], findings: [old] })).toBeNull()
  })

  test('posts only to Slack', async () => {
    await expect(postToSlack({}, 'https://example.com/hook')).rejects.toThrow(
      'hooks.slack.com'
    )
  })
})
