#!/usr/bin/env node

/**
 * Draws a content-driven journey on a Mural board, inside a free-form area
 * so it moves as one: a screenshot of each page, joined by orthogonal arrows
 * worded with the answer that takes each route.
 *
 * Usage (with `npm run dev` running and after signing in at
 * http://localhost:3000/mural/sign-in):
 *   node scripts/mural-flow.js <mural board URL> <journey> [--happy | --path a,b,c | --top a,b,c] [--dry-run]
 *
 * By default it draws every route: the happy path along the top row and the
 * other routes in the rows below, each in line with the step it leaves from.
 * Change links, the way back to the summary and links back to the start are
 * left out. --top names the pages of the top row, for a journey whose main
 * route is not its unconditional next pages (one that goes round a
 * dashboard). --happy draws only the happy path (each page's unconditional
 * next page) in one row; --path names the pages of that row instead.
 *
 * Screens and wording come from the running prototype and content/, so
 * redraw after a change. Running it again for the same board, journey and
 * kind of drawing replaces the last one, wherever its area has been moved
 * to (the widget ids are kept in .tmp/mural-flows/), with the same --top
 * unless given another. When only the words on some pages have changed,
 * --screens a,b swaps those screens on the last drawing for new
 * screenshots, leaving the rest of it (and anything added to it) as it
 * is; a page added, removed or rerouted needs a redraw. PROTOTYPE_URL picks
 * another instance, such as one without the production map services when
 * they are not running (the map would show their error).
 */

require('dotenv').config({ quiet: true })
const fs = require('fs')
const path = require('path')
const mural = require('../app/lib/mural/client')
const engine = require('../app/lib/journey-engine')

const PROTOTYPE =
  process.env.PROTOTYPE_URL || `http://localhost:${process.env.PORT || 3000}`
const STATE_DIR = path.join(__dirname, '../.tmp/mural-flows')

// Geometry, in Mural px. Each gap between columns holds an arrow's label
// and then the vertical lanes the arrows turn in
const SCREEN_WIDTH = 480
const COLUMN_GAP = 520
const ROW_GAP = 420
const PADDING = 200
const TITLE_SPACE = 260
const EXIT_TOP = 140
const EXIT_STEP = 110
const LABEL_WIDTH = 200
const LABEL_FONT_SIZE = 16
const LANE_START = 240
const LANE_STEP = 24
const EXTERNAL_HEIGHT = 160
// Clear of whatever else is on the board
const MARGIN = 600

// How a condition reads on an arrow when the answer is not one of a
// question's options (those read as the option's own label)
const CONDITION_WORDING = {
  'redlineBoundaryPolygon.intersectingExcludedAreas': {
    truthy: 'In an excluded area'
  },
  'redlineBoundaryPolygon.intersections.nutrient': { falsy: 'Not in an EDP' }
}
const COUNT_NOUNS = { residentialBuildingCount: 'units' }
// The arrow taken when none of a page's conditions apply, where those
// conditions are not one question's options
const OTHERWISE_WORDING = {
  map: 'In an EDP with capacity',
  'file-preview': 'In an EDP with capacity'
}

let ANSWER_LABELS = engine.answerLabels()

// The options of the journey's hand-written (custom) pages too, which the
// engine does not count as questions
function addCustomOptions(journey) {
  const labels = { ...ANSWER_LABELS }
  for (const page of journey.pages) {
    const options = page.type === 'custom' && page.content.options
    if (page.sessionKey && options && options.length) {
      labels[page.sessionKey] = Object.fromEntries(
        options.map((option) => [String(option.value), option.label])
      )
    }
  }
  ANSWER_LABELS = labels
}

// ── Wording ──────────────────────────────────────────────────────────────────

function orList(items) {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}

