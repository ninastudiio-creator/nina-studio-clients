import { daysSince } from './lib'
import { addDays, localDate } from './tasks'

// How much a task asks to be done soon. Higher = sooner.
export function taskScore(task, { projectOwner = {} } = {}) {
  const t = localDate()
  let s = 0
  if (task.priority === 'urgent') s += 100
  else if (task.priority === 'important') s += 20
  else s -= 10
  if (task.due_date) {
    if (task.due_date <= t) s += 80
    else if (task.due_date <= addDays(t, 3)) s += 50
    else if (task.due_date <= addDays(t, 7)) s += 20
  }
  // A client is waiting on Hagar for this project.
  if (task.project_id && projectOwner[task.project_id] === 'me') s += 15
  if (task.advance) s += 5
  // Old tasks rise slowly so nothing is stuck forever.
  s += Math.min(10, (daysSince(task.created_at) || 0) / 3)
  return s
}

// Arms that are behind their weekly marketing goal.
export function marketingBehind(done, goal, weekStart) {
  return ['websites', 'albums'].filter((arm) => {
    const n = done.filter((x) => x.type === 'marketing' && x.arm === arm && x.done_at >= `${weekStart}T00:00:00`).length
    return n < (goal[arm] || 0)
  })
}

// Spreads unscheduled tasks over the days left in the week.
// Never more than `cap` per day, never after a task's due date; urgent ones go first and early.
export function planWeek({ open, days, cap = 4, ctx, behind = [] }) {
  const t = localDate()
  const left = days.filter((d) => d >= t)
  const load = Object.fromEntries(left.map((d) => [d, open.filter((x) => x.planned_for === d).length]))
  if (left.includes(t)) load[t] += open.filter((x) => x.in_focus && x.planned_for !== t).length

  // Marketing of an arm that is behind gets a push, so it actually lands in the week.
  const boost = (x) => (x.type === 'marketing' && behind.includes(x.arm) ? 40 : 0)
  const pool = open
    .filter((x) => !x.planned_for && !x.in_focus)
    .map((x) => ({ x, s: taskScore(x, ctx) + boost(x) }))
    .sort((a, b) => b.s - a.s)

  // Each day is half morning, half afternoon.
  const half = Math.ceil(cap / 2)
  const amLoad = Object.fromEntries(
    left.map((d) => [d, open.filter((x) => x.planned_for === d && (x.day_part || 'am') === 'am').length])
  )
  const plan = {}
  for (const { x } of pool) {
    const allowed = left.filter((d) => load[d] < cap && (!x.due_date || d <= x.due_date))
    if (!allowed.length) continue
    // Urgent: the first free day. Everything else: the lightest day, earliest on a tie.
    const day =
      x.priority === 'urgent' ? allowed[0] : allowed.reduce((best, d) => (load[d] < load[best] ? d : best), allowed[0])
    const part = amLoad[day] < half ? 'am' : 'pm'
    if (part === 'am') amLoad[day] += 1
    plan[x.id] = { day, part }
    load[day] += 1
  }
  return plan
}
