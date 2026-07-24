'use strict'

const { execFile } = require('node:child_process')

// Bump the buffer ceiling — commit/PR bodies across a whole org can be large.
const MAX_BUFFER = 64 * 1024 * 1024

function run (args) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { maxBuffer: MAX_BUFFER }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || err.message || '').trim()
        reject(new Error(`gh ${args.join(' ')} failed: ${msg}`))
        return
      }
      resolve(stdout)
    })
  })
}

// Run `gh api <path>` and parse the single JSON result it returns.
async function ghJson (path) {
  const stdout = await run(['api', path])
  const text = stdout.trim()
  if (!text) return null
  return JSON.parse(text)
}

// Run `gh api --paginate <path> --jq <filter>` and return an array of parsed
// objects. The jq filter is expected to emit one value per output line (NDJSON),
// e.g. `.[] | {name, ...}`. gh handles pagination for us.
async function ghNdjson (path, jqFilter) {
  const stdout = await run(['api', '--paginate', path, '--jq', jqFilter])
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

module.exports = { ghJson, ghNdjson }
