/**
 * Bespoke behaviour for the nrf-quote-7-1 journey.
 *
 * Everything declarative lives in content/nrf-quote-7-1. These hooks cover the
 * things that need real code: the red line boundary map (EDP intersection
 * check), plotting an uploaded file, the file preview page that follows it,
 * and minting the NRL reference. All user-facing
 * wording still comes from the page files.
 *
 * The map page uses the production map component (@defra/interactive-map,
 * see app/views/layouts/interactive-map.html). Its boundary check API and
 * response shape mirror the production frontend so the client glue under
 * app/assets/javascripts/interactive-map/ stays diffable against production.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const turf = require('@turf/turf')
const { message, validatePage } = require('../journey-engine/validation')
const edpData = require('../map/edp-data')
const { usesBackend } = require('../map/production-services')
const { participantOf } = require('../nrf-request-to-use-1-1/hooks')
const { levyFor } = require('../edps')
const timeline = require('../research-timeline')

// ============================================================================
// EDP DATA (loaded once at startup)
// ============================================================================

// Nutrient EDPs (dissolved catchments) and excluded areas come from the shared
// app/lib/map/edp-data.js. Like production, only nutrient EDPs are checked.

const MAX_BOUNDARY_POINTS = 10000
const SQUARE_METRES_PER_HECTARE = 10000
const SQUARE_METRES_PER_ACRE = 4046.8564224
const MILES_PER_KILOMETRE = 0.621371
// Production shows four decimal places in the boundary information panel
const METADATA_DECIMAL_PLACES = 4

function loadEdpData() {
  try {
    edpData.getEdps()
  } catch (error) {
    console.error('Error loading EDP data:', error)
  }
}

loadEdpData()

function closeRing(coordinates) {
  const closed = [...coordinates]
  const first = closed[0]
  const last = closed[closed.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) {
    closed.push(first)
  }
  return closed
}

function openRing(coordinates) {
  if (coordinates.length < 2) {
    return [...coordinates]
  }
  const first = coordinates[0]
  const last = coordinates[coordinates.length - 1]
  if (first[0] === last[0] && first[1] === last[1]) {
    return coordinates.slice(0, -1)
  }
  return [...coordinates]
}

/**
 * Which EDPs a boundary falls in. Like production, nutrient EDPs are whole
 * plans (one entry per EDP, not per catchment).
 * @returns {{ nutrient: string|null, intersections: Array, excludedAreas: Array }}
 */
function checkEDPIntersections(coordinates) {
  if (!coordinates || coordinates.length < 3) {
    return { nutrient: null, intersections: [], excludedAreas: [] }
  }
  try {
    const boundaryPolygon = turf.polygon([closeRing(coordinates)])
    const intersections = []
    let nutrientIntersection = null

    for (const edp of edpData.findIntersectingEdps(boundaryPolygon)) {
      intersections.push({
        type: 'nutrient',
        name: edp.label,
        id: edp.id,
        live: edp.live
      })
      if (!nutrientIntersection) {
        nutrientIntersection = edp.label
      }
    }
    const excludedAreas = edpData.findIntersectingExcludedAreas(boundaryPolygon)

    return {
      nutrient: nutrientIntersection,
      intersections,
      excludedAreas
    }
  } catch (error) {
    console.error('Error checking EDP intersections:', error)
    return { nutrient: null, intersections: [], excludedAreas: [] }
  }
}

function polygonCoordinatesFromGeoJson(geojson) {
  const fromGeometry = (geometry) => {
    if (!geometry) {
      return []
    }
    if (geometry.type === 'Polygon') {
      return geometry.coordinates[0]
    }
    if (geometry.type === 'MultiPolygon') {
      return geometry.coordinates[0][0]
    }
    return []
  }
  if (geojson.type === 'FeatureCollection') {
    const feature = (geojson.features || [])[0]
    return feature ? fromGeometry(feature.geometry) : []
  }
  if (geojson.type === 'Feature') {
    return fromGeometry(geojson.geometry)
  }
  return fromGeometry(geojson)
}

// ============================================================================
// BOUNDARY CHECK (mirrors the production impact assessor response)
// ============================================================================

function isPosition(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  )
}

/**
 * Validate a GeoJSON Polygon geometry from the client.
 * @returns {string|null} a failure reason, or null when valid
 */
