'use strict'

// Local Monday 00:00:00.000 for the week containing `date`, offset by
// `weeksAgo` weeks (0 = this week). Returns a Date in local time.
function mondayOf (date = new Date(), weeksAgo = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const day = d.getDay() // 0 = Sun ... 6 = Sat
  const daysSinceMonday = (day + 6) % 7 // Mon->0, Sun->6
  d.setDate(d.getDate() - daysSinceMonday - weeksAgo * 7)
  return d
}

// YYYY-MM-DD in local time — used as the week identifier / default filename.
function weekId (date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

module.exports = { mondayOf, weekId }
