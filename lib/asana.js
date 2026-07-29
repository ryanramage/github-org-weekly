'use strict'

// Any app.asana.com URL, stopping at whitespace or common closing punctuation
// (so it works inside prose and markdown links).
const ASANA_URL_RE = /https?:\/\/app\.asana\.com\/[^\s)\]>"']+/gi

// Pull the task gid out of the known Asana URL shapes:
//   New:     https://app.asana.com/1/<ws>/project/<proj>/task/<taskId>?...
//   New alt: https://app.asana.com/1/<ws>/inbox/<x>/item/<taskId>/...
//   Classic: https://app.asana.com/0/<project>/<taskId>[/f]
//   Bare:    https://app.asana.com/0/<taskId>
function taskIdFromUrl (url) {
  let m = url.match(/\/(?:task|item)\/(\d+)/)
  if (m) return m[1]
  m = url.match(/app\.asana\.com\/0\/\d+\/(\d+)/)
  if (m) return m[1]
  m = url.match(/app\.asana\.com\/0\/(\d+)(?:[/?#]|$)/)
  if (m) return m[1]
  return null
}

// Extract Asana task references from a blob of text. Returns [{ taskId, url }],
// deduped by taskId within this blob.
function extractAsanaLinks (text) {
  if (!text) return []
  const out = []
  const seen = new Set()
  const matches = text.match(ASANA_URL_RE) || []
  for (let url of matches) {
    // Trim trailing punctuation that commonly abuts a URL in prose / md.
    url = url.replace(/[.,;:]+$/, '')
    const taskId = taskIdFromUrl(url)
    if (!taskId || seen.has(taskId)) continue
    seen.add(taskId)
    out.push({ taskId, url })
  }
  return out
}

module.exports = { extractAsanaLinks, taskIdFromUrl, ASANA_URL_RE }
