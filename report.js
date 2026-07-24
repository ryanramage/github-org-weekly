'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { mondayOf, weekId } = require('./lib/week')

const DEFAULTS = { weeksAgo: 0 }

function parseArgs (argv) {
  const opts = { ...DEFAULTS, in: null, out: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    switch (arg) {
      case '--in': opts.in = next(); break
      case '--out': opts.out = next(); break
      case '--weeks-ago': opts.weeksAgo = parseInt(next(), 10) || 0; break
      case '-h':
      case '--help':
        printHelp()
        process.exit(0)
        break
      default:
        // Allow a bare positional path as the input file.
        if (!arg.startsWith('-') && !opts.in) { opts.in = arg; break }
        console.error(`Unknown argument: ${arg}`)
        printHelp()
        process.exit(1)
    }
  }
  return opts
}

function printHelp () {
  console.error(`Usage: node report.js [input.json] [options]

Render a plain-text weekly summary from a scraped JSON report, grouped by repo.

Options:
  --in <path>      Input JSON (default: data/<monday>.json for the target week)
  --weeks-ago <n>  Which week's default file to read (default: ${DEFAULTS.weeksAgo})
  --out <path>     Write report to a file (default: stdout)
  -h, --help       Show this help
`)
}

function resolveInput (opts) {
  if (opts.in) return opts.in
  const monday = mondayOf(new Date(), opts.weeksAgo)
  return path.join('data', `${weekId(monday)}.json`)
}

// "2026-07-20" from an ISO timestamp, for human-friendly dates.
function shortDate (iso) {
  return iso ? iso.slice(0, 10) : ''
}

function pluralize (n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function render (report) {
  const lines = []
  const repos = [...report.repos].sort(
    (a, b) => b.commitCount - a.commitCount || a.name.localeCompare(b.name)
  )
  const totalCommits = repos.reduce((sum, r) => sum + r.commitCount, 0)
  const contributors = new Set()
  for (const r of repos) {
    for (const c of r.commits) contributors.add(c.login || c.author)
  }

  lines.push(`Weekly Summary — ${report.org} (${report.prefix}*)`)
  lines.push(
    `Week of ${report.weekOf}  ·  ${pluralize(repos.length, 'repo')}, ` +
    `${pluralize(totalCommits, 'commit')}, ${pluralize(contributors.size, 'contributor')}`
  )
  lines.push('')

  if (repos.length === 0) {
    lines.push('No activity this week.')
    return lines.join('\n') + '\n'
  }

  for (const repo of repos) {
    lines.push(`## ${repo.name} — ${pluralize(repo.commitCount, 'commit')}`)
    lines.push(`   ${repo.url}`)
    for (const c of repo.commits) {
      const who = c.author || c.login || 'unknown'
      // Squash-merge subjects already end with "(#N)"; only surface PR refs the
      // subject doesn't already mention.
      const extraPrs = c.pulls.filter((n) => !c.subject.includes(`#${n}`))
      const prSuffix = extraPrs.length ? `  (${extraPrs.map((n) => `#${n}`).join(', ')})` : ''
      lines.push(`   - ${c.subject}${prSuffix}  — ${who} [${c.shortSha}] ${shortDate(c.date)}`)
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd() + '\n'
}

function main () {
  const opts = parseArgs(process.argv.slice(2))
  const inPath = resolveInput(opts)

  if (!fs.existsSync(inPath)) {
    console.error(`Input not found: ${inPath}\nRun the scraper first (node scrape.js) or pass --in <path>.`)
    process.exit(1)
  }

  const report = JSON.parse(fs.readFileSync(inPath, 'utf8'))
  const text = render(report)

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true })
    fs.writeFileSync(opts.out, text)
    console.error(`Wrote ${opts.out}`)
  } else {
    process.stdout.write(text)
  }
}

main()