function validatePolygonGeometry(geometry) {
  if (!geometry || geometry.type !== 'Polygon') {
    return 'not_a_polygon'
  }
  if (!Array.isArray(geometry.coordinates) || !geometry.coordinates.length) {
    return 'invalid_geometry'
  }
  const ring = geometry.coordinates[0]
  if (!Array.isArray(ring) || ring.length < 4) {
    return 'too_few_points'
  }
  if (ring.length > MAX_BOUNDARY_POINTS + 1) {
    return 'too_many_points'
  }
  if (!ring.every(isPosition)) {
    return 'invalid_coordinates'
  }
  return null
}

function round(value, decimalPlaces = METADATA_DECIMAL_PLACES) {
  const factor = 10 ** decimalPlaces
  return Math.round(value * factor) / factor
}

/**
 * Area, perimeter, bounds and centre in the shape the map panel expects.
 */
function buildBoundaryMetadata(geometry) {
  const polygon = turf.polygon(geometry.coordinates)
  const areaSquareMetres = turf.area(polygon)
  const kilometres = turf.length(turf.polygonToLine(polygon), {
    units: 'kilometers'
  })
  const [west, south, east, north] = turf.bbox(polygon)
  return {
    area: {
      hectares: round(areaSquareMetres / SQUARE_METRES_PER_HECTARE),
      acres: round(areaSquareMetres / SQUARE_METRES_PER_ACRE)
    },
    perimeter: {
      kilometres: round(kilometres),
      miles: round(kilometres * MILES_PER_KILOMETRE)
    },
    bounds: { bottomLeft: [west, south], topRight: [east, north] },
    centre: turf.centroid(polygon).geometry.coordinates
  }
}

/**
 * Run the EDP check for a Polygon geometry and return the production-shaped
 * payload the map's boundary information panel renders.
 */
function checkBoundary(geometry) {
  const results = checkEDPIntersections(geometry.coordinates[0])
  // A boundary touching an excluded area (the designated site itself) is not
  // eligible for the EDP. Production's impact assessor skips the EDP query in
  // that case and returns no EDPs, which is what makes the map panel say
  // "An area not supported by an EDP", so mirror that here.
  const intersectsExcludedArea = results.excludedAreas.length > 0
  return {
    boundaryGeometryWgs84: geometry,
    boundaryGeometryOriginal: geometry,
    boundaryMetadata: buildBoundaryMetadata(geometry),
    // Nutrient EDPs only, one entry per plan, as production's panel expects.
    // The file preview page also shows how much of the boundary each EDP
    // covers, like production's impact assessor response.
    intersectingEdps: intersectsExcludedArea
      ? []
      : results.intersections
          .filter((intersection) => intersection.type === 'nutrient')
          .map((intersection) => ({
            id: intersection.id,
            label: intersection.name,
            live: intersection.live,
            ...edpOverlap(geometry, intersection.id)
          })),
    intersectingExcludedAreas: results.excludedAreas
  }
}

/**
 * Area of the boundary inside one EDP, in hectares and as a share of the
 * boundary: { overlap_area_ha, overlap_percentage }, or {} when it cannot
 * be worked out.
 */
function edpOverlap(geometry, edpId) {
  try {
    const edp = edpData.getEdps().find((item) => item.id === edpId)
    if (!edp) {
      return {}
    }
    const boundary = turf.polygon(geometry.coordinates)
    const overlap = turf.intersect(
      turf.featureCollection([boundary, turf.feature(edp.geometry)])
    )
    if (!overlap) {
      return {}
    }
    const boundaryArea = turf.area(boundary)
    const overlapArea = turf.area(overlap)
    return {
      overlap_area_ha: round(overlapArea / SQUARE_METRES_PER_HECTARE),
      overlap_percentage: boundaryArea
        ? Math.round((overlapArea / boundaryArea) * 100)
        : 0
    }
  } catch (error) {
    console.error('EDP overlap calculation failed:', error)
    return {}
  }
}

// ---------------------------------------------------------------- Backend
//
// Production checks a boundary against the EDPs with the NRF backend
// (nrf-frontend src/server/common/services/boundary.js, POST /boundary/check
// with { geometry }). With NRF_BACKEND_API_URL and BACKEND_API_KEY set, so
// does this journey; without them, the prototype's own EDP data answers
// (checkBoundary above).