function sentenceCase(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// The stored values of a question's options that meet a condition, or null
// when the condition is not about which option was chosen
function chosenValues(when, options) {
  const all = Object.keys(options)
  if ('equals' in when) {
    return [String(when.equals)]
  }
  if (when.in) {
    return when.in.map(String)
  }
  // Checkboxes: any of these ticked
  if (when.includes) {
    return [].concat(when.includes).map(String)
  }
  if (when.notIn) {
    return all.filter((value) => !when.notIn.map(String).includes(value))
  }
  if ('notEquals' in when) {
    return all.filter((value) => value !== String(when.notEquals))
  }
  if (when.truthy && 'true' in options) {
    return ['true']
  }
  if (when.falsy && 'false' in options) {
    return ['false']
  }
  return null
}

function countWording(when, noun) {
  const n = (value) => Number(value).toLocaleString('en-GB')
  const parts = []
  if (when.gt !== undefined) {
    parts.push(`more than ${n(when.gt)}`)
  }
  if (when.gte !== undefined) {
    parts.push(`${n(when.gte)} or more`)
  }
  if (when.lt !== undefined) {
    parts.push(`fewer than ${n(when.lt)}`)
  }
  if (when.lte !== undefined) {
    parts.push(`${n(when.lte)} or fewer`)
  }
  if (when.between) {
    parts.push(`${n(when.between[0])} to ${n(when.between[1])}`)
  }
  return parts.length ? sentenceCase(`${parts.join(' and ')} ${noun}`) : null
}

function conditionWording(when) {
  const options = when.key && ANSWER_LABELS[when.key]
  const values = options && chosenValues(when, options)
  if (values) {
    return orList(values.map((value) => options[value]))
  }
  const operator = Object.keys(when).find((key) => key !== 'key')
  const worded = (CONDITION_WORDING[when.key] || {})[operator]
  if (worded) {
    return worded
  }
  if (COUNT_NOUNS[when.key]) {
    return countWording(when, COUNT_NOUNS[when.key])
  }
  return engine.describeCondition(when)
}

// The default route's wording: the options none of the conditions chose,
// when they are all about one question; otherwise as OTHERWISE_WORDING says
function otherwiseWording(page, conditions) {
  const keys = new Set(conditions.map((when) => when.key))
  const options = keys.size === 1 && ANSWER_LABELS[[...keys][0]]
  if (options) {
    const chosen = conditions.flatMap(
      (when) => chosenValues(when, options) || []
    )
    const rest = Object.keys(options).filter((v) => !chosen.includes(v))
    if (conditions.every((when) => when.includes)) {
      const labels = chosen.map((value) => options[value])
      return labels.length === 2
        ? `Neither ${labels[0]} nor ${labels[1]}`
        : `None of ${orList(labels)}`
    }
    if (rest.length) {
      return orList(rest.map((value) => options[value]))
    }
  }
  return OTHERWISE_WORDING[page.id] || 'Otherwise'
}

// ── The journey as a graph ───────────────────────────────────────────────────

// Every route between two pages, worded. Rules about coming from the summary
// (Change links and the way back) are left out
function journeyEdges(journey) {
  const edges = new Map()
  const add = (from, to, label, { link = false, isDefault = false } = {}) => {
    const key = `${from}>${to}`
    const edge = edges.get(key) || { from, to, labels: [], link, isDefault }
    if (label && !edge.labels.includes(label)) {
      edge.labels.push(label)
    }
    edge.isDefault = edge.isDefault || isDefault
    edges.set(key, edge)
  }

  for (const page of journey.pages) {
    const rules = (
      typeof page.next === 'string' ? [{ goto: page.next }] : page.next || []
    ).filter(
      (rule) =>
        rule.goto &&
        !rule.goto.startsWith('$') &&
        !(rule.when && String(rule.when.key).startsWith('$'))
    )
    const conditions = rules.filter((rule) => rule.when).map((r) => r.when)
    for (const rule of rules) {
      const label = rule.when
        ? conditionWording(rule.when)
        : conditions.length
          ? otherwiseWording(page, conditions)
          : null
      add(page.id, rule.goto, label, { isDefault: !rule.when })
    }
  }

  // Links on the page (Delete), but not the user research aids in the
  // footer, except a confirmation page's link to the email it says was sent
  for (const edge of engine.getEdges(journey)) {
    if (edge.kind !== 'link') {
      continue
    }
    const page = journey.byId.get(edge.fromId)
    const target = journey.byId.get(edge.toId)
    const research = ((page && page.research) || []).some(
      (aid) => aid.href.split('?')[0].split('/').pop() === edge.toId
    )
    const emailSent =
      page &&
      page.type === 'confirmation' &&
      target &&
      target.layout === 'email'
    if (emailSent) {
      // and the happy path carries on to the email
      add(edge.fromId, edge.toId, 'Email sent', { link: true, isDefault: true })
    } else if (!research) {
      add(edge.fromId, edge.toId, edge.label === 'link' ? null : edge.label, {
        link: true
      })
    }
  }

  // Two conditions leading to the same page read as one label
  return [...edges.values()].map((edge) => ({
    ...edge,
    label:
      edge.labels
        .map((text, i) =>
          i ? text.charAt(0).toLowerCase() + text.slice(1) : text
        )
        .join(', or ') || null
  }))
}

function happyPath(journey, edges) {
  const route = [journey.start]
  while (true) {
    const here = route[route.length - 1]
    const next = edges.find((e) => e.from === here && e.isDefault)
    if (!next || route.includes(next.to)) {
      return route
    }
    route.push(next.to)
  }
}

// Columns by the longest route from the start, so every arrow points right;
// rows with the happy path (or the pages named) on top and each other page
// in line with the page it comes from, below the top row, where there is
// room. Pages competing for a column take the rows shortest first, so a tall
// screen does not push the rows under it down
function layOutRoutes(journey, edges, top, sizes) {
  const forward = []
  const order = []
  const state = new Map()
  // Depth first from the start: an edge to a page still being walked closes
  // a loop (a link back to the start page) and is left out
  const visit = (id) => {
    state.set(id, 'open')
    for (const edge of edges.filter((e) => e.from === id)) {
      const seen = state.get(edge.to)
      if (seen === 'open') {
        continue
      }
      forward.push(edge)
      if (!seen) {
        visit(edge.to)
      }
    }
    state.set(id, 'done')
    order.unshift(id)
  }
  visit(journey.start)

  const column = new Map([[journey.start, 0]])
  for (const id of order) {
    for (const edge of forward.filter((e) => e.from === id)) {
      column.set(
        edge.to,
        Math.max(column.get(edge.to) || 0, column.get(id) + 1)
      )
    }
  }

  const row = new Map()
  const taken = new Set()
  const place = (id, r) => {
    row.set(id, r)
    taken.add(`${column.get(id)},${r}`)
  }
  for (const id of top || happyPath(journey, forward)) {
    place(id, 0)
  }
  const byColumn = [...order].sort(
    (a, b) => column.get(a) - column.get(b) || sizes.get(a) - sizes.get(b)
  )
  for (const id of byColumn) {
    if (row.has(id)) {
      continue
    }
    const from = forward
      .filter((e) => e.to === id && row.has(e.from))
      .map((e) => row.get(e.from))
    let r = from.length ? Math.max(1, Math.min(...from)) : 1
    while (taken.has(`${column.get(id)},${r}`)) {
      r++
    }
    place(id, r)
  }

  const nodes = order.map((id) => ({
    id,
    column: column.get(id),
    row: row.get(id)
  }))
  return { nodes, edges: forward }
}

function layOutRow(ids, edges) {
  return {
    nodes: ids.map((id, index) => ({ id, column: index, row: 0 })),
    edges: ids.slice(1).map(
      (to, index) =>
        edges.find((e) => e.from === ids[index] && e.to === to) || {
          from: ids[index],
          to,
          label: null,
          link: false
        }
    )
  }
}

// ── Screens ──────────────────────────────────────────────────────────────────

// Width and height from a JPEG's start-of-frame marker
function jpegSize(buffer) {
  let offset = 2
  while (offset < buffer.length) {
    const marker = buffer[offset + 1]
    const length = buffer.readUInt16BE(offset + 2)
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7)
      }
    }
    offset += 2 + length
  }
  throw new Error('Could not read the size of the screenshot')
}

