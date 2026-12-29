const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { test, expect } = require('@playwright/test')
const { parseCsv } = require('../../app/lib/design-history/spreadsheet')
const {
  scrub,
  matchColumns,
  toFindings,
  readReasons,
  setReason
} = require('../../app/lib/design-history/research')
const {
  verify,
  buildPrompt,
  shortDiff
} = require('../../app/lib/design-history/suggest')

/**
 * Rounds, findings and reasons. Every finding here is made up.
 */

const sheet = `Round 3,,,,
ID,Participant,Screen,Observation,Email
,Jo Bloggs,Accept levy,"Made up: did not know when, or how, to pay",jo@example.com
,Sam Bloggs,Start,"Made up: ""red line"" not understood
(asked jo@example.com, 01632 960123, SW1A 2AA)",sam@example.com
`

test.describe('importing findings', () => {
  test('never reads who took part', () => {
    const rows = parseCsv(sheet)
    const columns = matchColumns(rows)
    expect(columns.kept).toEqual({
      ref: 'ID',
      finding: 'Observation',
      page: 'Screen'
    })
    expect(columns.ignored).toEqual(['Participant', 'Email'])
    const text = JSON.stringify(toFindings(rows, columns, 'r3'))
    for (const personal of ['Bloggs', '@example', '01632', 'SW1A']) {
      expect(text).not.toContain(personal)
    }
    expect(text).toContain('did not know when, or how, to pay')
  })

  test('reads an issue log', () => {
    const rows = parseCsv(
      'Category,Issue,Observed Behaviour / Evidence,Impact,Priority\nPayment,Made up: when to pay,Some asked,Less sure,High\n,,,,\n'
    )
    expect(toFindings(rows, matchColumns(rows), 'r3')).toEqual([
      {
        id: 'r3-01',
        finding: 'Made up: when to pay',
        theme: 'Payment',
        evidence: 'Some asked',
        impact: 'Less sure',
        severity: 'High'
      }
    ])
  })

  test('leaves ordinary numbers and references alone', () => {
    const text = '7 of 8 people entered NRL-123456 for 1,200 homes at £2,675'
    expect(scrub(text)).toBe(text)
  })

  test("keeps a finding's reference when the sheet changes", () => {
    const rows = (...list) => [['Finding'], ...list.map((item) => [item])]
    const read = (list, before) =>
      toFindings(rows(...list), matchColumns(rows(...list)), 'r3', before)
    const first = read(['One', 'Two'])
    expect(first.map(({ id }) => id)).toEqual(['r3-01', 'r3-02'])
    const again = read(['New', 'Two', 'One'], first)
    expect(again.map(({ id }) => id)).toEqual(['r3-03', 'r3-02', 'r3-01'])
  })

  test('git ignores the folder they are kept in', () => {
    const ignored = execFileSync(
      'git',
      [
        'check-ignore',
        'research/findings/r3.yaml',
        'research/suggestions.json'
      ],
      { encoding: 'utf8' }
    )
    expect(ignored.trim().split('\n')).toHaveLength(2)
  })
})

test.describe('reasons', () => {
  test('are saved newest first, one for each change', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-history-'))
    fs.writeFileSync(path.join(dir, 'reasons.yaml'), '# Kept\nreasons: []\n')
    const say = (change, reason, more = {}) =>
      setReason({ change, reason, decided: '2026-12-29', ...more }, dir)
    say('quote/units@2026-10-01', 'content')
    say('quote/email@2026-10-14', 'policy', { note: 'Asked for: "this"' })
    say('quote/units@2026-10-01', 'research', { findings: ['r3-01'] })
    expect(() => say('quote/units@2026-10-02', 'research')).toThrow(/finding/)
    expect(() => say('quote/units@2026-10-02', 'whim')).toThrow(/reason/)
    expect(readReasons(dir)).toEqual([
      {
        change: 'quote/email@2026-10-14',
        reason: 'policy',
        decided: '2026-12-29',
        note: 'Asked for: "this"'
      },
      {
        change: 'quote/units@2026-10-01',
        reason: 'research',
        decided: '2026-12-29',
        findings: ['r3-01']
      }
    ])
    expect(fs.readFileSync(path.join(dir, 'reasons.yaml'), 'utf8')).toMatch(
      /^# Kept\n/
    )
  })
})

test.describe('suggested reasons', () => {
  const change = (id, date) => ({
    page: { id, title: id },
    change: {
      id: `quote/${id}@${date}`,
      date,
      kind: 'words',
      subjects: ['Update']
    },
    before: 'Pay the levy',
    after: 'Pay the levy when you start building'
  })
  const early = change('units', '2026-10-01')
  const late = change('email', '2026-10-20')
  const rounds = [
    {
      id: 'r3',
      name: 'Round 3',
      from: '2026-10-14',
      findings: [{ id: 'r3-01', finding: 'Made up: when to pay' }]
    }
  ]

  test('cannot credit research that had not happened or does not exist', () => {
    const answer = (item, findings) => ({
      change: item.change.id,
      reason: 'research',
      findings,
      summary: 'Said when to pay',
      sure: true
    })
    const kept = verify(
      [
        answer(early, ['r3-01']),
        answer(late, ['r3-01', 'r9-99']),
        { ...answer(late, ['r3-01']), change: 'quote/nowhere@2026-10-20' }
      ],
      [early, late],
      rounds
    )
    expect(Object.keys(kept)).toHaveLength(2)
    expect(kept[early.change.id]).toMatchObject({
      reason: 'unknown',
      sure: false
    })
    expect(kept[late.change.id]).toMatchObject({
      reason: 'research',
      findings: ['r3-01']
    })
  })

  test('are asked for with the words that changed', () => {
    const prompt = buildPrompt([early], [])
    expect(prompt).toContain('{+ when you start building+}')
    expect(prompt).toContain('Do not use the reason research')
    const long = 'word '.repeat(500)
    expect(shortDiff(`${long}old`, `${long}new`).length).toBeLessThan(200)
  })
})