const CHECK_ERROR = 'An error occurred checking the boundary'
const BACKEND_TIMEOUT_MS = 15000

/**
 * @returns {Promise<{ ok: boolean, status: number, payload: object|null }>}
 */
async function postBoundaryToBackend(geometry) {
  const baseUrl = process.env.NRF_BACKEND_API_URL.replace(/\/$/, '')
  const headers = {
    'content-type': 'application/json',
    'x-api-key': process.env.BACKEND_API_KEY
  }
  const response = await fetch(`${baseUrl}/boundary/check`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ geometry }),
    signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS)
  })
  const payload = await response.json().catch(() => null)
  return { ok: response.ok, status: response.status, payload }
}

/**
 * The map's check, answered as production's draw-boundary controller does:
 * the backend's payload, or its error with the failure code. When the
 * backend cannot be reached or fails with a server error, the prototype's
 * own EDP data answers instead, so a research session carries on (as
 * checkedBoundary does when the page is saved).
 *
 * @returns {Promise<{ status: number, body: object }>}
 */
async function checkBoundaryResponse(geometry) {
  if (!usesBackend()) {
    return { status: 200, body: checkBoundary(geometry) }
  }
  try {
    const { ok, status, payload } = await postBoundaryToBackend(geometry)
    if (ok) {
      return { status: 200, body: edpData.withCurrentEdpNames(payload) }
    }
    const failureReason =
      payload && typeof payload.error === 'string'
        ? payload.error
        : 'server_error'
    console.error(`Backend boundary check failed: ${status} ${failureReason}`)
    if (status >= 500) {
      console.warn('Using the prototype EDP data for this boundary instead')
      return { status: 200, body: checkBoundary(geometry) }
    }
    return {
      status,
      body: { error: CHECK_ERROR, failureReason, geojson: payload }
    }
  } catch (error) {
    const reason = (error.cause && error.cause.code) || error.name
    console.warn(
      `Backend boundary check unreachable (${reason}), using the prototype EDP data instead`
    )
    return { status: 200, body: checkBoundary(geometry) }
  }
}

/**
 * The check result to store for a boundary: the backend's when it answers,
 * else the prototype's own (so a research session carries on if the backend
 * is down).
 */
async function checkedBoundary(geometry) {
  if (usesBackend()) {
    const { status, body } = await checkBoundaryResponse(geometry)
    if (status === 200 && body && Array.isArray(body.intersectingEdps)) {
      return body
    }
    console.warn('Using the prototype EDP data for this boundary instead')
  }
  return checkBoundary(geometry)
}

function polygonFeatureFromCoordinates(coordinates) {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [closeRing(coordinates)] }
  }
}

/**
 * The hidden boundary-data input may hold the production check payload
 * (written by the map's Save and continue button), a GeoJSON Feature or
 * geometry, or the legacy { center, coordinates } shape.
 * @returns {{ center?: number[], coordinates: number[][], boundaryGeojson?: object }|null}
 */
function normaliseBoundaryData(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return null
  }
  if (parsed.boundaryGeometryWgs84) {
    const geometry = parsed.boundaryGeometryWgs84
    const ring = geometry.coordinates && geometry.coordinates[0]
    return {
      center: parsed.boundaryMetadata && parsed.boundaryMetadata.centre,
      coordinates: Array.isArray(ring) ? openRing(ring) : [],
      boundaryGeojson: parsed
    }
  }
  if (parsed.type === 'Feature' || parsed.type === 'Polygon') {
    const ring = polygonCoordinatesFromGeoJson(parsed)
    return { coordinates: openRing(ring) }
  }
  if (Array.isArray(parsed.coordinates)) {
    return { center: parsed.center, coordinates: openRing(parsed.coordinates) }
  }
  return null
}

// ============================================================================
// UPLOADED FILES
// ============================================================================

