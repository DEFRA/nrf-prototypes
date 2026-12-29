/**
 * Design history: reading a spreadsheet
 *
 * Just enough to read findings out of a .csv or .xlsx: rows of text from
 * one sheet. An .xlsx is a zip of XML files, read with the `unzip` command.
 */

const fs = require('fs')
const { execFileSync } = require('child_process')

function parseCsv(text) {
  const rows = [[]]
  let cell = ''
  let quoted = false
  const source = text.replace(/^﻿/, '')
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      rows[rows.length - 1].push(cell)
      cell = ''
    } else if (char === '\n') {
      rows[rows.length - 1].push(cell.replace(/\r$/, ''))
      cell = ''
      rows.push([])
    } else {
      cell += char
    }
  }
  rows[rows.length - 1].push(cell.replace(/\r$/, ''))
  return rows
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (text) =>
  text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name) => {
    if (name[0] !== '#') {
      return ENTITIES[name] || whole
    }
    const code = /^#x/i.test(name)
      ? parseInt(name.slice(2), 16)
      : parseInt(name.slice(1), 10)
    return String.fromCodePoint(code)
  })

// The words of a cell, which formatting can split into several runs.
// Phonetic guides (<rPh>) are not part of it
const textIn = (xml) =>
  [
    ...xml
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
      .matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)
  ]
    .map((match) => decode(match[1]))
    .join('')

const attribute = (xml, name) => {
  const match = xml.match(new RegExp(`\\b${name}="([^"]*)"`))
  return match ? decode(match[1]) : null
}

// A1 -> 0, B1 -> 1, AA1 -> 26
const columnOf = (reference) =>
  [...reference.replace(/\d/g, '')].reduce(
    (total, letter) => total * 26 + letter.charCodeAt(0) - 64,
    0
  ) - 1

function readXlsx(file, sheetName) {
  const part = (name) => {
    try {
      return execFileSync('unzip', ['-p', file, name], {
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore']
      })
    } catch (error) {
      return ''
    }
  }
  const workbook = part('xl/workbook.xml')
  const sheets = [...workbook.matchAll(/<sheet\s[^>]*>/g)].map(([tag]) => ({
    name: attribute(tag, 'name'),
    rel: attribute(tag, 'r:id')
  }))
  if (!sheets.length) {
    throw new Error('This does not look like an Excel file')
  }
  const sheet = sheetName
    ? sheets.find(({ name }) => name.toLowerCase() === sheetName.toLowerCase())
    : sheets[0]
  if (!sheet) {
    throw new Error(
      `No sheet called '${sheetName}'. It has: ${sheets.map(({ name }) => name).join(', ')}`
    )
  }
  const rels = part('xl/_rels/workbook.xml.rels')
  const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)]
    .map(([tag]) => tag)
    .find((tag) => attribute(tag, 'Id') === sheet.rel)
  const target = attribute(rel || '', 'Target') || ''
  const xml = part(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  const shared = [
    ...part('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)
  ].map((match) => textIn(match[1]))

  const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(
    ([, row]) => {
      const cells = []
      for (const [, open, inner = ''] of row.matchAll(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
      )) {
        const type = attribute(open, 't')
        const value = (inner.match(/<v[^>]*>([\s\S]*?)<\/v>/) || [])[1]
        const reference = attribute(open, 'r')
        const at = reference ? columnOf(reference) : cells.length
        cells[at] =
          type === 's'
            ? shared[Number(value)] || ''
            : type === 'inlineStr'
              ? textIn(inner)
              : decode(value || '')
      }
      return Array.from(cells, (cell) => cell || '')
    }
  )
  return { rows, sheet: sheet.name, sheets: sheets.map(({ name }) => name) }
}

/**
 * The rows of a spreadsheet as { rows, sheet, sheets }
 */
function readSpreadsheet(file, { sheet = null } = {}) {
  if (/\.csv$/i.test(file)) {
    return {
      rows: parseCsv(fs.readFileSync(file, 'utf8')),
      sheet: null,
      sheets: []
    }
  }
  if (/\.xlsx$/i.test(file)) {
    return readXlsx(file, sheet)
  }
  throw new Error('Give a .csv or .xlsx file')
}

module.exports = { readSpreadsheet, parseCsv }
