/**
 * Journey engine: JPG capture of every screen
 *
 * Drives headless Chromium (Playwright, a dev dependency) over each preview
 * URL from exportScreens(), so the export shows exactly what the running
 * prototype renders with the sample data in journey.yaml.
 */

const fs = require('fs')
const { exportScreens, previewErrorKey } = require('./flow')
const { pageHandoff } = require('./history')

// Capture sizes. Pages are captured full length (all but the full-screen
// map), so the height only sets the initial viewport
const VIEWPORTS = {
  desktop: { width: 1000, height: 760 },
  mobile: { width: 375, height: 812 }
}
// Map pages fetch tiles after load, so custom pages (which may carry one)
// get a moment. The full-screen map (layouts/interactive-map.html, which
// marks its body with this class) fills the viewport and is captured as
// is: a full-page capture of it is unreliable. Every other page, custom
// ones included, is captured full length.
const CUSTOM_PAGE_WAIT_MS = 3000
// The longest a red line boundary map is given to finish drawing
const BOUNDARY_MAP_WAIT_MS = 20000
const FULL_SCREEN_MAP = 'body.app-draw-boundary-body'

/**
 * The date stamp's wording, today on this machine with a short month:
 * "Exported: 15 Oct 2026". The months are spelt out here because en-GB
 * shortens September to "Sept"
 */
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

