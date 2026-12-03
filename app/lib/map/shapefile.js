/**
 * A red line boundary as an ESRI shapefile: one polygon, with its
 * attributes, in WGS 84 (EPSG:4326) longitude and latitude, as the
 * boundaries are stored. GIS tools (QGIS, ArcGIS, MapInfo) reproject it to
 * British National Grid on opening.
 *
 * `shapefileOf` returns the files a shapefile is made of (.shp, .shx,
 * .dbf, .prj, .cpg) as buffers; `sendShapefile` zips them into a download.
 * See the ESRI Shapefile Technical Description (1998) for the layout.
 */

const { ZipArchive } = require('archiver')

const POLYGON = 5
const HEADER_BYTES = 100

const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",' +
  'SPHEROID["WGS_1984",6378137.0,298.257223563]],' +
  'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'

// The ring closed, outer rings clockwise as the format requires
function outerRing(coordinates) {
  const ring = coordinates.map(([x, y]) => [Number(x), Number(y)])
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([...first])
  }
  let area = 0
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  }
  // A positive area is anticlockwise
  return area > 0 ? ring.reverse() : ring
}

function boundsOf(ring) {
  const xs = ring.map((point) => point[0])
  const ys = ring.map((point) => point[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

// The 100-byte header the .shp and .shx share; lengths are in 16-bit words
function header(bytes, bounds) {
  const buffer = Buffer.alloc(HEADER_BYTES)
  buffer.writeInt32BE(9994, 0)
  buffer.writeInt32BE(bytes / 2, 24)
  buffer.writeInt32LE(1000, 28)
  buffer.writeInt32LE(POLYGON, 32)
  bounds.forEach((value, i) => buffer.writeDoubleLE(value, 36 + i * 8))
  return buffer
}

function polygonRecord(ring, bounds) {
  const content = Buffer.alloc(44 + 4 + ring.length * 16)
  content.writeInt32LE(POLYGON, 0)
  bounds.forEach((value, i) => content.writeDoubleLE(value, 4 + i * 8))
  content.writeInt32LE(1, 36)
  content.writeInt32LE(ring.length, 40)
  content.writeInt32LE(0, 44)
  ring.forEach(([x, y], i) => {
    content.writeDoubleLE(x, 48 + i * 16)
    content.writeDoubleLE(y, 56 + i * 16)
  })
  const recordHeader = Buffer.alloc(8)
  recordHeader.writeInt32BE(1, 0)
  recordHeader.writeInt32BE(content.length / 2, 4)
  return Buffer.concat([recordHeader, content])
}

// A dBase III table of text fields: { NAME: 'value' } with names of up to
// ten characters
function dbf(attributes) {
  const fields = Object.entries(attributes).map(([name, value]) => {
    const text = Buffer.from(String(value == null ? '' : value), 'utf8')
    return { name, text, length: Math.min(254, Math.max(1, text.length)) }
  })
  const headerLength = 32 + fields.length * 32 + 1
  const recordLength = 1 + fields.reduce((sum, f) => sum + f.length, 0)
  const buffer = Buffer.alloc(headerLength + recordLength + 1, 0)
  const now = new Date()
  buffer.writeUInt8(0x03, 0)
  buffer.writeUInt8(now.getFullYear() - 1900, 1)
  buffer.writeUInt8(now.getMonth() + 1, 2)
  buffer.writeUInt8(now.getDate(), 3)
  buffer.writeUInt32LE(1, 4)
  buffer.writeUInt16LE(headerLength, 8)
  buffer.writeUInt16LE(recordLength, 10)
  fields.forEach((field, i) => {
    const at = 32 + i * 32
    buffer.write(field.name.slice(0, 10), at, 'ascii')
    buffer.write('C', at + 11, 'ascii')
    buffer.writeUInt8(field.length, at + 16)
  })
  buffer.writeUInt8(0x0d, headerLength - 1)
  let at = headerLength
  buffer.write(' ', at++, 'ascii')
  for (const field of fields) {
    buffer.fill(' ', at, at + field.length)
    field.text.copy(buffer, at, 0, field.length)
    at += field.length
  }
  buffer.writeUInt8(0x1a, at)
  return buffer
}

/**
 * The files of a shapefile of one polygon. `coordinates` is the boundary's
 * ring of [longitude, latitude] pairs.
 */
function shapefileOf(coordinates, attributes = {}) {
  const ring = outerRing(coordinates)
  const bounds = boundsOf(ring)
  const record = polygonRecord(ring, bounds)
  const shp = Buffer.concat([
    header(HEADER_BYTES + record.length, bounds),
    record
  ])
  const index = Buffer.alloc(8)
  index.writeInt32BE(HEADER_BYTES / 2, 0)
  index.writeInt32BE((record.length - 8) / 2, 4)
  const shx = Buffer.concat([header(HEADER_BYTES + 8, bounds), index])
  return {
    shp,
    shx,
    dbf: dbf(attributes),
    prj: Buffer.from(WGS84_PRJ, 'ascii'),
    cpg: Buffer.from('UTF-8', 'ascii')
  }
}

// Sends the shapefile as `<name>.zip`, each file named `<name>.<ext>`
function sendShapefile(res, name, coordinates, attributes) {
  const files = shapefileOf(coordinates, attributes)
  res.attachment(`${name}.zip`)
  const archive = new ZipArchive({ zlib: { level: 6 } })
  archive.on('error', (error) => {
    res.destroy(error)
  })
  archive.pipe(res)
  for (const [ext, buffer] of Object.entries(files)) {
    archive.append(buffer, { name: `${name}.${ext}` })
  }
  archive.finalize()
}

module.exports = { shapefileOf, sendShapefile }