// The prototype does not check uploaded files. Whatever was uploaded, the
// user sees the spinner and then the preview. A GeoJSON polygon inside an
// EDP is plotted as uploaded; anything else (another format, a polygon
// outside every EDP, an unreadable file) stands in with a sample boundary
// inside the live Broads/Wensum EDP, so the preview always has something to
// show. The error states of the preview page are preview variants in
// journey.yaml, for the screen wall only.
//
// The sample is the field west of the B1146 at Dereham that assume
// liability's hand-over record draws (`handover: true` in
// content/assume-liability-1/records.yaml), read from there so a
// participant who uploads a file sees the same red line boundary from the
// quote through to assuming liability. Re-read when the file changes.
const RECORDS_FILE = path.join(
  __dirname,
  '../../../content/assume-liability-1/records.yaml'
)
// Used only if records.yaml cannot be read: a square inside the same EDP
const FALLBACK_BOUNDARY_RING = [
  [1.162, 52.6845],
  [1.165, 52.6845],
  [1.165, 52.6875],
  [1.162, 52.6875],
  [1.162, 52.6845]
]
let sampleCache = { mtime: 0, geometry: null }

function sampleBoundary() {
  try {
    const { mtimeMs } = fs.statSync(RECORDS_FILE)
    if (mtimeMs !== sampleCache.mtime) {
      const store = yaml.load(fs.readFileSync(RECORDS_FILE, 'utf8')) || {}
      const record = (store.records || []).find((entry) => entry.handover)
      const ring = record && record.boundary
      sampleCache = {
        mtime: mtimeMs,
        geometry:
          Array.isArray(ring) && ring.length >= 3 && ring.every(isPosition)
            ? { type: 'Polygon', coordinates: [closeRing(ring)] }
            : null
      }
    }
  } catch (error) {
    console.error('nrf-quote-7-1: cannot read records.yaml', error)
  }
  return (
    sampleCache.geometry || {
      type: 'Polygon',
      coordinates: [FALLBACK_BOUNDARY_RING]
    }
  )
}

function firstGeometry(geojson) {
  if (!geojson || typeof geojson !== 'object') {
    return null
  }
  if (geojson.type === 'FeatureCollection') {
    const feature = (geojson.features || [])[0]
    return feature ? feature.geometry || null : null
  }
  if (geojson.type === 'Feature') {
    return geojson.geometry || null
  }
  return geojson.type ? geojson : null
}

/**
 * The polygon to plot for an uploaded file: the file's own first polygon
 * when it is GeoJSON with one that falls in an EDP, else the sample
 * boundary. Returns the geometry with its check result.
 */
async function uploadedBoundary(file) {
  const geometry = uploadedGeometry(file)
  const result = await checkedBoundary(geometry)
  if (
    result.intersectingEdps.length ||
    result.intersectingExcludedAreas.length
  ) {
    return { geometry, boundaryGeojson: result }
  }
  return checkedSample()
}

// The sample boundary with its check result
async function checkedSample() {
  const geometry = sampleBoundary()
  return { geometry, boundaryGeojson: await checkedBoundary(geometry) }
}

function uploadedGeometry(file) {
  try {
    const geometry = firstGeometry(JSON.parse(file.buffer.toString('utf8')))
    const ring =
      geometry && geometry.type === 'Polygon'
        ? geometry.coordinates[0]
        : geometry && geometry.type === 'MultiPolygon'
          ? geometry.coordinates[0][0]
          : null
    if (Array.isArray(ring) && ring.length >= 4 && ring.every(isPosition)) {
      return { type: 'Polygon', coordinates: [closeRing(ring)] }
    }
  } catch (error) {
    // Not GeoJSON (a KML or zipped shapefile, say): use the sample
  }
  return sampleBoundary()
}

/**
 * Remember a checked boundary in the session in the shape every later page
 * reads (journey.yaml branches on `redlineBoundaryPolygon.intersections`).
 */
function storeBoundary(data, geometry, boundaryGeojson) {
  const coordinates = openRing(geometry.coordinates[0])
  const results = usesBackend()
    ? backendIntersections(boundaryGeojson)
    : checkEDPIntersections(coordinates)
  data.redlineBoundaryPolygon = {
    center:
      (boundaryGeojson && boundaryGeojson.boundaryMetadata.centre) ||
      turf.centroid(polygonFeatureFromCoordinates(coordinates)).geometry
        .coordinates,
    coordinates,
    geometry,
    intersections: { nutrient: results.nutrient },
    intersectingCatchment: results.nutrient,
    intersectingExcludedAreas: results.excludedAreas,
    boundaryGeojson: boundaryGeojson || null
  }
  data.intersectingCatchment = results.nutrient
}