function stampText(date = new Date()) {
  return `Exported: ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/**
 * Runs in the captured page: a small light blue stamp in the top right,
 * level with the GOV.UK logo and lined up with the right edge of the
 * header's container. The staff header has no room beside its service
 * name and account menu, so there it sits just below the header. A page
 * without a header gets it in the top right corner.
 */
function addStamp(text) {
  const logo = document.querySelector(
    '.govuk-header__logotype, .app-staff-header__brand svg, header svg'
  )
  const container =
    logo && logo.closest('.govuk-width-container, .govuk-header__container')
  const staffHeader = document.querySelector('.app-staff-header')
  const stamp = document.createElement('div')
  stamp.textContent = text
  stamp.setAttribute('aria-hidden', 'true')
  Object.assign(stamp.style, {
    position: 'absolute',
    zIndex: '2147483647',
    padding: '3px 8px',
    background: '#d2e2f1',
    color: '#0c2d4a',
    border: '1px solid #8eb8dc',
    borderRadius: '4px',
    font: '700 14px/1.25 "GDS Transport", arial, sans-serif',
    whiteSpace: 'nowrap',
    pointerEvents: 'none'
  })
  document.body.appendChild(stamp)
  const scrollX = window.scrollX
  const scrollY = window.scrollY
  let right = document.documentElement.clientWidth - 15
  let middle = 15 + stamp.offsetHeight / 2
  if (logo) {
    const box = logo.getBoundingClientRect()
    middle = box.top + scrollY + box.height / 2
    if (container) {
      const edge = container.getBoundingClientRect()
      right = edge.right + scrollX
    }
    if (staffHeader) {
      middle =
        staffHeader.getBoundingClientRect().bottom +
        scrollY +
        8 +
        stamp.offsetHeight / 2
    }
  }
  stamp.style.left = `${right - stamp.offsetWidth}px`
  stamp.style.top = `${middle - stamp.offsetHeight / 2}px`
}

function loadChromium() {
  try {
    return require('@playwright/test').chromium
  } catch (error) {
    throw new Error(
      'Screen export needs Playwright, which is a dev dependency. Run `npm install` and `npx playwright install chromium`.'
    )
  }
}

/**
 * Cursor sets PLAYWRIGHT_BROWSERS_PATH to an empty sandbox cache. Chromium
 * is installed in the user cache (~/Library/Caches/ms-playwright), so drop
 * the empty path before launch or export fails with "Executable doesn't exist".
 */
function useInstalledBrowsers() {
  const dir = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (!dir) {
    return
  }
  try {
    const names = fs.readdirSync(dir)
    if (names.some((name) => name.startsWith('chromium'))) {
      return
    }
  } catch (error) {
    // Missing or unreadable cache
  }
  delete process.env.PLAYWRIGHT_BROWSERS_PATH
}

/**
 * Whether the export can run here. Playwright is a dev dependency, so a
 * production install (`npm ci --omit=dev`, as the Dockerfile does for CDP)
 * has no Playwright and the screen wall hides the export instead of
 * offering a button that can only fail.
 */
function canExportScreens() {
  try {
    require.resolve('@playwright/test')
    return true
  } catch (error) {
    return false
  }
}

/**
 * Open headless Chromium at the given viewport and hand a page to `run`,
 * closing the browser afterwards whatever happens.
 */
async function withPage(viewportName, run) {
  const viewport = VIEWPORTS[viewportName] || VIEWPORTS.desktop
  useInstalledBrowsers()
  const chromium = loadChromium()
  let browser
  try {
    browser = await chromium.launch({ headless: true })
  } catch (error) {
    // `npm ci` installs Playwright but not its browser, so a fresh clone
    // (or a Playwright upgrade) lands here until Chromium is downloaded
    if (/Executable doesn't exist/.test(error.message)) {
      throw new Error(
        'Screen export needs Playwright’s Chromium. Run `npx playwright install chromium` in the prototype folder, then try again.'
      )
    }
    throw error
  }
  try {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 2
    })
    return await run(await context.newPage())
  } finally {
    await browser.close()
  }
}

/**
 * Waits for each red line boundary map (`:::map`, boundary-map.js) to
 * finish drawing its basemap tiles and boundary: OS tiles come through the
 * proxy slowly, and a fixed wait captured empty frames. A map that never
 * says so (no map plugin, so the inline SVG shows) is captured as it is
 * after BOUNDARY_MAP_WAIT_MS.
 */
async function waitForBoundaryMaps(page) {
  await page
    .waitForFunction(
      () =>
        !window.defra ||
        Array.prototype.every.call(
          document.querySelectorAll('[data-module="app-boundary-map"]'),
          (figure) => figure.getAttribute('data-map-drawn') === 'true'
        ),
      null,
      { timeout: BOUNDARY_MAP_WAIT_MS }
    )
    .catch(() => {})
}

/**
 * Capture one preview URL on an open page. Pages that may carry a map get
 * a moment for its tiles; only the full-screen map is captured
 * viewport-only. `stamp`, when given, is the text of a date stamp drawn
 * over the header (see addStamp).
 */
async function shoot(page, baseUrl, screen, quality, stamp) {
  const isCustom = screen.type === 'custom'
  // Documents may carry a map, so give its tiles a moment too
  const waitForMap = isCustom || screen.type === 'document'
  // A fresh session per screen: one Playwright page walks every preview
  // URL, and the kit's session cookie grows with each. After a few dozen
  // Chromium refuses the response (`ERR_RESPONSE_HEADERS_TOO_BIG`).
  await page.context().clearCookies()
  // `load`, not `networkidle`: BrowserSync and map tiles keep connections
  // open, so networkidle never fires and the export times out.
  await page.goto(baseUrl + screen.url, {
    waitUntil: 'load',
    timeout: 60000
  })
  if (waitForMap) {
    await page.waitForTimeout(CUSTOM_PAGE_WAIT_MS)
  }
  // Any type of page may carry a boundary map (commitment-details is a
  // check-answers page); one without returns at once
  await waitForBoundaryMaps(page)
  if (stamp) {
    await page.evaluate(addStamp, stamp)
  }
  const fullScreenMap = (await page.locator(FULL_SCREEN_MAP).count()) > 0
  return page.screenshot({
    type: 'jpeg',
    quality,
    fullPage: !fullScreenMap
  })
}

function trimBaseUrl(baseUrl) {
  return (baseUrl || 'http://localhost:3000').replace(/\/$/, '')
}

/**
 * Capture every screen of a journey as a JPEG.
 *
 * @param {object} journey  loaded journey definition
 * @param {object} options  { baseUrl, viewport, includeErrors, sections, handoff, stamp, quality, onProgress }
 *   viewport is a key of VIEWPORTS ('desktop' by default); includeErrors
 *   (true by default) also captures each form's error state; sections
 *   ('main' and group ids, all by default) picks which parts to capture;
 *   stamp marks each screen with today's date
 * @returns {Promise<Array<{ file: string, buffer: Buffer }>>}
 */
async function captureScreens(journey, options = {}) {
  const baseUrl = trimBaseUrl(options.baseUrl)
  const quality = options.quality || 85
  const onProgress = options.onProgress || (() => {})
  const stamp = options.stamp ? stampText() : null
  let screens = exportScreens(journey, {
    includeErrors: options.includeErrors !== false,
    sections: options.sections
  })
  if (options.handoff) {
    screens = asHandedOver(journey, screens)
  }
  return withPage(options.viewport, async (page) => {
    const results = []
    for (const screen of screens) {
      const buffer = await shoot(page, baseUrl, screen, quality, stamp)
      results.push({ file: screen.file, buffer })
      onProgress(screen, results.length, screens.length)
    }
    return results
  })
}

/**
 * The screens as handed over: only the pages with a frozen copy (see
 * snapshots.js), each captured from that copy in the same state, with
 * `--handoff` on the file name. Copy variants are left out: a handoff is
 * the confirmed design, and a frozen copy never varies.
 *
 * @param {object} journey  loaded journey definition
 * @param {Array} screens  entries from exportScreens
 * @returns {Array}  the entries that have a frozen copy, pointed at it
 */
function asHandedOver(journey, screens) {
  const frozen = new Map()
  return screens.flatMap((screen) => {
    if (screen.copy) {
      return []
    }
    if (!frozen.has(screen.id)) {
      const handoff = pageHandoff(journey, journey.byId.get(screen.id))
      frozen.set(
        screen.id,
        handoff && handoff.frozenUrl ? handoff.frozenUrl : null
      )
    }
    const url = frozen.get(screen.id)
    if (!url) {
      return []
    }
    return [
      {
        ...screen,
        url: screen.url.replace(screen.path, url),
        file: screen.file.replace(/\.jpg$/, '--handoff.jpg')
      }
    ]
  })
}

/**
 * Capture a single screen of a journey as a JPEG, for the export button on
 * each card of the screen wall.
 *
 * @param {object} journey  loaded journey definition
 * @param {object} options  { baseUrl, viewport, pageId, error, variant, copy, handoff, stamp, quality }
 *   error captures the page's error state (`1` or `required` for the default
 *   one, or a key of its `errors:` block such as `max`); variant names one of the page's
 *   preview variants; copy one of its copy variants (`b` for
 *   pages/<id>~b.md); handoff captures the page's frozen copy, as handed
 *   over (see snapshots.js), in the same state; stamp marks it with
 *   today's date
 * @returns {Promise<{ file: string, buffer: Buffer }>}  or null when the
 *   page (or the requested state of it) is not one the export knows about
 */
async function captureScreen(journey, options = {}) {
  const baseUrl = trimBaseUrl(options.baseUrl)
  const quality = options.quality || 85
  const errorKey = previewErrorKey(options.error)
  let screen = exportScreens(journey).find(
    (item) =>
      item.id === options.pageId &&
      (item.error || null) === errorKey &&
      item.variant === (options.variant || null) &&
      item.copy === (options.copy || null)
  )
  if (screen && options.handoff) {
    screen = asHandedOver(journey, [screen])[0] || null
  }
  if (!screen) {
    return null
  }
  const buffer = await withPage(options.viewport, (page) =>
    shoot(page, baseUrl, screen, quality, options.stamp ? stampText() : null)
  )
  // Drop the section folder and the ordering prefix: one file needs neither
  const file = screen.file.split('/').pop().replace(/^\d+-/, '')
  return { file, buffer }
}

module.exports = {
  captureScreens,
  captureScreen,
  asHandedOver,
  canExportScreens,
  VIEWPORTS
}
