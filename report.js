'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { mondayOf, weekId } = require('./lib/week')
const { findInputs } = require('./lib/inputs')

const DEFAULTS = { weeksAgo: 0, dataDir: 'data' }

function parseArgs (argv) {
  const opts = { ...DEFAULTS, in: null, out: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    switch (arg) {
      case '--in': opts.in = next(); break
      case '--out': opts.out = next(); break
      case '--data-dir': opts.dataDir = next(); break
      case '--weeks-ago': opts.weeksAgo = parseInt(next(), 10) || 0; break
      case '-h':
      case '--help':
        printHelp()
        process.exit(0)
        break
      default:
        // Allow a bare positional path as a single explicit input file.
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

Render a plain-text weekly summary, grouped by repo. By default it combines
every scraped JSON file for the target week (data/<monday>-*.json) into one
report, so multiple org/prefix runs on the same date are merged.

Options:
  --in <path>       Render a single explicit JSON file instead of the whole week
  --weeks-ago <n>   Which week to report (default: ${DEFAULTS.weeksAgo})
  --data-dir <dir>  Directory holding scraped JSON (default: ${DEFAULTS.dataDir})
  --out <path>      Write report to a file (default: stdout)
  -h, --help        Show this help
`)
}

function shortDate (iso) {
  return iso ? iso.slice(0, 10) : ''
}

function pluralize (n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// Repo blocks for one source (a single scraped JSON report), sorted by activity.
function renderSource (report) {
  const lines = []
  const repos = [...report.repos].sort(
    (a, b) => b.commitCount - a.commitCount || a.name.localeCompare(b.name)
  )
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
  return lines
}

function sourceStats (report) {
  const commits = report.repos.reduce((sum, r) => sum + r.commitCount, 0)
  const contributors = new Set()
  for (const r of report.repos) {
    for (const c of r.commits) contributors.add(c.login || c.author)
  }
  return { repos: report.repos.length, commits, contributors }
}

function render (reports) {
  const weekOf = reports[0].weekOf
  const lines = []

  // Overall roll-up across every source.
  const allContributors = new Set()
  let totalRepos = 0
  let totalCommits = 0
  for (const r of reports) {
    const s = sourceStats(r)
    totalRepos += s.repos
    totalCommits += s.commits
    for (const c of s.contributors) allContributors.add(c)
  }

  lines.push(`Weekly Summary — Week of ${weekOf}`)
  const summaryBits = [
    pluralize(totalRepos, 'repo'),
    pluralize(totalCommits, 'commit'),
    pluralize(allContributors.size, 'contributor')
  ]
  if (reports.length > 1) summaryBits.unshift(pluralize(reports.length, 'source'))
  lines.push(summaryBits.join(' · '))
  lines.push('')

  const multi = reports.length > 1
  for (const report of reports) {
    const s = sourceStats(report)
    if (multi) {
      const divider = '─'.repeat(48)
      lines.push(divider)
      lines.push(`${report.org} (${report.prefix}*) — ${pluralize(s.repos, 'repo')}, ${pluralize(s.commits, 'commit')}`)
      lines.push(divider)
      lines.push('')
    } else {
      // Single source: fold org/prefix into the header line instead of a divider.
      lines[0] = `Weekly Summary — ${report.org} (${report.prefix}*)`
      lines[1] = `Week of ${weekOf}  ·  ${lines[1]}`
    }
    if (s.repos === 0) {
      lines.push(`No activity for ${report.prefix}* this week.`)
      lines.push('')
      continue
    }
    lines.push(...renderSource(report))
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
  const text = render(reports)

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true })
    fs.writeFileSync(opts.out, text)
    console.error(`Wrote ${opts.out} (${inputs.length} source${inputs.length === 1 ? '' : 's'})`)
  } else {
    process.stdout.write(text)
  }
}

main()