/**
 * The backend's check result in the shape checkEDPIntersections gives: the
 * first EDP's label stands for the nutrient EDP, as production's panel
 * shows it.
 */
function backendIntersections(boundaryGeojson) {
  const edps = (boundaryGeojson && boundaryGeojson.intersectingEdps) || []
  return {
    nutrient: edps.length ? edps[0].label : null,
    excludedAreas:
      (boundaryGeojson && boundaryGeojson.intersectingExcludedAreas) || []
  }
}

/**
 * The stored boundary as a Polygon geometry, whichever shape the session
 * (or the preview sample data) holds it in.
 */
function storedGeometry(polygon) {
  if (!polygon) {
    return null
  }
  if (polygon.geometry && polygon.geometry.type === 'Polygon') {
    return polygon.geometry
  }
  if (Array.isArray(polygon.coordinates) && polygon.coordinates.length >= 3) {
    return polygonFeatureFromCoordinates(openRing(polygon.coordinates)).geometry
  }
  return null
}

function safeMetadata(geometry) {
  try {
    return buildBoundaryMetadata(geometry)
  } catch (error) {
    return null
  }
}

// ============================================================================
// HOOKS
// ============================================================================

const map = {
  routes(router, journey) {
    const routes = {
      API_BOUNDARY_CHECK: `${journey.basePath}/api/boundary/check`
    }

    router.post(routes.API_BOUNDARY_CHECK, async (req, res) => {
      try {
        const geometry = req.body && req.body.geometry
        const failureReason = validatePolygonGeometry(geometry)
        if (failureReason) {
          return res.status(400).json({
            error: 'Draw a valid red line boundary to check it',
            failureReason
          })
        }
        const { status, body } = await checkBoundaryResponse(geometry)
        return res.status(status).json(body)
      } catch (error) {
        console.error('Boundary check failed:', error)
        return res.status(500).json({
          error: 'An error occurred checking the boundary',
          failureReason: 'server_error'
        })
      }
    })

    return routes
  },

  get(ctx, model) {
    const existing = ctx.data.redlineBoundaryPolygon
    model.existingBoundaryData = ''
    model.existingBoundaryGeojson = ''
    model.existingBoundaryMetadata = ''
    model.hasOsKey = Boolean(process.env.OS_API_KEY)

    if (existing && Array.isArray(existing.coordinates)) {
      const coordinates = openRing(existing.coordinates)
      if (coordinates.length >= 3) {
        const feature = polygonFeatureFromCoordinates(coordinates)
        const storedMetadata =
          existing.boundaryGeojson && existing.boundaryGeojson.boundaryMetadata
        model.existingBoundaryGeojson = JSON.stringify(feature)
        model.existingBoundaryMetadata = JSON.stringify(
          storedMetadata || buildBoundaryMetadata(feature.geometry)
        )
      }
    }
  },

  validate(ctx) {
    const { page } = ctx
    const raw = ctx.body[page.field]
    if (!raw) {
      return { ok: false, error: message(page, 'required') }
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      return { ok: false, error: message(page, 'required') }
    }
    const boundary = normaliseBoundaryData(parsed)
    if (
      !boundary ||
      !Array.isArray(boundary.coordinates) ||
      boundary.coordinates.length < 3 ||
      !boundary.coordinates.every(isPosition)
    ) {
      return { ok: false, error: message(page, 'invalid') }
    }
    if (boundary.coordinates.length > MAX_BOUNDARY_POINTS) {
      return { ok: false, error: message(page, 'tooComplex') }
    }
    return { ok: true, value: boundary }
  },

  async process(ctx, boundary) {
    // The server-side check is authoritative even when the client already
    // ran one; the result drives the journey.yaml branching. With the
    // backend it is checked again there.
    const geometry = polygonFeatureFromCoordinates(
      boundary.coordinates
    ).geometry
    const boundaryGeojson = usesBackend()
      ? await checkedBoundary(geometry)
      : boundary.boundaryGeojson || null
    storeBoundary(ctx.data, geometry, boundaryGeojson)
    delete ctx.data.boundaryFailureReason
  }
}

