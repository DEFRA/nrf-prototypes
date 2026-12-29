const { test, expect } = require('@playwright/test')
const { git } = require('../../app/lib/journey-engine/history')
const {
  readHistory,
  readBlobs,
  wordsOf,
  classify,
  routesOf
} = require('../../app/lib/design-history/git-history')

/**
 * Design history: the story of each page, read from git. The stories
 * themselves need the whole history, which a shallow checkout (the Test
 * workflow's) does not have.
 */

const families = new Map([
  ['quote-1', { family: 'quote', version: 1 }],
  ['quote-2', { family: 'quote', version: 2 }]
])

test.describe('design history', () => {
  test('knows a page, a flow and a template by their paths', () => {
    expect(classify('content/quote-2/pages/units.md', families)).toMatchObject({
      kind: 'copy',
      family: 'quote',
      id: 'units'
    })
    expect(
      classify('content/shared/one-login/start.md', families)
    ).toMatchObject({ family: 'shared', id: 'one-login/start' })
    expect(classify('content/quote-1/journey.yaml', families).kind).toBe('flow')
    expect(classify('app/views/quote-1/map.html', families).kind).toBe(
      'template'
    )
    for (const other of [
      'content/README.md',
      'content/2i/decisions.yaml',
      'app/views/quote-1/_part.html',
      'app/views/index.html'
    ]) {
      expect(classify(other, families), other).toBeNull()
    }
  })

  test('sees where a page leads, whichever version it leads to', () => {
    const flow = (version) => `pages:
  - id: units
    next:
      - when: { key: units, gt: 5 }
        goto: /${version}/capacity
      - goto: email
  - id: email
    next: done
`
    const routes = routesOf(flow('quote-1'), families)
    expect(routes.get('units')).toEqual(['/quote/capacity', 'email'])
    expect(routes.get('email')).toEqual(['done'])
    expect(routesOf(flow('quote-2'), families)).toEqual(routes)
    expect(routesOf('pages: [', families).size).toBe(0)
  })

  test("tells each page's story up to how it is now", () => {
    test.skip(
      git(['rev-parse', '--is-shallow-repository']) !== 'false',
      'needs the whole git history'
    )
    const { pages, versions } = readHistory()
    const ids = pages.flatMap((page) => page.changes.map(({ id }) => id))
    expect(new Set(ids).size).toBe(ids.length)

    const all = readBlobs(
      pages.flatMap(({ changes }) =>
        changes.flatMap(({ before, after }) => [before, after])
      )
    )
    const words = (blob) => (blob ? wordsOf(all.get(blob)) : [])

    for (const page of pages) {
      const { changes } = page
      expect(changes[0].kind, page.key).toBe('new')
      const dates = changes.map((change) => change.date)
      expect(dates, page.key).toEqual([...dates].sort())
      // Each change starts from the words the last one ended on
      changes.slice(1).forEach((change, i) => {
        expect(words(change.before), change.id).toEqual(words(changes[i].after))
      })
      if (page.removed) {
        continue
      }
      const file =
        page.folder === 'shared'
          ? `content/shared/${page.id}.md`
          : `content/${page.folder}/${page.isPartial ? '' : 'pages/'}${page.id}.md`
      const now = git(['rev-parse', `HEAD:${file}`])
      const { after } = changes[changes.length - 1]
      const texts = readBlobs([now, after])
      expect(wordsOf(texts.get(after)), page.key).toEqual(
        wordsOf(texts.get(now))
      )
    }

    // Copying a journey into a new version folder does not restart it
    const copied = versions.filter(
      (version, i) =>
        versions.findIndex(({ family }) => family === version.family) !== i
    )
    for (const { family, date } of copied) {
      expect(
        pages.some(
          (page) => page.family === family && page.changes[0].date < date
        )
      ).toBe(true)
    }
  })
})