async function screenshot(journeyId, pageId) {
  const url = `${PROTOTYPE}/tools/journeys/${journeyId}/screens/${pageId}.jpg`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  return { buffer, ...jpegSize(buffer) }
}

// "/nrf-request-to-use-1-1/have-nrl-reference" → that journey's name
function externalName(target) {
  const id = target.split('/')[1]
  try {
    return engine.loadJourney(id).name
  } catch (error) {
    return id
  }
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// ── Mural ────────────────────────────────────────────────────────────────────

function stateFile(muralId, journeyId, kind) {
  return path.join(STATE_DIR, `${muralId}-${journeyId}-${kind}.json`)
}

function readState(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

// New screenshots in place of the last drawing's screens of these pages.
// Mural cannot change an image widget's picture, so each goes in a new one
// in the same place, the arrows on the old one (the board's own too) move
// over to it, and the old one goes. A screen that is now longer or shorter
// may need a redraw to space the rows again
async function swapScreens(muralId, journeyId, file, ids) {
  const state = readState(file)
  if (!state || !state.screens) {
    throw new Error(
      'There is no drawing of this journey on the board to swap screens in: draw it first'
    )
  }
  const missing = ids.filter((id) => !state.screens[id])
  if (missing.length) {
    throw new Error(
      `Not on the last drawing, so redraw it: ${missing.join(', ')}`
    )
  }
  const arrows = (await allWidgets(muralId)).filter((w) => w.type === 'arrow')
  for (const id of ids) {
    const oldId = state.screens[id]
    const old = await mural.api('GET', `/murals/${muralId}/widgets/${oldId}`)
    const shot = await screenshot(journeyId, id)
    const height = Math.round((shot.height / shot.width) * SCREEN_WIDTH)
    const image = await mural.addImage(muralId, shot.buffer, {
      parentId: old.parentId,
      x: old.x,
      y: old.y,
      width: old.width,
      height,
      border: true,
      showCaption: false
    })
    for (const arrow of arrows) {
      for (const end of ['startRefId', 'endRefId']) {
        if (arrow[end] === oldId) {
          await mural.api(
            'PATCH',
            `/murals/${muralId}/widgets/arrow/${arrow.id}`,
            {
              [end]: image.id
            }
          )
          arrow[end] = image.id
        }
      }
    }
    await mural.api('DELETE', `/murals/${muralId}/widgets/${oldId}`)
    state.screens[id] = image.id
    state.widgetIds = state.widgetIds.map((w) => (w === oldId ? image.id : w))
    fs.writeFileSync(file, JSON.stringify(state, null, 2))
    const change = height - Math.round(old.height)
    console.log(
      `Swapped ${id}` +
        (change
          ? ` (now ${Math.abs(change)} px ${change > 0 ? 'longer' : 'shorter'})`
          : '')
    )
  }
}

// Removes the last drawing of this kind and answers where its area was
async function removePrevious(muralId, file) {
  if (!fs.existsSync(file)) {
    return null
  }
  const previous = JSON.parse(fs.readFileSync(file, 'utf8'))
  let origin = previous.origin
  if (previous.areaId) {
    const area = await mural
      .api('GET', `/murals/${muralId}/widgets/${previous.areaId}`)
      .catch(() => null)
    if (area) {
      origin = { x: area.x, y: area.y }
    }
  }
  for (const id of [...previous.widgetIds].reverse()) {
    await mural
      .api('DELETE', `/murals/${muralId}/widgets/${id}`)
      .catch(() => {}) // already deleted
  }
  console.log(
    `Removed the ${previous.widgetIds.length} widgets drawn last time`
  )
  return origin
}

async function allWidgets(muralId) {
  const widgets = []
  let next
  do {
    const query = next ? `?next=${encodeURIComponent(next)}` : ''
    const body = await mural.api('GET', `/murals/${muralId}/widgets${query}`)
    widgets.push(...(Array.isArray(body) ? body : body.value))
    next = body.next
  } while (next)
  return widgets
}

async function boardBottom(muralId) {
  const widgets = await allWidgets(muralId)
  // Widgets in an area are placed relative to it
  const top = widgets.filter((w) => !w.parentId)
  return top.length
    ? Math.max(...top.map((w) => w.y + (w.height || 0))) + MARGIN
    : 0
}

async function main() {
  const args = process.argv.slice(2)
  const pathIndex = args.indexOf('--path')
  const chosenPath =
    pathIndex === -1 ? null : args.splice(pathIndex, 2)[1].split(',')
  const topIndex = args.indexOf('--top')
  let top = topIndex === -1 ? null : args.splice(topIndex, 2)[1].split(',')
  const screensIndex = args.indexOf('--screens')
  const screens =
    screensIndex === -1 ? null : args.splice(screensIndex, 2)[1].split(',')
  const happy = args.includes('--happy')
  const [boardUrl, journeyId] = args.filter((arg) => !arg.startsWith('--'))
  if (!boardUrl || !journeyId) {
    console.error(
      'Usage: node scripts/mural-flow.js <mural board URL> <journey> [--happy | --path a,b,c | --top a,b,c] [--screens a,b] [--dry-run]'
    )
    process.exit(1)
  }
  const muralId = mural.muralIdFromUrl(boardUrl)
  const journey = engine.loadJourney(journeyId)
  addCustomOptions(journey)
  const allEdges = journeyEdges(journey)

  for (const id of [...(chosenPath || top || []), ...(screens || [])]) {
    if (!id.startsWith('/') && !journey.byId.has(id)) {
      throw new Error(`No such page in ${journeyId}: ${id}`)
    }
  }

  const kind = chosenPath || happy ? 'row' : 'routes'
  const file = stateFile(muralId, journeyId, kind)
  if (screens) {
    return swapScreens(muralId, journeyId, file, screens)
  }
  // The top row the last drawing had, unless given another
  const previous = readState(file)
  if (kind === 'routes' && !top && previous && previous.top) {
    top = previous.top.filter((id) => journey.byId.has(id))
  }

  // Screens first, so a failure leaves the board as it was; the layout
  // needs their heights
  const ids =
    kind === 'row'
      ? chosenPath || happyPath(journey, allEdges)
      : journey.pages.map((page) => page.id)
  const sizes = new Map()
  const shots = new Map()
  for (const id of ids) {
    if (id.startsWith('/')) {
      sizes.set(id, EXTERNAL_HEIGHT)
      continue
    }
    const shot = await screenshot(journeyId, id)
    shots.set(id, shot)
    sizes.set(id, Math.round((shot.height / shot.width) * SCREEN_WIDTH))
    process.stdout.write('.')
  }
  process.stdout.write('\n')
  for (const edge of allEdges) {
    if (edge.to.startsWith('/')) {
      sizes.set(edge.to, EXTERNAL_HEIGHT)
    }
  }

  const layout =
    kind === 'row'
      ? layOutRow(ids, allEdges)
      : layOutRoutes(journey, allEdges, top, sizes)
  const left = journey.pages.filter(
    (page) => !layout.nodes.some((node) => node.id === page.id)
  )
  console.log(
    `Drawing ${layout.nodes.length} screens and ${layout.edges.length} arrows` +
      (kind === 'routes' && left.length
        ? ` (not reached by any route: ${left.map((p) => p.id).join(', ')})`
        : '')
  )
  // --dry-run prints the layout and the wording without touching the board
  if (args.includes('--dry-run')) {
    for (const node of layout.nodes) {
      console.log(`  column ${node.column}, row ${node.row}: ${node.id}`)
    }
    for (const edge of layout.edges) {
      const style = edge.link ? ' (link)' : ''
      console.log(`  ${edge.from} → ${edge.to}${style}: ${edge.label || ''}`)
    }
    return
  }

  // Where everything goes, inside the area
  const columns = Math.max(...layout.nodes.map((n) => n.column)) + 1
  const rows = Math.max(...layout.nodes.map((n) => n.row)) + 1
  const rowHeight = Array.from({ length: rows }, (_, r) =>
    Math.max(
      0,
      ...layout.nodes.filter((n) => n.row === r).map((n) => sizes.get(n.id))
    )
  )
  const columnX = (c) => PADDING + c * (SCREEN_WIDTH + COLUMN_GAP)
  const rowTop = (r) =>
    TITLE_SPACE + rowHeight.slice(0, r).reduce((sum, h) => sum + h + ROW_GAP, 0)
  const at = new Map(
    layout.nodes.map((n) => [
      n.id,
      { ...n, x: columnX(n.column), y: rowTop(n.row), height: sizes.get(n.id) }
    ])
  )
  const occupied = new Set(layout.nodes.map((n) => `${n.column},${n.row}`))
  const width = columnX(columns - 1) + SCREEN_WIDTH + PADDING
  const height = rowTop(rows - 1) + rowHeight[rows - 1] + PADDING

  const origin = (await removePrevious(muralId, file)) || {
    x: 0,
    y: await boardBottom(muralId)
  }
  const drawn = []
  const keep = (widget) => {
    drawn.push(widget.id)
    return widget
  }
  const widgetIds = new Map()
  const save = (areaId) => {
    fs.mkdirSync(STATE_DIR, { recursive: true })
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          origin,
          areaId,
          top,
          widgetIds: drawn,
          screens: Object.fromEntries(widgetIds)
        },
        null,
        2
      )
    )
  }

  const date = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  const homepage = journey.homepage || {}
  const title =
    (homepage.title || journey.name) +
    (homepage.version ? ` (V${homepage.version})` : '')
  const what = kind === 'routes' ? 'every route' : 'happy path'
  const area = keep(
    await mural.api('POST', `/murals/${muralId}/widgets/area`, {
      x: origin.x,
      y: origin.y,
      width,
      height,
      layout: 'free',
      title: `${title}: ${what} (${date})`,
      showTitle: true,
      style: {
        backgroundColor: '#FFFFFFFF',
        borderColor: '#B1B4B6FF',
        borderWidth: 2,
        titleFontSize: 48
      }
    })
  )
  // Saved as it goes, so a failure part way can still be redrawn over
  save(area.id)

  for (const node of layout.nodes) {
    const spot = at.get(node.id)
    if (node.id.startsWith('/')) {
      const [box] = await mural.api(
        'POST',
        `/murals/${muralId}/widgets/textbox`,
        [
          {
            parentId: area.id,
            x: spot.x,
            y: spot.y,
            width: SCREEN_WIDTH,
            height: EXTERNAL_HEIGHT,
            text:
              `<b>Continues in ${escapeHtml(externalName(node.id))}</b>` +
              `<br>${escapeHtml(node.id)}`,
            style: { fontSize: 20, backgroundColor: '#F3F2F1FF' }
          }
        ]
      )
      widgetIds.set(node.id, keep(box).id)
    } else {
      const image = await mural.addImage(muralId, shots.get(node.id).buffer, {
        parentId: area.id,
        x: spot.x,
        y: spot.y,
        width: SCREEN_WIDTH,
        height: spot.height,
        border: true,
        showCaption: false
      })
      widgetIds.set(node.id, keep(image).id)
    }
    save(area.id)
  }
  console.log(`Placed ${layout.nodes.length} screens`)

  // Arrows leave a screen's right edge one below another (in the order of
  // the rows they lead to) and arrive at the target's left edge. Where they
  // change row they turn in a lane of their own in a column gap, or run
  // along the gap between two rows when screens are in the way
  const lanes = new Map()
  const lane = (gap) => {
    const used = lanes.get(gap) || 0
    lanes.set(gap, used + 1)
    return columnX(gap) + SCREEN_WIDTH + LANE_START + used * LANE_STEP
  }
  const gutters = new Map()
  const gutter = (r) => {
    const used = gutters.get(r) || 0
    gutters.set(r, used + 1)
    return rowTop(r) + rowHeight[r] + 80 + used * LANE_STEP
  }
  const clear = (fromColumn, toColumn, r) => {
    for (let c = fromColumn + 1; c < toColumn; c++) {
      if (occupied.has(`${c},${r}`)) {
        return false
      }
    }
    return true
  }
  const entryY = (spot) =>
    spot.id.startsWith('/') ? spot.y + 40 : spot.y + EXIT_TOP

  for (const source of layout.nodes) {
    const from = at.get(source.id)
    const outgoing = layout.edges
      .filter((e) => e.from === source.id)
      .sort(
        (a, b) =>
          at.get(a.to).row - at.get(b.to).row ||
          at.get(a.to).column - at.get(b.to).column
      )
    const step =
      outgoing.length > 1
        ? Math.min(
            EXIT_STEP,
            (from.height - EXIT_TOP - 60) / (outgoing.length - 1)
          )
        : 0
    for (const [index, edge] of outgoing.entries()) {
      const to = at.get(edge.to)
      const sx = from.x + SCREEN_WIDTH
      const sy = Math.round(from.y + EXIT_TOP + index * step)
      const tx = to.x
      const ty = entryY(to)
      let points
      if (
        from.row === to.row &&
        sy === ty &&
        clear(from.column, to.column, from.row)
      ) {
        points = [
          [sx, sy],
          [tx, ty]
        ]
      } else if (
        to.column === from.column + 1 ||
        clear(from.column, to.column, to.row)
      ) {
        const x = lane(from.column)
        points = [
          [sx, sy],
          [x, sy],
          [x, ty],
          [tx, ty]
        ]
      } else if (clear(from.column, to.column, from.row)) {
        const x = lane(to.column - 1)
        points = [
          [sx, sy],
          [x, sy],
          [x, ty],
          [tx, ty]
        ]
      } else {
        const x1 = lane(from.column)
        const y = gutter(to.row >= from.row ? from.row : from.row - 1)
        const x2 = lane(to.column - 1)
        points = [
          [sx, sy],
          [x1, sy],
          [x1, y],
          [x2, y],
          [x2, ty],
          [tx, ty]
        ]
      }

      const left = Math.min(...points.map((p) => p[0]))
      const top = Math.min(...points.map((p) => p[1]))
      const right = Math.max(...points.map((p) => p[0]))
      const bottom = Math.max(...points.map((p) => p[1]))
      // A label sits on the line just after it leaves the screen
      const lines = edge.label
        ? Math.ceil((edge.label.length * LABEL_FONT_SIZE * 0.5) / LABEL_WIDTH)
        : 0
      const labelHeight = Math.round(lines * LABEL_FONT_SIZE * 1.4)
      const label = edge.label
        ? {
            label: {
              format: {
                color: '#0B0C0CFF',
                fontFamily: 'proxima-nova',
                fontSize: LABEL_FONT_SIZE,
                bold: false,
                italic: false,
                textAlign: 'center'
              },
              labels: [
                {
                  x: sx + 20 - left,
                  y: Math.round(sy - labelHeight / 2 - top),
                  width: LABEL_WIDTH,
                  height: labelHeight,
                  text: edge.label
                }
              ]
            }
          }
        : {}
      const arrow = await mural.api(
        'POST',
        `/murals/${muralId}/widgets/arrow`,
        {
          parentId: area.id,
          x: left,
          y: top,
          width: Math.max(1, right - left),
          height: Math.max(1, bottom - top),
          // Mural draws the arrowhead at the first point, so the points (and
          // the widgets they hang on) run from the target back to the source
          points: [...points]
            .reverse()
            .map(([x, y]) => ({ x: x - left, y: y - top })),
          startRefId: widgetIds.get(edge.to),
          endRefId: widgetIds.get(edge.from),
          arrowType: 'orthogonal',
          style: {
            strokeColor: '#0B0C0CFF',
            strokeWidth: 3,
            strokeStyle: edge.link ? 'dashed' : 'solid'
          },
          ...label
        }
      )
      keep(arrow)
    }
  }
  save(area.id)
  console.log(
    `Done: ${drawn.length} widgets in an area at x ${origin.x}, y ${origin.y}`
  )
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