// "Upload a red line boundary file": choosing no file is not an error in
// the prototype. An empty submit is plotted with the sample boundary under a
// stand-in file name, so the checking and preview pages still follow.
const SAMPLE_FILE_NAME = 'red-line-boundary.geojson'

const uploadRedline = {
  validate(ctx) {
    if (!ctx.file && !ctx.req.multerError) {
      return { ok: true, value: undefined }
    }
    return validatePage(ctx.page, ctx.body, ctx.file, ctx.req.multerError)
  },
  async process(ctx, file) {
    const { data } = ctx
    data.redlineFile = file ? file.originalname : SAMPLE_FILE_NAME
    data.hasRedlineBoundaryFile = true
    data.mapReferrer = 'upload-redline'
    delete data.boundaryFailureReason
    const { geometry, boundaryGeojson } = file
      ? await uploadedBoundary(file)
      : await checkedSample()
    storeBoundary(data, geometry, boundaryGeojson)
  }
}

// "Checking your file": production polls the uploader here and moves on when
// the check is done. The prototype checks nothing, so the page just shows
// the spinner for a moment and then continues.
const checkingFile = {
  get(ctx, model) {
    const { journey, isChange, navFromSummary } = ctx
    // A change detour from check your answers (via the draw-or-upload
    // choice) keeps its way back, so the preview returns to the summary
    const params = []
    if (navFromSummary) {
      if (isChange) {
        params.push('change=true')
      }
      params.push(`nav=${navFromSummary}`)
    }
    const suffix = params.length ? `?${params.join('&')}` : ''
    model.continueUrl = `${journey.byId.get('file-preview').path}${suffix}`
    model.refreshSeconds = 3
  }
}

// "Your uploaded red line boundary file": the boundary drawn on a read-only
// map with the EDPs it falls in. Every upload reaches this page (see
// uploadedBoundary); the error states only ever come from the preview
// variants in journey.yaml (boundaryFailureReason is never set by an
// upload).
const filePreview = {
  load(ctx) {
    const { data, journey, preview } = ctx
    if (preview) {
      return undefined
    }
    if (data.boundaryFailureReason) {
      return undefined
    }
    const polygon = data.redlineBoundaryPolygon
    if (!polygon || !storedGeometry(polygon)) {
      return { redirect: journey.byId.get('upload-redline').path }
    }
    return undefined
  },

  get(ctx, model) {
    const { data, journey, page } = ctx
    const failureReason = data.boundaryFailureReason || null
    const geometry = storedGeometry(data.redlineBoundaryPolygon)
    const stored =
      data.redlineBoundaryPolygon && data.redlineBoundaryPolygon.boundaryGeojson
    // The preview sample data carries a shape but no check result, so run
    // the check now for a valid boundary
    const boundaryGeojson =
      stored || (geometry && !failureReason ? checkBoundary(geometry) : null)

    model.boundaryError = failureReason ? message(page, failureReason) : null
    model.intersectingEdps =
      !failureReason && boundaryGeojson ? boundaryGeojson.intersectingEdps : []
    model.showMap = Boolean(geometry)
    model.existingBoundaryGeojson = geometry
      ? JSON.stringify({ type: 'Feature', properties: {}, geometry })
      : ''
    model.existingBoundaryMetadata = geometry
      ? JSON.stringify(
          (boundaryGeojson && boundaryGeojson.boundaryMetadata) ||
            safeMetadata(geometry)
        )
      : ''
    model.hasOsKey = Boolean(process.env.OS_API_KEY)
    model.boundaryTypePath = journey.byId.get('redline-map').path
  },

  validate() {
    return { ok: true, value: null }
  },

  process(ctx) {
    const { data, journey } = ctx
    // Nothing to save: the upload hook already stored the boundary. A stray
    // submit while the file is invalid starts the boundary step again.
    if (data.boundaryFailureReason || !data.redlineBoundaryPolygon) {
      return { redirect: journey.byId.get('redline-map').path }
    }
    return undefined
  }
}

// Submitting the quote mints its NRL reference and works out the levy: the
// number of homes at the rate of the EDP the boundary is in
// (content/shared/edps.yaml, app/lib/edps.js)
const checkYourAnswers = {
  process(ctx) {
    const { data } = ctx
    const suffix = Date.now().toString().slice(-6)
    data.nrfReference = `NRL-${suffix}`
    data.levyAmount = levyFor(
      data.residentialBuildingCount,
      (data.redlineBoundaryPolygon &&
        data.redlineBoundaryPolygon.intersectingCatchment) ||
        data.intersectingCatchment
    )
  }
}

