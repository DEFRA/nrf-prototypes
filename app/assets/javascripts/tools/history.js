// Design history (/tools/history): the journey's screens on any day, what
// changed and why. Data and saving: app/routes/design-history.js
;(function () {
  const DAY = 24 * 60 * 60 * 1000
  const PLAY_MS = 1800
  const LOADS_AT_ONCE = 4
  const KINDS = {
    new: 'New page',
    words: 'Words changed',
    flow: 'Leads somewhere else',
    layout: 'Layout changed',
    removed: 'Removed'
  }
  // The question the timeline answers: did research cause this?
  const GROUPS = [
    { id: 'research', name: 'User research', colour: 'var(--research)' },
    { id: 'other', name: 'Another reason', colour: 'var(--other)' },
    { id: 'unknown', name: 'Not known', colour: 'var(--unknown)' }
  ]

  const $ = (id) => document.getElementById(id)
  let data = JSON.parse($('history-data').textContent)
  let family = null
  let days = []
  let first = 0
  let day = 0
  let only = null
  let playing = null
  let open = null

  // --- Small helpers

  function el(tag, attributes, ...children) {
    const node = document.createElement(tag)
    for (const [name, value] of Object.entries(attributes || {})) {
      if (name.startsWith('on')) {
        node.addEventListener(name.slice(2), value)
      } else if (value === true) {
        node.setAttribute(name, '')
      } else if (value !== false && value !== null && value !== undefined) {
        node.setAttribute(name, value)
      }
    }
    node.append(...children.flat().filter((child) => child || child === 0))
    return node
  }
  function svg(tag, attributes, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, value)
    }
    if (text) {
      node.textContent = text
    }
    return node
  }
  const toDay = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY)
  const toDate = (number) => new Date(number * DAY).toISOString().slice(0, 10)
  const say = (date, options) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
      ...options
    })
  const groupOf = ({ reason }) =>
    reason === 'research' || reason === 'unknown' ? reason : 'other'
  const colourOf = (change) =>
    GROUPS.find(({ id }) => id === groupOf(change)).colour
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
  // A page's first version needs no reason, unless someone gives it one
  const needsWhy = (change) => !change.first || change.state === 'given'
  const whyText = (change) =>
    !needsWhy(change)
      ? 'First version'
      : change.state === 'suggested'
        ? `${change.label}, suggested`
        : change.label

  const changeOn = (page, number) =>
    page.changes.filter(({ date }) => toDay(date) <= number).pop()
  const familyRounds = () =>
    data.rounds.filter(({ id }) => family.rounds.includes(id))

  function remember() {
    const hash = new URLSearchParams({ journey: family.id, day: toDate(day) })
    if (!$('findings-view').hidden) {
      hash.set('view', 'findings')
    }
    if (open) {
      hash.set('change', open.change.id)
    }
    history.replaceState(null, '', `#${hash}`)
  }

  // --- Loading old pages a few at a time, so dragging stays smooth

  const waiting = new Set()
  let loading = 0
  function pump() {
    for (const card of waiting) {
      if (loading >= LOADS_AT_ONCE) {
        return
      }
      waiting.delete(card)
      load(card)
    }
  }
  function load(card) {
    const id = card.wanted
    const frame = card.querySelector('.card__frame')
    if (!id || card.showing === id) {
      return
    }
    card.showing = id
    loading++
    const iframe = el('iframe', {
      src: `/tools/history/page?_id=${encodeURIComponent(id)}`,
      tabindex: '-1',
      title: '',
      'aria-hidden': 'true'
    })
    let finished = false
    const done = () => {
      if (finished) {
        return
      }
      finished = true
      loading--
      iframe.classList.add('is-in')
      const older = [...frame.children].filter((child) => child !== iframe)
      setTimeout(() => older.forEach((child) => child.remove()), 500)
      if (card.wanted !== id && card.isConnected) {
        waiting.add(card)
      }
      pump()
    }
    iframe.addEventListener('load', done)
    setTimeout(done, 8000)
    frame.append(iframe)
  }
  const near = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        target.near = isIntersecting
        if (isIntersecting) {
          waiting.add(target)
        } else {
          waiting.delete(target)
        }
      }
      pump()
    },
    { rootMargin: '300px' }
  )

  // --- The timeline

  const HEIGHT = 118
  const BASE = 100
  let x = () => 0

  function drawChart() {
    const chart = $('chart')
    const width = chart.clientWidth
    const last = days[1]
    x = (number) => ((number - first) / Math.max(1, last - first)) * width
    const perDay = new Map()
    for (const page of family.pages) {
      for (const change of page.changes.filter(needsWhy)) {
        const number = toDay(change.date)
        const counts = perDay.get(number) || {
          research: 0,
          other: 0,
          unknown: 0
        }
        counts[groupOf(change)]++
        perDay.set(number, counts)
      }
    }
    const total = (counts) => counts.research + counts.other + counts.unknown
    const most = Math.max(...[...perDay.values()].map(total))
    // Square root, so a day with one change still shows beside one with 40
    const tall = (count) => Math.sqrt(count / most) * 62
    const slot = width / Math.max(1, last - first)
    const bar = Math.max(3, Math.min(12, slot - 2))
    const drawing = svg('svg', { role: 'img' })
    drawing.setAttribute(
      'aria-label',
      `Changes to ${family.name} by day, ${perDay.size} days with changes`
    )
    drawing.append(
      svg('line', { x1: 0, x2: width, y1: BASE, y2: BASE, stroke: '#38424f' })
    )
    for (let number = first; number <= last; number++) {
      const date = toDate(number)
      if (date.endsWith('-01')) {
        drawing.append(
          svg(
            'text',
            { x: x(number), y: HEIGHT - 3 },
            say(date, { day: undefined, month: 'short' })
          )
        )
      }
    }
    for (const [number, counts] of perDay) {
      const group = svg('g', { 'data-day': number })
      const height = tall(total(counts))
      let y = BASE
      for (const { id, colour } of GROUPS) {
        const part = (counts[id] / total(counts)) * height
        if (part) {
          group.append(
            svg('rect', {
              x: x(number) - bar / 2,
              y: y - part,
              width: bar,
              height: Math.max(1, part - 1),
              rx: 1,
              style: `fill: ${colour}`
            })
          )
          y -= part
        }
      }
      const target = svg('rect', {
        x: x(number) - Math.max(bar, slot) / 2,
        y: 20,
        width: Math.max(bar, slot),
        height: BASE - 20,
        fill: 'transparent',
        style: 'cursor: pointer'
      })
      target.addEventListener('click', () => goTo(number))
      target.addEventListener('pointermove', (event) => {
        const tip = $('tip')
        tip.textContent = `${say(toDate(number))}: ${GROUPS.filter(
          ({ id }) => counts[id]
        )
          .map(({ id, name }) => `${name.toLowerCase()} ${counts[id]}`)
          .join(', ')}`
        tip.hidden = false
        tip.style.left = `${Math.min(event.clientX + 12, innerWidth - 290)}px`
        tip.style.top = `${event.clientY + 14}px`
      })
      target.addEventListener('pointerleave', () => {
        $('tip').hidden = true
      })
      group.append(target)
      drawing.append(group)
    }
    for (const round of familyRounds()) {
      const number = toDay(round.from)
      if (number > last) {
        continue
      }
      const group = svg('g', { class: 'round' })
      const atEnd = x(number) > width - 130
      group.append(
        svg('line', { x1: x(number), x2: x(number), y1: 18, y2: BASE }),
        svg(
          'text',
          {
            x: x(number) + (atEnd ? 4 : -2),
            y: 12,
            'text-anchor': atEnd ? 'end' : 'start'
          },
          round.name
        )
      )
      drawing.append(group)
    }
    drawing.append(
      svg('line', { class: 'playhead', id: 'playhead', y1: 18, y2: BASE + 4 })
    )
    chart.replaceChildren(drawing)
    movePlayhead()
  }

  function movePlayhead() {
    const line = $('playhead')
    line.setAttribute('x1', x(day))
    line.setAttribute('x2', x(day))
    document.querySelectorAll('#chart [data-day]').forEach((group) => {
      group.classList.toggle('later', Number(group.dataset.day) > day)
    })
  }

  // --- The wall

  function makeWall() {
    const cards = family.pages.map((page) => {
      const card = el(
        'button',
        {
          type: 'button',
          class: 'card',
          onclick: () => closeUp(page, changeOn(page, day))
        },
        el('span', { class: 'card__frame' }),
        el('span', { class: 'card__title' }, page.title),
        el('span', { class: 'card__why' })
      )
      card.page = page
      card.hidden = true
      near.observe(card)
      return card
    })
    near.disconnect()
    waiting.clear()
    $('wall').replaceChildren(...cards)
    cards.forEach((card) => near.observe(card))
  }

  function showDay() {
    let there = 0
    const today = []
    for (const card of $('wall').children) {
      const change = changeOn(card.page, day)
      const isToday = Boolean(change) && toDay(change.date) === day
      if (isToday) {
        today.push(change)
      }
      card.hidden = !change || !change.shown
      if (card.hidden) {
        card.wanted = null
        continue
      }
      there++
      card.style.setProperty('--c', colourOf(change))
      card.classList.toggle('card--now', isToday)
      card.classList.toggle(
        'card--dim',
        Boolean(only) && (!needsWhy(change) || groupOf(change) !== only)
      )
      card.querySelector('.card__why').replaceChildren(
        el('span', {
          class: `swatch ${change.state === 'suggested' ? 'swatch--suggested' : ''}`
        }),
        `${needsWhy(change) ? KINDS[change.kind] : 'Built'} ${say(change.date, { month: 'short' })}. ${whyText(change)}`
      )
      if (card.wanted !== change.id) {
        card.wanted = change.id
        if (card.near) {
          waiting.add(card)
        }
      }
    }
    pump()
    $('scrub').value = day
    $('scrub').setAttribute('aria-valuetext', say(toDate(day)))
    $('date').textContent = say(toDate(day), { year: 'numeric' })
    const round = familyRounds().find(({ from }) => toDay(from) === day)
    const removed = today.filter(({ kind }) => kind === 'removed').length
    $('what').textContent = [
      round && `${round.name} began`,
      today.length &&
        `${plural(today.length, 'page')} ${today.every(({ first }) => first) ? 'built' : 'changed'}`,
      removed && `${removed} removed`,
      !round && !today.length && plural(there, 'page')
    ]
      .filter(Boolean)
      .join(', ')
    $('empty').hidden = there > 0
    $('empty').textContent =
      'There is nothing to show this early. The copy moved into plain files in September 2026, and the history starts there.'
    const stops = stopDays()
    $('back').disabled = !stops.some((number) => number < day)
    $('on').disabled = !stops.some((number) => number > day)
    movePlayhead()
    remember()
  }

  // The days worth stopping at: something changed, or a round began
  function stopDays() {
    const stops = new Set(
      familyRounds()
        .map(({ from }) => toDay(from))
        .filter((number) => number <= days[1])
    )
    for (const page of family.pages) {
      for (const change of page.changes) {
        if (!only || (needsWhy(change) && groupOf(change) === only)) {
          stops.add(toDay(change.date))
        }
      }
    }
    return [...stops].sort((a, b) => a - b)
  }
  function goTo(number) {
    day = Math.min(days[1], Math.max(days[0], number))
    showDay()
  }
  const step = (way) => {
    const stops = stopDays()
    const next =
      way > 0
        ? stops.find((number) => number > day)
        : stops.filter((number) => number < day).pop()
    if (next === undefined) {
      return false
    }
    goTo(next)
    return true
  }
  function stop() {
    clearInterval(playing)
    playing = null
    $('play').textContent = 'Play'
  }
  function play() {
    if (playing) {
      return stop()
    }
    if (!stopDays().some((number) => number > day)) {
      goTo(days[0])
    }
    $('play').textContent = 'Pause'
    playing = setInterval(() => step(1) || stop(), PLAY_MS)
  }

  function drawLegend() {
    const counts = { research: 0, other: 0, unknown: 0 }
    let given = 0
    let all = 0
    for (const page of family.pages) {
      for (const change of page.changes.filter(needsWhy)) {
        counts[groupOf(change)]++
        all++
        given += change.state === 'given' ? 1 : 0
      }
    }
    $('legend').replaceChildren(
      ...GROUPS.map(({ id, name, colour }) =>
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(only === id),
            onclick: () => {
              only = only === id ? null : id
              drawLegend()
              showDay()
            }
          },
          el('span', { class: 'swatch', style: `--c: ${colour}` }),
          `${name} (${counts[id]})`
        )
      ),
      el(
        'span',
        { class: 'note' },
        `${given} of ${all} confirmed by a person. An outlined square is a suggestion from Claude.`
      )
    )
  }

  // --- One change up close

  async function closeUp(page, change) {
    stop()
    open = { page, change }
    const dialog = $('close-up')
    if (!dialog.open) {
      dialog.showModal()
    }
    $('close-up-stage').replaceChildren(
      change.shown
        ? el('iframe', {
            src: `/tools/history/page?_id=${encodeURIComponent(change.id)}`,
            title: `${page.title}, ${say(change.date)}`,
            onload: (event) => {
              // Escape closes even after a click in the old page
              event.target.contentWindow.addEventListener('keydown', (key) => {
                if (key.key === 'Escape') {
                  $('close-up').close()
                }
              })
            }
          })
        : el('p', { class: 'close-up__gone' }, 'The page was removed.')
    )
    drawPanel(null)
    remember()
    const answer = await fetch(
      `/tools/history/change?_id=${encodeURIComponent(change.id)}`
    )
    const detail = answer.ok ? await answer.json() : null
    if (open && open.change.id === change.id) {
      drawPanel(detail)
    }
  }

  function drawDiff(parts) {
    if (!parts.some(({ type }) => type !== 'same')) {
      return null
    }
    return el(
      'div',
      { class: 'diff', tabindex: '0', role: 'group', 'aria-label': 'Words' },
      parts.map(({ type, text }, i) => {
        if (type === 'removed') {
          return el('del', {}, text)
        }
        if (type === 'added') {
          return el('ins', {}, text)
        }
        if (text.length < 260) {
          return text
        }
        return [
          i ? text.slice(0, 110) : '',
          el('span', { class: 'gap' }, ' … '),
          i < parts.length - 1 ? text.slice(-110) : ''
        ]
      })
    )
  }

  function drawPanel(detail) {
    const { page, change } = open
    const at = page.changes.indexOf(change)
    const move = (to) => closeUp(page, page.changes[to])
    // Redrawing the panel must not lose the keyboard's place in it
    const panel = $('close-up-panel')
    const focused = panel.contains(document.activeElement)
      ? document.activeElement.textContent
      : null
    const sameWords = detail && detail.diff.length && change.kind === 'new'
    $('close-up-panel').replaceChildren(
      el(
        'div',
        { class: 'close-up__bar' },
        el(
          'button',
          { type: 'button', disabled: at === 0, onclick: () => move(at - 1) },
          'Earlier'
        ),
        el(
          'button',
          {
            type: 'button',
            disabled: at === page.changes.length - 1,
            onclick: () => move(at + 1)
          },
          'Later'
        ),
        el(
          'button',
          { type: 'button', onclick: () => $('close-up').close() },
          'Close'
        )
      ),
      el('h2', { id: 'close-up-title' }, page.title),
      el(
        'p',
        { class: 'meta' },
        `${KINDS[change.kind]}, ${say(change.date, { year: 'numeric' })}. Change ${at + 1} of ${page.changes.length}`
      ),
      el(
        'ol',
        { class: 'dots' },
        page.changes.map((each, i) =>
          el(
            'li',
            {},
            el('button', {
              type: 'button',
              class: each.state === 'given' ? 'is-given' : '',
              style: `--c: ${colourOf(each)}`,
              'aria-current': i === at ? 'true' : null,
              'aria-label': `${say(each.date)}, ${KINDS[each.kind]}, ${whyText(each)}`,
              title: `${say(each.date)}: ${whyText(each)}`,
              onclick: () => move(i)
            })
          )
        )
      ),
      el('h3', {}, 'Why'),
      reasonForm(change),
      ...(detail
        ? [
            detail.routes &&
              el(
                'p',
                {},
                `Used to lead to ${detail.routes.from.join(', ') || 'nothing'}. Now leads to ${detail.routes.to.join(', ') || 'nothing'}.`
              ),
            detail.diff.length &&
              !sameWords &&
              el('h3', {}, 'The words that changed'),
            !sameWords && drawDiff(detail.diff),
            el('h3', {}, `Commit messages, ${detail.authors.join(' and ')}`),
            el(
              'ul',
              {},
              detail.subjects.map((subject) => el('li', {}, subject))
            )
          ].filter(Boolean)
        : [])
    )
    if (focused !== null) {
      const same = [...panel.querySelectorAll('.close-up__bar button')].find(
        (button) => button.textContent === focused && !button.disabled
      )
      ;(same || panel).focus()
    }
  }

  function reasonForm(change) {
    const possible = data.rounds
      .filter(({ from }) => from <= change.date)
      .reverse()
      .flatMap((round) =>
        round.findings.map((finding) => ({ ...finding, round: round.name }))
      )
      .sort(
        (a, b) =>
          change.findings.includes(b.id) - change.findings.includes(a.id)
      )
    const picks = el(
      'fieldset',
      { hidden: change.reason !== 'research' },
      el('legend', {}, 'Which finding?'),
      possible.length
        ? el(
            'div',
            { class: 'pick' },
            possible.map((finding) =>
              el(
                'label',
                { class: 'choice' },
                el('input', {
                  type: 'checkbox',
                  name: '_findings',
                  value: finding.id,
                  checked: change.findings.includes(finding.id)
                }),
                el(
                  'span',
                  {},
                  finding.finding,
                  el('small', {}, `${finding.round}, ${finding.id}`)
                )
              )
            )
          )
        : el(
            'p',
            { class: 'hint' },
            'No findings have been imported from before this change.'
          )
    )
    const error = el('p', { class: 'error', role: 'alert', hidden: true })
    const save = async (body) => {
      const answer = await fetch('/tools/history/reason', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _change: change.id, ...body })
      })
      const result = await answer.json()
      if (!answer.ok) {
        error.textContent = result.error
        error.hidden = false
        return
      }
      refresh(result, change.id)
    }
    const form = el(
      'form',
      {
        onsubmit: (event) => {
          event.preventDefault()
          const fields = new FormData(form)
          save({
            _reason: fields.get('_reason'),
            _findings: fields.getAll('_findings'),
            _note: fields.get('_note')
          })
        }
      },
      change.state === 'suggested' &&
        el(
          'div',
          { class: 'suggestion', style: `--c: ${colourOf(change)}` },
          el('p', {}, `Claude suggests ${change.label.toLowerCase()}.`),
          el(
            'p',
            {},
            change.sure
              ? 'Confirm it, or pick another reason.'
              : 'It is not sure. Confirm it, or pick another reason.'
          )
        ),
      error,
      el(
        'fieldset',
        {},
        el('legend', {}, 'What led to this change?'),
        Object.entries(data.reasons).map(([id, label]) =>
          el(
            'label',
            { class: 'choice' },
            el('input', {
              type: 'radio',
              name: '_reason',
              value: id,
              checked: change.reason === id,
              onchange: () => {
                picks.hidden = id !== 'research'
              }
            }),
            label
          )
        )
      ),
      picks,
      el(
        'label',
        { class: 'label' },
        'What changed',
        el(
          'span',
          { class: 'hint', style: 'font-weight: 400' },
          'This is saved in the public repository. Do not include anything about participants.'
        ),
        el('textarea', { name: '_note', maxlength: '300' }, change.note)
      ),
      el(
        'div',
        { class: 'time__buttons' },
        el(
          'button',
          { type: 'submit', class: 'save' },
          change.state === 'suggested' ? 'Confirm' : 'Save'
        ),
        change.state === 'given' &&
          el(
            'button',
            { type: 'button', onclick: () => save({ _reason: 'none' }) },
            'Take this back'
          )
      )
    )
    return form
  }

  // New data after a reason is saved, keeping the place
  function refresh(next, changeId) {
    data = next
    family = data.families.find(({ id }) => id === family.id)
    const byKey = new Map(family.pages.map((page) => [page.key, page]))
    for (const card of $('wall').children) {
      card.page = byKey.get(card.page.key)
    }
    drawChart()
    drawLegend()
    drawFindings()
    showDay()
    for (const page of family.pages) {
      const change = page.changes.find(({ id }) => id === changeId)
      if (change) {
        return closeUp(page, change)
      }
    }
  }

  // --- Findings, and what was done about each

  function drawFindings() {
    const rounds = familyRounds()
    $('findings-view').replaceChildren(
      ...rounds.flatMap((round) => {
        const answered = round.findings.filter(({ changes }) => changes.length)
        const isAhead =
          toDay(round.from) > toDay(new Date().toISOString().slice(0, 10))
        return [
          el('h2', {}, round.name),
          el(
            'p',
            { class: 'meta' },
            `${say(round.from, { year: 'numeric' })}. ${
              round.findings.length
                ? `${plural(round.findings.length, 'finding')}, ${round.findings.length - answered.length} with no change linked.`
                : isAhead
                  ? 'Still to come.'
                  : 'No findings imported on this machine.'
            }`
          ),
          ...round.findings.map((finding) =>
            el(
              'article',
              { class: 'finding' },
              el(
                'div',
                {},
                el('h3', {}, finding.finding),
                el('p', {}, finding.evidence || ''),
                el(
                  'p',
                  {},
                  [finding.id, finding.theme, finding.severity]
                    .filter(Boolean)
                    .join(', ')
                )
              ),
              finding.changes.length
                ? el(
                    'ul',
                    {},
                    finding.changes.map((link) =>
                      el(
                        'li',
                        {},
                        el(
                          'button',
                          {
                            type: 'button',
                            onclick: () => openChange(link.change)
                          },
                          el('span', {
                            class: `swatch ${link.state === 'given' ? '' : 'swatch--suggested'}`,
                            style: '--c: var(--research)'
                          }),
                          `${link.title}, ${say(link.date, { month: 'short' })}${link.state === 'given' ? '' : ' (suggested)'}`
                        )
                      )
                    )
                  )
                : el('p', { class: 'none' }, 'No change linked')
            )
          )
        ]
      })
    )
  }

  // A change may belong to another journey than the one showing
  function openChange(id) {
    const has = (each) =>
      each.pages.some((page) => page.changes.some((change) => change.id === id))
    if (!has(family)) {
      const other = data.families.find(has)
      if (!other) {
        return
      }
      pickFamily(other.id)
    }
    for (const page of family.pages) {
      const change = page.changes.find((each) => each.id === id)
      if (change) {
        goTo(toDay(change.date))
        return closeUp(page, change)
      }
    }
  }

  // --- Setting up

  function pickView(view) {
    stop()
    $('pages-view').hidden = view !== 'pages'
    $('findings-view').hidden = view !== 'findings'
    document.querySelectorAll('#views button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.view === view))
    })
    if (view === 'pages') {
      drawChart()
    }
    remember()
  }

  function pickFamily(id, date) {
    stop()
    family = data.families.find((each) => each.id === id) || data.families[0]
    for (const button of $('families').children) {
      button.setAttribute(
        'aria-current',
        String(button.dataset.family === family.id)
      )
    }
    const today = toDay(new Date().toISOString().slice(0, 10))
    const changed = family.pages.flatMap((page) =>
      page.changes.map((change) => toDay(change.date))
    )
    const past = familyRounds()
      .map(({ from }) => toDay(from))
      .filter((number) => number <= today)
    days = [Math.min(...changed, ...past), Math.max(...changed, ...past)]
    first = days[0]
    $('scrub').min = days[0]
    $('scrub').max = days[1]
    const ahead = familyRounds().find(({ from }) => toDay(from) > today)
    $('upcoming').textContent = ahead
      ? `Next: ${ahead.name}, ${say(ahead.from)}`
      : ''
    day = days[1]
    const asked = date && toDay(date)
    if (asked >= days[0] && asked <= days[1]) {
      day = asked
    }
    makeWall()
    drawChart()
    drawLegend()
    drawFindings()
    showDay()
  }

  $('families').append(
    ...data.families.map(({ id, name }) =>
      el(
        'button',
        { type: 'button', 'data-family': id, onclick: () => pickFamily(id) },
        name
      )
    )
  )
  document.querySelectorAll('#views button').forEach((button) => {
    button.addEventListener('click', () => pickView(button.dataset.view))
  })
  $('scrub').addEventListener('input', (event) => {
    stop()
    goTo(Number(event.target.value))
  })
  $('back').addEventListener('click', () => step(-1))
  $('on').addEventListener('click', () => step(1))
  $('play').addEventListener('click', play)
  $('close-up').addEventListener('close', () => {
    open = null
    $('close-up-stage').replaceChildren()
    remember()
  })
  addEventListener('resize', () => $('pages-view').hidden || drawChart())

  const start = new URLSearchParams(location.hash.slice(1))
  pickFamily(start.get('journey'), start.get('day'))
  if (start.get('view') === 'findings') {
    pickView('findings')
  }
  if (start.get('change')) {
    openChange(start.get('change'))
  }
})()
