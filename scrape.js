'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { ghNdjson } = require('./lib/gh')
const { mondayOf, weekId } = require('./lib/week')

const DEFAULTS = {
  org: 'holepunchto',
  prefix: 'bare-',
  weeksAgo: 0,
  concurrency: 5
}

function parseArgs (argv) {
  const opts = { ...DEFAULTS, since: null, out: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    switch (arg) {
      case '--org': opts.org = next(); break
      case '--prefix': opts.prefix = next(); break
      case '--since': opts.since = next(); break
      case '--weeks-ago': opts.weeksAgo = parseInt(next(), 10) || 0; break
      case '--out': opts.out = next(); break
      case '--concurrency': opts.concurrency = parseInt(next(), 10) || DEFAULTS.concurrency; break
      case '-h':
      case '--help':
        printHelp()
        process.exit(0)
        break
      default:
        console.error(`Unknown argument: ${arg}`)
        printHelp()
        process.exit(1)
    }
  }
  return opts
}

function printHelp () {
  console.error(`Usage: node scrape.js [options]

Scrape commits (default branch) that landed since Monday for every repo in an
org whose name starts with a prefix, and write a JSON report.

Options:
  --org <name>         GitHub org (default: ${DEFAULTS.org})
  --prefix <str>       Repo name prefix filter (default: ${DEFAULTS.prefix})
  --since <iso>        Override the start timestamp (default: this week's Monday 00:00 local)
  --weeks-ago <n>      Report the week N weeks back (default: ${DEFAULTS.weeksAgo})
  --out <path>         Output file (default: data/<monday>-<org>-<prefix>.json)
  --concurrency <n>    Repos processed in parallel (default: ${DEFAULTS.concurrency})
  -h, --help           Show this help
`)
}

// Run async workers over items with bounded concurrency, preserving order.
async function mapPool (items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  async function runner () {
    while (next < items.length) {
      const i = next++
      results[i] = await worker(items[i], i)
    }
  }
  const runners = []
  for (let i = 0; i < Math.min(limit, items.length); i++) runners.push(runner())
  await Promise.all(runners)
  return results
}

// Make a prefix safe + tidy for use in a filename: collapse any run of
// non-alphanumeric chars to "_" and trim the ends. "bare-" -> "bare",
// "bare-http" -> "bare_http", "" -> "all".
function fsSafePrefix (prefix) {
  return prefix.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'all'
}

function splitMessage (message) {
  const nl = message.indexOf('\n')
  if (nl === -1) return { subject: message.trim(), body: '' }
  return {
    subject: message.slice(0, nl).trim(),
    body: message.slice(nl + 1).trim()
  }
}

async function collectRepo (org, repo, sinceIso) {
  const commitsRaw = await ghNdjson(
    `/repos/${org}/${repo.name}/commits?sha=${encodeURIComponent(repo.defaultBranch)}&since=${encodeURIComponent(sinceIso)}&per_page=100`,
    '.[] | {sha: .sha, message: .commit.message, name: .commit.author.name, login: .author.login, date: .commit.author.date, url: .html_url}'
  )

  if (commitsRaw.length === 0) return null

  const pullsByNumber = new Map()

  const commits = await mapPool(commitsRaw, 5, async (c) => {
    const { subject, body } = splitMessage(c.message || '')
    let prs = []
    try {
      prs = await ghNdjson(
        `/repos/${org}/${repo.name}/commits/${c.sha}/pulls`,
        '.[] | {number: .number, title: .title, body: .body, url: .html_url, state: .state, mergedAt: .merged_at}'
      )
    } catch (err) {
      console.error(`  warn: could not fetch PRs for ${repo.name}@${c.sha.slice(0, 7)}: ${err.message}`)
    }
    for (const pr of prs) {
      if (!pullsByNumber.has(pr.number)) pullsByNumber.set(pr.number, pr)
    }
    return {
      sha: c.sha,
      shortSha: c.sha.slice(0, 7),
      subject,
      body,
      message: c.message,
      author: c.name,
      login: c.login,
      date: c.date,
      url: c.url,
      pulls: prs.map((pr) => pr.number)
    }
  })

  return {
    name: repo.name,
    url: repo.url,
    defaultBranch: repo.defaultBranch,
    commitCount: commits.length,
    commits,
    pulls: [...pullsByNumber.values()].sort((a, b) => a.number - b.number)
  }
}

async function main () {
  const opts = parseArgs(process.argv.slice(2))
  const monday = mondayOf(new Date(), opts.weeksAgo)
  const sinceIso = opts.since || monday.toISOString()
  const weekOf = weekId(monday)
  const outPath = opts.out || path.join('data', `${weekOf}-${opts.org}-${fsSafePrefix(opts.prefix)}.json`)

  console.error(`Scanning ${opts.org} repos starting with "${opts.prefix}" since ${sinceIso} ...`)

  // Enumerate EVERY repo, then filter by prefix locally — we deliberately do not
  // use the Search API (caps at 1000 results) or rely on any sort order, so no
  // repo can be dropped by ordering. `gh api --paginate` walks all pages via the
  // Link header (verified: 1130 pages-worth of repos at per_page=100, no cap).
  // `type=all` returns every repo the token can see = all public repos ∪ the
  // private repos this account has access to; org-wide private repos the token
  // cannot access are unlisted by any endpoint (a permissions boundary, not a
  // pagination gap).
  const allRepos = await ghNdjson(
    `/orgs/${opts.org}/repos?per_page=100&type=all`,
    '.[] | {name: .name, defaultBranch: .default_branch, url: .html_url, archived: .archived}'
  )

  const matching = allRepos.filter(
    (r) => r.name.startsWith(opts.prefix) && !r.archived
  )
  console.error(`Found ${matching.length} matching repo(s) (of ${allRepos.length} total).`)

  const collected = await mapPool(matching, opts.concurrency, async (repo) => {
    const result = await collectRepo(opts.org, repo, sinceIso)
    console.error(`  ${repo.name}: ${result ? result.commitCount : 0} commit(s)`)
    return result
  })

  const repos = collected.filter(Boolean)
  const totalCommits = repos.reduce((sum, r) => sum + r.commitCount, 0)

  const report = {
    generatedAt: new Date().toISOString(),
    org: opts.org,
    prefix: opts.prefix,
    since: sinceIso,
    weekOf,
    repos
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')

  console.error(
    `\nDone. ${repos.length} repo(s) with activity, ${totalCommits} commit(s) total.\nWrote ${outPath}`
  )
}

main().catch((err) => {
  console.error(err.stack || err.message)
  process.exit(1)
})
