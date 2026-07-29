'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { mondayOf, weekId } = require('./lib/week')
const { findInputs } = require('./lib/inputs')
const { extractAsanaLinks } = require('./lib/asana')

const DEFAULTS = { weeksAgo: 0, dataDir: 'data' }

function parseArgs (argv) {
  const opts = { ...DEFAULTS, in: null, out: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    switch (arg) {
      case '--in': opts.in = next(); break
      case '--out': opts.out = next(); break
      case '--data-dir': opts.dataDir = next(); break
      case '--weeks-ago': opts.weeksAgo = parseInt(next(), 10) || 0; break
      case '--json': opts.json = true; break
      case '-h':
      case '--help':
        printHelp()
        process.exit(0)
        break
      default:
        if (!arg.startsWith('-') && !opts.in) { opts.in = arg; break }
        console.error(`Unknown argument: ${arg}`)
        printHelp()
        process.exit(1)
    }
  }
  return opts
}

function printHelp () {
  console.error(`Usage: node asana-scan.js [input.json] [options]

Scan the week's scraped JSON for Asana task links in commit messages and in the
titles/bodies of associated PRs, then report which tasks are referenced. This is
detection only — it does not contact Asana.

Options:
  --in <path>       Scan a single explicit JSON file instead of the whole week
  --weeks-ago <n>   Which week to scan (default: ${DEFAULTS.weeksAgo})
  --data-dir <dir>  Directory holding scraped JSON (default: ${DEFAULTS.dataDir})
  --json            Emit structured JSON (tasks + references) instead of text
  --out <path>      Write output to a file (default: stdout)
  -h, --help        Show this help
`)
}

// Walk every source/repo/commit/PR and collect Asana references, grouped by
// task gid. Each task accumulates the commits and PRs that mention it.
function scan (reports) {
  const tasks = new Map() // taskId -> { taskId, urls:Set, references:[] }

  function record (taskId, url, ref) {
    let t = tasks.get(taskId)
    if (!t) {
      t = { taskId, urls: new Set(), references: [] }
      tasks.set(taskId, t)
    }
    if (url) t.urls.add(url)
    t.references.push(ref)
  }

  for (const report of reports) {
    for (const repo of report.repos) {
      // Commit messages.
      for (const c of repo.commits) {
        for (const link of extractAsanaLinks(c.message)) {
          record(link.taskId, link.url, {
            type: 'commit',
            org: report.org,
            repo: repo.name,
            sha: c.sha,
            shortSha: c.shortSha,
            subject: c.subject,
            url: c.url
          })
        }
      }
      // Associated PR titles + bodies (deduped per repo already).
      for (const pr of repo.pulls) {
        const blob = `${pr.title || ''}\n${pr.body || ''}`
        for (const link of extractAsanaLinks(blob)) {
          record(link.taskId, link.url, {
            type: 'pr',
            org: report.org,
            repo: repo.name,
            number: pr.number,
            title: pr.title,
            url: pr.url
          })
        }
      }
    }
  }

  return [...tasks.values()]
    .map((t) => ({ taskId: t.taskId, urls: [...t.urls], references: t.references }))
    .sort((a, b) => b.references.length - a.references.length || a.taskId.localeCompare(b.taskId))
}

function renderText (tasks, weekOf, sourceCount) {
  const lines = []
  lines.push(`Asana Scan — Week of ${weekOf}`)

  if (tasks.length === 0) {
    lines.push(`No Asana task links found across ${sourceCount} source${sourceCount === 1 ? '' : 's'}.`)
    return lines.join('\n') + '\n'
  }

  const refCount = tasks.reduce((sum, t) => sum + t.references.length, 0)
  lines.push(`Found ${tasks.length} task${tasks.length === 1 ? '' : 's'} referenced by ${refCount} commit(s)/PR(s).`)
  lines.push('')

  for (const t of tasks) {
    lines.push(`• Task ${t.taskId}`)
    for (const url of t.urls) lines.push(`    ${url}`)
    for (const r of t.references) {
      if (r.type === 'commit') {
        lines.push(`    commit  ${r.repo}  [${r.shortSha}] ${r.subject}`)
      } else {
        lines.push(`    pr      ${r.repo}  #${r.number} ${r.title}`)
      }
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd() + '\n'
}

function main () {
  const opts = parseArgs(process.argv.slice(2))
  const inputs = findInputs(opts)

  if (inputs.length === 0) {
    const monday = mondayOf(new Date(), opts.weeksAgo)
    console.error(
      `No scraped data found for week of ${weekId(monday)} in ${opts.dataDir}/.\n` +
      'Run the scraper first (node scrape.js) or pass a file path / --in <path>.'
    )
    process.exit(1)
  }

  const reports = inputs.map((p) => JSON.parse(fs.readFileSync(p, 'utf8')))
  const weekOf = reports[0].weekOf
  const tasks = scan(reports)

  const output = opts.json
    ? JSON.stringify({ weekOf, sources: inputs.length, tasks }, null, 2) + '\n'
    : renderText(tasks, weekOf, inputs.length)

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true })
    fs.writeFileSync(opts.out, output)
    console.error(`Wrote ${opts.out} (${tasks.length} task${tasks.length === 1 ? '' : 's'})`)
  } else {
    process.stdout.write(output)
  }
}

main()