// The quote email (usually opened from the footer with the sample quote)
// is addressed to the participant by name once the facilitator has given
// it. Only the page's own copy of the answers changes, never the session.
const estimateEmailContent = {
  load(ctx) {
    const { fullName } = participantOf(ctx.req.session.data)
    if (fullName) {
      ctx.data = { ...ctx.data, emailRecipient: fullName }
    }
  },
  routes(router, journey) {
    const routes = {
      THREE_MONTHS_LATER: `${journey.basePath}/three-months-later`
    }
    router.get(routes.THREE_MONTHS_LATER, (req, res) => {
      res.render('nrf-quote-7-1/three-months-later', {
        ...threeMonthsLater(req.session.data || {}),
        emailHref: `${journey.basePath}/estimate-email-content`
      })
    })
    return routes
  }
}

// "Three months later" (/nrf-quote-7-1/three-months-later), a user research
// aid between the quote and request to use, linked from the footer of the
// confirmation page and the quote email. A desk calendar flips from the day
// of the quote to the day of the request to use (app/lib/research-timeline.js:
// about two months ago, so the planning application, the decision and
// assuming liability can follow by today), then the quote email waits in
// the inbox; opening it leads on to "request to use the nature restoration
// levy". Its words are in the template
// (app/views/nrf-quote-7-1/three-months-later.html), not content/: like
// "What happens next", it is not part of the service.
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

function longDate(date) {
  return `${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`
}

function threeMonthsLater(data) {
  const requested = timeline.requestDay()
  const quoted = timeline.quoteDay()
  // Without a quote in the session the email shows the sample quote
  const hasQuote = /^NRL-\d{6}$/.test(String(data.nrfReference || ''))
  // The calendar's pages: the day of the quote on top, then a page a
  // month, the day of the request to use underneath
  const calendar = []
  for (let months = timeline.QUOTE_MONTHS; months >= 0; months--) {
    const date = timeline.monthsBefore(requested, months)
    calendar.push({
      day: date.getDate(),
      month: MONTHS_LONG[date.getMonth()].slice(0, 3),
      year: date.getFullYear()
    })
  }
  return {
    quoteReference: hasQuote ? data.nrfReference : 'NRL-123456',
    emailQuery: hasQuote ? '' : '?preview=1',
    quotedOn: longDate(quoted),
    quotedShort: `${quoted.getDate()} ${MONTHS_LONG[quoted.getMonth()].slice(0, 3)}`,
    requestedOn: longDate(requested),
    calendar
  }
}

// "Access the private beta": any well-formed email address gets through
// unless content/nrf-quote-7-1/private-beta.yaml lists it as not invited (a
// full address, or an @domain for everyone there). Read per submit so edits
// need no restart.
const PRIVATE_BETA_FILE = path.join(
  __dirname,
  '../../../content/nrf-quote-7-1/private-beta.yaml'
)

function notInvitedList() {
  try {
    const { notInvited } = yaml.load(fs.readFileSync(PRIVATE_BETA_FILE, 'utf8'))
    return (notInvited || []).map((entry) => String(entry).trim().toLowerCase())
  } catch (error) {
    console.error('Error reading private beta list:', error)
    return []
  }
}

function isInPrivateBeta(email) {
  const address = email.toLowerCase()
  const domain = address.slice(address.lastIndexOf('@'))
  return !notInvitedList().some(
    (entry) => entry === address || entry === domain
  )
}

const privateBetaSignup = {
  validate(ctx) {
    const result = validatePage(ctx.page, ctx.body)
    if (result.ok && !isInPrivateBeta(result.value)) {
      return { ok: false, error: message(ctx.page, 'notInBeta') }
    }
    return result
  }
}

module.exports = {
  'private-beta-signup': privateBetaSignup,
  map,
  'upload-redline': uploadRedline,
  'checking-file': checkingFile,
  'file-preview': filePreview,
  'check-your-answers': checkYourAnswers,
  'estimate-email-content': estimateEmailContent,
  checkEDPIntersections,
  checkBoundary,
  buildBoundaryMetadata
}
