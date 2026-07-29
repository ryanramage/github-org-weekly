'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { mondayOf, weekId } = require('./week')

// Resolve which scraped JSON files to read. With `in` set, returns just that
// single file. Otherwise globs every source file for the target week's date,
// e.g. data/2026-07-20-holepunchto-bare.json + data/2026-07-20-acme-svc.json.
function findInputs ({ in: single, dataDir = 'data', weeksAgo = 0 } = {}) {
  if (single) return [single]
  const monday = mondayOf(new Date(), weeksAgo)
  const date = weekId(monday)
  if (!fs.existsSync(dataDir)) return []
  return fs.readdirSync(dataDir)
    .filter((f) => f.startsWith(`${date}-`) && f.endsWith('.json'))
    .sort()
    .map((f) => path.join(dataDir, f))
}

module.exports = { findInputs }
