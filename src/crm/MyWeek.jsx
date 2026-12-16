import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { daysSince, isLate, money, shortDate, stageOf, useStages } from './lib'
import { parseTask } from './quickAdd'
import { marketingBehind, planWeek, taskScore } from './planning'
import {
  ARMS,
  PRIORITIES,
  TASK_FIELDS,
  TYPES,
  TaskRow,
  TaskModal,
  TaskTag,
  addDays,
  dayName,
  formatMinutes,
  localDate,
  useProjectStages,
  whenText,
} from './tasks'

const DAY_NAMES = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
const FULL_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const ARM_KEYS = Object.keys(ARMS)
const TYPE_KEYS = Object.keys(TYPES)
const PRIORITY_KEYS = Object.keys(PRIORITIES)
const FOCUS_ENOUGH = 5

const sundayOf = (iso) => addDays(iso, -new Date(`${iso}T12:00:00`).getDay())
const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length]

function greeting() {
  const h = new Date().getHours()
  if (h < 12) return 'בוקר טוב'
  if (h < 17) return 'צהריים טובים'
  return 'ערב טוב'
}

// Putting a task on today: morning or afternoon by the time now.
const toToday = () => ({ planned_for: localDate(), day_part: new Date().getHours() < 13 ? 'am' : 'pm', in_focus: false })

async function updateTask(id, fields) {
  const { error } = await supabase.from('tasks').update(fields).eq('id', id)
  if (error) alert('השמירה נכשלה')
}

export default function MyWeek() {
  const t = localDate()
  const thisSunday = sundayOf(t)
  const [weekStart, setWeekStart] = useState(thisSunday)
  const [open, setOpen] = useState(null)
  const [done, setDone] = useState([])
  const [projects, setProjects] = useState([])
  const [orders, setOrders] = useState([])
  const [goal, setGoal] = useState({ websites: 3, albums: 2 })
  const [leads, setLeads] = useState([])
  const [payments, setPayments] = useState([])
  const [finished, setFinished] = useState([])
  const projectStages = useProjectStages()
  const albumStages = useStages()

  const load = useCallback(async () => {
    const from = weekStart < thisSunday ? weekStart : thisSunday
    const [o, d, p, ord, g, l, pay, fin] = await Promise.all([
      supabase.from('tasks').select(TASK_FIELDS).eq('status', 'open').order('position').order('created_at'),
      supabase.from('tasks').select(TASK_FIELDS).eq('status', 'done').gte('done_at', `${from}T00:00:00`),
      supabase
        .from('projects')
        .select('id, client_id, arm, name, stage, stage_since, clients(name)')
        .eq('status', 'active'),
      supabase
        .from('orders')
        .select('id, client_id, stage, stage_since, flag, topic, product, clients(name)')
        .neq('stage', 'closed'),
      supabase.from('crm_settings').select('value').eq('key', 'marketing_goal').maybeSingle(),
      supabase
        .from('leads')
        .select('id, client_id, name, stage, stage_since, last_contact_at')
        .in('stage', ['new', 'talking', 'offer_sent']),
      supabase
        .from('project_payments')
        .select('id, project_id, label, amount, due_date, paid_at, projects(name, client_id, status, clients(name))')
        .is('paid_at', null)
        .lte('due_date', localDate()),
      // Work already ticked off, so an order/lead/payment still waiting does not come back as a new task.
      supabase
        .from('tasks')
        .select('order_id, lead_id, payment_id, stage, done_at')
        .eq('status', 'done')
        .gte('done_at', `${addDays(localDate(), -90)}T00:00:00`)
        .or('order_id.not.is.null,lead_id.not.is.null,payment_id.not.is.null'),
    ])
    setFinished(fin.data || [])
    setLeads(l.data || [])
    setPayments((pay.data || []).filter((x) => x.projects?.status !== 'dropped'))
    setOpen(o.data || [])
    setDone(d.data || [])
    setProjects(p.data || [])
    setOrders(ord.data || [])
    if (g.data?.value) setGoal(g.data.value)
  }, [weekStart, thisSunday])

  useEffect(() => {
    load()
  }, [load])

  const now = new Date()
  const loading = !open || !projectStages || !albumStages
  const projectOwner = Object.fromEntries(projects.map((p) => [p.id, stageOf(projectStages, p.stage)?.owner]))
  const ctx = { projectOwner }
  const behind = marketingBehind(done, goal, thisSunday)
  const derived = loading
    ? []
    : buildDerived({ open, finished, orders, albumStages, leads, payments, projects, projectStages })

  return (
    <CrmLayout>
      <h1>{greeting()} הגר</h1>
      <p className="sub">
        יום {FULL_DAYS[now.getDay()]}, {now.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}
      </p>

      <QuickAdd projects={projects} orders={orders} leads={leads} onAdded={load} />

      {loading ? (
        <p>טוען...</p>
      ) : (
        <>
          <Focus open={open} derived={derived} ctx={ctx} behind={behind} onChange={load} />

          <WeekBoard
            weekStart={weekStart}
            setWeekStart={setWeekStart}
            thisSunday={thisSunday}
            open={open}
            done={done}
            ctx={ctx}
            behind={behind}
            onChange={load}
          />

          <AllTasks open={open} derived={derived} ctx={ctx} onChange={load} />

          <div className="week-cards">
            <Waiting projects={projects} projectStages={projectStages} orders={orders} albumStages={albumStages} />
            <MarketingGoal open={open} done={done} weekStart={thisSunday} goal={goal} setGoal={setGoal} onChange={load} />
            <Balance done={done} weekStart={thisSunday} />
          </div>
        </>
      )}
    </CrmLayout>
  )
}

/* ---------- Quick add: one sentence ---------- */

// What a new task can be linked to: website projects, album clients with an open order, open leads.
function linkTargets(projects, orders, leads) {
  const seen = new Set()
  const albumClients = orders.filter((o) => o.client_id && !seen.has(o.client_id) && seen.add(o.client_id))
  return [
    ...projects.map((p) => ({
      label: p.clients?.name || p.name,
      names: [p.name, p.clients?.name],
      arm: p.arm || 'websites',
      fields: { project_id: p.id, client_id: p.client_id, stage: p.stage },
    })),
    ...albumClients.map((o) => ({
      label: o.clients?.name,
      names: [o.clients?.name],
      arm: 'albums',
      fields: { client_id: o.client_id, order_id: o.id },
    })),
    ...leads.map((l) => ({ label: `ליד: ${l.name}`, names: [l.name], arm: 'albums', fields: { lead_id: l.id, client_id: l.client_id } })),
  ]
}

function QuickAdd({ projects, orders, leads, onAdded }) {
  const [text, setText] = useState('')
  const [over, setOver] = useState({})
  const [saving, setSaving] = useState(false)
  const parsed = text.trim() ? { ...parseTask(text, linkTargets(projects, orders, leads)), ...over } : null

  async function submit(e) {
    e.preventDefault()
    if (!parsed?.title?.trim()) return
    setSaving(true)
    const f = parsed.target?.fields || {}
    const { error } = await supabase.from('tasks').insert({
      title: parsed.title.trim(),
      arm: parsed.arm,
      type: parsed.type,
      priority: parsed.priority,
      planned_for: parsed.planned_for,
      day_part: parsed.planned_for ? parsed.day_part || (parsed.planned_for === localDate() && new Date().getHours() >= 13 ? 'pm' : 'am') : null,
      due_date: parsed.due_date,
      notes: parsed.notes || '',
      project_id: f.project_id || null,
      client_id: f.client_id || null,
      order_id: f.order_id || null,
      lead_id: f.lead_id || null,
      stage: f.stage || null,
    })
    setSaving(false)
    if (error) return alert('השמירה נכשלה')
    setText('')
    setOver({})
    onAdded()
  }

  const days = parsed ? [null, localDate(), addDays(localDate(), 1), addDays(localDate(), 2), addDays(localDate(), 3)] : []
  const dayLabel = (d) => {
    if (!d) return 'בלי יום'
    if (d === localDate()) return 'היום'
    if (d === addDays(localDate(), 1)) return 'מחר'
    return `יום ${DAY_NAMES[new Date(`${d}T12:00:00`).getDay()]} · ${shortDate(d)}`
  }

  return (
    <section className="card quick-add">
      <form onSubmit={submit}>
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (!e.target.value) setOver({})
          }}
          placeholder="משימה חדשה, במשפט אחד. למשל: מחר בבוקר לענות למייל של סארו, או: ריל ביום רביעי קשור לאלבומים"
          aria-label="משימה חדשה במשפט אחד"
        />
        <button className="btn btn-primary" disabled={saving || !parsed?.title}>
          הוספה
        </button>
      </form>
      {parsed && (
        <div className="qa-preview">
          <label className="qa-title">
            <span className="muted">שם המשימה:</span>
            <input type="text" value={parsed.title} onChange={(e) => setOver({ ...over, title: e.target.value })} aria-label="שם המשימה" />
          </label>
          <button type="button" className="qa-tag" onClick={() => setOver({ ...over, arm: cycle(ARM_KEYS, parsed.arm) })} title="לשנות תחום">
            <TaskTag arm={parsed.arm} type={parsed.type} />
          </button>
          <button type="button" className="chip" onClick={() => setOver({ ...over, type: cycle(TYPE_KEYS, parsed.type) })}>
            סוג: {TYPES[parsed.type]}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              const i = days.indexOf(parsed.planned_for)
              setOver({ ...over, planned_for: days[(i + 1) % days.length] ?? null })
            }}
          >
            {dayLabel(parsed.planned_for)}
          </button>
          <button
            type="button"
            className={`chip ${parsed.priority === 'urgent' ? 'urgent' : ''}`}
            onClick={() => setOver({ ...over, priority: cycle(PRIORITY_KEYS, parsed.priority) })}
          >
            {PRIORITIES[parsed.priority]}
          </button>
          {parsed.day_part && parsed.planned_for && <span className="chip">{parsed.day_part === 'pm' ? 'אחה״צ' : 'בוקר'}</span>}
          {parsed.due_date && (
            <button type="button" className="chip" onClick={() => setOver({ ...over, due_date: null })} title="להוריד את המועד">
              עד {shortDate(parsed.due_date)} ✕
            </button>
          )}
          {parsed.target && (
            <button type="button" className="chip on" onClick={() => setOver({ ...over, target: null })} title="לבטל את הקישור">
              🔗 {parsed.target.label} ✕
            </button>
          )}
          {parsed.notes && <span className="muted small">{parsed.notes}</span>}
          <span className="muted small">· לחיצה על תגית משנה אותה</span>
        </div>
      )}
    </section>
  )
}

/* ---------- Work that comes from elsewhere: orders, leads, payments, projects ---------- */

const LEAD_LATE = { new: 1, talking: 5, offer_sent: 4 }

// Everything where the ball is with Hagar but no task exists yet. Shown like tasks;
// the first time she plans one, it becomes a real task (and closes itself when the source moves on).
function buildDerived({ open, finished = [], orders, albumStages, leads, payments, projects, projectStages }) {
  const t = localDate()
  const has = (key) => new Set(open.map((x) => x[key]).filter(Boolean))
  const withOrder = has('order_id')
  const withLead = has('lead_id')
  const withPayment = has('payment_id')
  const withProject = has('project_id')
  const items = []

  for (const o of orders) {
    const stage = stageOf(albumStages, o.stage)
    if (o.flag === 'hold' || stage?.owner !== 'me' || withOrder.has(o.id)) continue
    // Already done for this stage: waits for the order to move on, not suggested again.
    if (finished.some((x) => x.order_id === o.id && (x.stage === o.stage || (!x.stage && x.done_at >= o.stage_since)))) continue
    items.push({
      id: `o:${o.id}`,
      title: `${o.clients?.name || 'הזמנה'} — ${stage?.label || o.stage}`,
      arm: 'albums',
      type: 'client',
      priority: o.stage === 'awaiting_print' ? 'urgent' : 'important',
      created_at: o.stage_since,
      late: isLate(albumStages, o),
      note: `מההזמנה · ${daysSince(o.stage_since)} ימים בשלב`,
      link: `/crm/clients/${o.client_id}`,
      insert: { order_id: o.id, client_id: o.client_id, stage: o.stage },
    })
  }

  for (const l of leads) {
    const since = l.last_contact_at || l.stage_since
    const days = daysSince(since)
    if (!(l.stage in LEAD_LATE) || days <= LEAD_LATE[l.stage] || withLead.has(l.id)) continue
    if (finished.some((x) => x.lead_id === l.id && x.done_at >= addDays(localDate(), -LEAD_LATE[l.stage]))) continue
    items.push({
      id: `l:${l.id}`,
      title: `לחזור ל${l.name || 'ליד'}`,
      arm: 'albums',
      type: 'client',
      priority: 'important',
      created_at: since,
      late: true,
      note: `ליד · ${days} ימים בלי קשר`,
      link: '/crm/leads',
      insert: { lead_id: l.id, client_id: l.client_id },
    })
  }

  for (const p of payments) {
    if (p.paid_at || !p.due_date || p.due_date > t || withPayment.has(p.id)) continue
    // Asked for it already: wait a week before asking again.
    if (finished.some((x) => x.payment_id === p.id && x.done_at >= addDays(t, -7))) continue
    const client = p.projects?.clients?.name || p.projects?.name
    items.push({
      id: `p:${p.id}`,
      title: `לבקש תשלום: ${p.label}${client ? ` · ${client}` : ''}`,
      arm: 'websites',
      type: 'money',
      priority: 'important',
      created_at: p.due_date,
      late: true,
      note: `${money(p.amount)} · היה אמור להגיע ב-${shortDate(p.due_date)}`,
      link: p.projects?.client_id ? `/websites/${p.projects.client_id}` : null,
      insert: { payment_id: p.id, project_id: p.project_id, client_id: p.projects?.client_id },
    })
  }

  for (const p of projects) {
    const stage = stageOf(projectStages, p.stage)
    if (p.arm !== 'websites' || stage?.owner !== 'me' || withProject.has(p.id)) continue
    items.push({
      id: `j:${p.id}`,
      title: `${p.clients?.name || p.name} — מה הצעד הבא?`,
      arm: 'websites',
      type: 'client',
      priority: 'important',
      created_at: p.stage_since,
      late: false,
      note: `שלב ${stage?.label} · אין משימה פתוחה`,
      link: `/websites/${p.client_id}`,
      insert: { project_id: p.id, client_id: p.client_id, stage: p.stage },
    })
  }

  return items.map((x) => ({ ...x, virtual: true, status: 'open', planned_for: null, in_focus: false }))
}

// Turns a derived item into a real task, or updates a task.
async function saveTask(item, fields) {
  if (item.virtual) {
    const { error } = await supabase.from('tasks').insert({
      title: item.title,
      arm: item.arm,
      type: item.type,
      priority: item.priority,
      source: 'auto',
      ...item.insert,
      ...fields,
    })
    if (error) alert('השמירה נכשלה')
  } else await updateTask(item.id, fields)
}

// Drag state lives here: the page is one screen, and derived items carry more than an id.
let dragging = null

// Puts a task in a day and part of day, before another task (or last), and renumbers that slot.
async function placeTask(item, day, part, beforeId, slotTasks) {
  const rest = slotTasks.filter((x) => x.id !== item.id)
  const at = beforeId ? Math.max(0, rest.findIndex((x) => x.id === beforeId)) : rest.length
  const order = [...rest.slice(0, at), item, ...rest.slice(at)]
  await Promise.all(
    order.map((x, i) =>
      x === item
        ? saveTask(item, { planned_for: day, day_part: part, position: i })
        : x.position === i
          ? null
          : supabase.from('tasks').update({ position: i }).eq('id', x.id)
    )
  )
}

const slotOf = (x) => x.day_part || 'am'
const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.created_at || '').localeCompare(b.created_at || '')

/* ---------- Focus for today ---------- */

// The next working day (Friday and Saturday skip to Sunday).
function nextWorkday(iso) {
  let d = addDays(iso, 1)
  while ([5, 6].includes(new Date(`${d}T12:00:00`).getDay())) d = addDays(d, 1)
  return d
}

function Focus({ open, derived, ctx, behind, onChange }) {
  const t = localDate()
  const [skipped, setSkipped] = useState([])
  const [hidden, setHidden] = useState(() => localStorage.getItem('focus-suggest-hidden') === t)
  const [closing, setClosing] = useState(false)
  const focus = open
    .filter((x) => x.in_focus || (x.planned_for && x.planned_for <= t))
    // Same order as today's column on the board: left over from earlier days, then morning, then afternoon.
    .sort(
      (a, b) =>
        (a.planned_for === t ? 1 : 0) - (b.planned_for === t ? 1 : 0) ||
        (slotOf(a) === 'am' ? 0 : 1) - (slotOf(b) === 'am' ? 0 : 1) ||
        byPosition(a, b)
    )
  const partOf = (x) => (x.planned_for && x.planned_for < t ? 'late' : slotOf(x))
  const PART_LABEL = { late: 'נשאר מימים קודמים', am: 'בוקר', pm: 'אחה״צ' }

  // Suggestion: unscheduled tasks and derived work by score; one marketing task for an arm behind its goal.
  const usedArms = new Set()
  const items = [...open.filter((x) => !x.in_focus && !x.planned_for), ...derived]
    .filter((x) => !skipped.includes(x.id))
    .map((x) => {
      let s = taskScore(x, ctx) + (x.late ? 40 : 0)
      if (x.type === 'marketing' && behind.includes(x.arm) && !usedArms.has(x.arm)) {
        usedArms.add(x.arm)
        s += 60
      }
      return { x, s }
    })
  const slots = Math.max(0, FOCUS_ENOUGH - focus.length)
  const picks = items.sort((a, b) => b.s - a.s).slice(0, slots).map(({ x }) => x)
  const showSuggest = !hidden && focus.length < 3 && picks.length > 0
  const evening = new Date().getHours() >= 17
  const next = nextWorkday(t)

  const why = (x) => {
    if (x.virtual) return x.note
    if (x.priority === 'urgent') return 'דחוף'
    if (x.due_date && x.due_date <= addDays(t, 3)) return `מועד: ${shortDate(x.due_date)}`
    if (x.type === 'marketing' && behind.includes(x.arm)) return 'להשלים את יעד השיווק'
    if (x.project_id && ctx.projectOwner[x.project_id] === 'me') return 'הלקוחה מחכה לך'
    return PRIORITIES[x.priority]
  }

  async function moveRestToTomorrow() {
    setClosing(true)
    await Promise.all(focus.map((x) => supabase.from('tasks').update({ planned_for: next, in_focus: false }).eq('id', x.id)))
    setClosing(false)
    onChange()
  }

  return (
    <section className="card week-focus">
      <div className="section-head">
        <h3>הפוקוס של היום</h3>
        <span className={`muted ${focus.length > FOCUS_ENOUGH ? 'late-text' : ''}`}>
          {focus.length === 0
            ? ''
            : `${focus.length} משימות${focus.length > FOCUS_ENOUGH ? ' · זה הרבה, אולי להזיז משהו למחר' : ` · עד ${FOCUS_ENOUGH} זה מספיק`}`}
        </span>
      </div>

      {focus.length === 0 && !showSuggest && <p className="muted">גוררים משימה לעמודת היום בלוז, או לוחצים עליה ובוחרים "היום".</p>}
      <div className="focus-list">
        {focus.map((x, i) => (
          <div key={x.id} className="focus-item">
            {(i === 0 || partOf(x) !== partOf(focus[i - 1])) && <div className="focus-part">{PART_LABEL[partOf(x)]}</div>}
            <div className="focus-line">
            <TaskRow task={x} onChange={onChange} />
            <button
              className="link-btn small"
              title="להוציא מהפוקוס של היום"
              onClick={async () => {
                await updateTask(x.id, { in_focus: false, planned_for: null })
                onChange()
              }}
            >
              לא היום
            </button>
            </div>
          </div>
        ))}
      </div>

      {evening && focus.length > 0 && (
        <div className="day-close">
          <span>
            <b>סגירת יום:</b> נשארו {focus.length} משימות פתוחות.
          </span>
          <button className="btn btn-secondary btn-sm" disabled={closing} onClick={moveRestToTomorrow}>
            להעביר את מה שנשאר ל{next === addDays(t, 1) ? 'מחר' : `יום ${DAY_NAMES[new Date(`${next}T12:00:00`).getDay()]}`}
          </button>
        </div>
      )}

      {showSuggest && (
        <div className="suggest-box">
          <div className="suggest-head">
            <b>הצעה להיום</b>
            <span className="muted small">לפי דחיפות, מועדים, מי מחכה לך ויעד השיווק</span>
          </div>
          {picks.map((x) => (
            <div key={x.id} className="suggestion">
              <TaskTag arm={x.arm} type={x.type} small />
              <span className="suggestion-title">{x.title}</span>
              <span className={`small ${x.late ? 'late-text' : 'muted'}`}>{why(x)}</span>
              <span className="suggestion-actions">
                <button
                  className="chip"
                  onClick={async () => {
                    await saveTask(x, toToday())
                    onChange()
                  }}
                >
                  + להיום
                </button>
                <button className="link-btn small" onClick={() => setSkipped([...skipped, x.id])} aria-label="לא היום">
                  ✕
                </button>
              </span>
            </div>
          ))}
          <div className="suggest-foot">
            <button
              className="btn btn-primary btn-sm"
              onClick={async () => {
                for (const x of picks) await saveTask(x, toToday())
                onChange()
              }}
            >
              לקבל את כל ההצעה
            </button>
            <button
              className="link-btn small"
              onClick={() => {
                localStorage.setItem('focus-suggest-hidden', t)
                setHidden(true)
              }}
            >
              לא עכשיו
            </button>
          </div>
        </div>
      )}
      {hidden && focus.length < 3 && picks.length > 0 && (
        <button
          className="link-btn small"
          onClick={() => {
            localStorage.removeItem('focus-suggest-hidden')
            setHidden(false)
          }}
        >
          להציג הצעה להיום
        </button>
      )}
    </section>
  )
}

/* ---------- Waiting on others ---------- */

function Waiting({ projects, projectStages, orders, albumStages }) {
  const web = projects
    .filter((p) => p.arm === 'websites' && stageOf(projectStages, p.stage)?.owner === 'client')
    .map((p) => {
      const s = stageOf(projectStages, p.stage)
      const days = daysSince(p.stage_since)
      return { p, s, days, late: s?.late_days && days > s.late_days }
    })
    .sort((a, b) => b.days - a.days)
  const albumOwner = (o) => stageOf(albumStages, o.stage)?.owner
  const live = orders.filter((o) => o.flag !== 'hold')
  const atClient = live.filter((o) => albumOwner(o) === 'client')
  const printing = live.filter((o) => o.stage === 'printing')
  const shipping = live.filter((o) => o.stage === 'shipping')
  const lateAlbums = live.filter((o) => ['client', 'neutral'].includes(albumOwner(o)) && isLate(albumStages, o)).slice(0, 4)

  return (
    <section className="card">
      <h3>מחכה לאחרים</h3>
      <p className="muted small" style={{ marginTop: -6 }}>לא דורש ממך פעולה, רק לשים עין</p>
      {web.map(({ p, s, days, late }) => (
        <Link key={p.id} to={`/websites/${p.client_id}`} className="waiting-row">
          <span className="arm-dot" style={{ background: ARMS.websites.color }} />
          <span className="name">{p.clients?.name || p.name}</span>
          <span className={late ? 'late-text small' : 'muted small'}>
            {s?.label} · {days} ימים
          </span>
        </Link>
      ))}
      {lateAlbums.map((o) => (
        <Link key={o.id} to={`/crm/clients/${o.client_id}`} className="waiting-row">
          <span className="arm-dot" style={{ background: ARMS.albums.color }} />
          <span className="name">{o.clients?.name}</span>
          <span className="late-text small">
            {stageOf(albumStages, o.stage)?.label} · {daysSince(o.stage_since)} ימים
          </span>
        </Link>
      ))}
      <Link to="/crm" className="waiting-row summary">
        <span className="arm-dot" style={{ background: ARMS.albums.color }} />
        <span className="muted small">
          אלבומים: {atClient.length} אצל לקוחות · {printing.length} בדפוס · {shipping.length} במשלוח
        </span>
      </Link>
    </section>
  )
}

/* ---------- Weekly marketing goal, made of the marketing tasks themselves ---------- */

function MarketingGoal({ open, done, weekStart, goal, setGoal, onChange }) {
  const weekEnd = addDays(weekStart, 6)
  const weekDays = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i))
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(null)
  const [title, setTitle] = useState('')

  async function saveGoal(arm, value) {
    const next = { ...goal, [arm]: Math.max(0, Number(value) || 0) }
    setGoal(next)
    setEditing(null)
    await supabase.from('crm_settings').upsert({ key: 'marketing_goal', value: next, updated_at: new Date().toISOString() })
  }

  async function add(arm) {
    if (!title.trim()) return
    const { error } = await supabase
      .from('tasks')
      .insert({ title: title.trim(), arm, type: 'marketing', priority: 'important' })
    if (error) return alert('השמירה נכשלה')
    setTitle('')
    setAdding(null)
    onChange()
  }

  return (
    <section className="card marketing-card">
      <h3>שיווק השבוע</h3>
      {['websites', 'albums'].map((arm) => {
        const isMk = (x) => x.type === 'marketing' && x.arm === arm
        const did = done.filter((x) => isMk(x) && x.done_at >= `${weekStart}T00:00:00`)
        const planned = open.filter(
          (x) => isMk(x) && (x.in_focus || (x.planned_for && x.planned_for <= weekEnd))
        )
        const pool = open.filter((x) => isMk(x) && !x.in_focus && !x.planned_for)
        const g = goal[arm] || 0
        const n = did.length
        return (
          <div key={arm} className="mk-arm">
            <div className="mk-head">
              <TaskTag arm={arm} type="marketing" />
              {editing === arm ? (
                <span className="mk-goal-edit">
                  יעד:
                  <input
                    type="number"
                    min="0"
                    defaultValue={g}
                    autoFocus
                    onBlur={(e) => saveGoal(arm, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && saveGoal(arm, e.target.value)}
                    aria-label="יעד שבועי"
                  />
                </span>
              ) : (
                <button className="mk-count" onClick={() => setEditing(arm)} title="לשנות את היעד השבועי">
                  {n} מתוך {g} בוצעו {g > 0 && n >= g ? '✓' : ''}
                </button>
              )}
            </div>
            <div className="goal-bar">
              <span style={{ width: `${g ? Math.min(100, (n / g) * 100) : 0}%`, background: ARMS[arm].color }} />
            </div>
            <div className="mk-tasks">
              {[...did, ...planned].map((x) => (
                <Tile key={x.id} task={x} weekDays={weekDays} onChange={onChange} />
              ))}
              {did.length + planned.length === 0 && (
                <p className="muted small">
                  אין משימת שיווק משובצת השבוע{pool.length > 0 ? ` · ${pool.length} מחכות במאגר` : ''}.
                </p>
              )}
              {did.length + planned.length > 0 && pool.length > 0 && (
                <p className="muted small">עוד {pool.length} במאגר</p>
              )}
            </div>
            {adding === arm ? (
              <form
                className="mk-add"
                onSubmit={(e) => {
                  e.preventDefault()
                  add(arm)
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`משימת שיווק ל${ARMS[arm].label}…`}
                  aria-label="משימת שיווק חדשה"
                />
                <button className="btn btn-primary btn-sm" disabled={!title.trim()}>הוספה</button>
              </form>
            ) : (
              <button className="link-btn small" onClick={() => setAdding(arm)}>+ משימת שיווק</button>
            )}
          </div>
        )
      })}
    </section>
  )
}

/* ---------- Time balance between arms ---------- */

function Balance({ done, weekStart }) {
  const week = done.filter((x) => x.done_at >= `${weekStart}T00:00:00` && x.minutes_spent > 0)
  const total = week.reduce((s, x) => s + x.minutes_spent, 0)
  const byArm = ARM_KEYS.map((arm) => ({
    arm,
    m: week.filter((x) => x.arm === arm).reduce((s, x) => s + x.minutes_spent, 0),
  })).filter((x) => x.m > 0)

  return (
    <section className="card">
      <h3>איזון השבוע</h3>
      {total === 0 ? (
        <p className="muted small">עוד לא נמדד זמן השבוע. כשמסיימים משימה עם טיימר, או עונים "כמה זה לקח", זה יופיע כאן.</p>
      ) : (
        <>
          <div className="balance-bar">
            {byArm.map(({ arm, m }) => (
              <span key={arm} style={{ width: `${(m / total) * 100}%`, background: ARMS[arm].color }} />
            ))}
          </div>
          <div className="balance-legend">
            {byArm.map(({ arm, m }) => (
              <span key={arm}>
                <i style={{ background: ARMS[arm].color }} />
                {ARMS[arm].label} {Math.round((m / total) * 100)}%
              </span>
            ))}
          </div>
          <p className="muted small">סה״כ {formatMinutes(total)} שנמדדו השבוע</p>
        </>
      )}
    </section>
  )
}

/* ---------- Week board: days, each split into morning and afternoon ---------- */

const PARTS = [
  ['am', 'בוקר'],
  ['pm', 'אחה״צ'],
]

function WeekBoard({ weekStart, setWeekStart, thisSunday, open, done, ctx, behind, onChange }) {
  const t = localDate()
  const all = [...open, ...done]
  const friday = addDays(weekStart, 5)
  const hasFriday = all.some((x) => x.planned_for === friday)
  const workDays = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i))
  const days = hasFriday ? [...workDays, friday] : workDays
  const [over, setOver] = useState(null)
  const [plan, setPlan] = useState(null)
  const [saving, setSaving] = useState(false)
  const end = days[days.length - 1]
  const monthName = new Date(`${end}T12:00:00`).toLocaleDateString('he-IL', { month: 'long' })
  const range = `${Number(weekStart.slice(8))}–${Number(end.slice(8))} ב${monthName}`
  const canPlan = workDays[workDays.length - 1] >= t
  const planned = plan ? Object.keys(plan) : []
  const byId = Object.fromEntries(open.map((x) => [x.id, x]))

  useEffect(() => setPlan(null), [weekStart])

  function propose() {
    const p = planWeek({ open, days: workDays, ctx, behind })
    if (!Object.keys(p).length) {
      alert('אין מה לשבץ: אין משימות בלי יום, או שהימים כבר מלאים.')
      return
    }
    setPlan(p)
  }

  async function approve() {
    setSaving(true)
    await Promise.all(
      Object.entries(plan).map(([id, { day, part }]) =>
        supabase.from('tasks').update({ planned_for: day, day_part: part }).eq('id', id)
      )
    )
    setSaving(false)
    setPlan(null)
    onChange()
  }

  const slotTasks = (day, part) =>
    all.filter((x) => x.planned_for === day && slotOf(x) === part).sort(byPosition)

  async function drop(e, day, part, beforeId = null) {
    e.preventDefault()
    e.stopPropagation()
    setOver(null)
    const item = dragging
    dragging = null
    if (!item || item.id === beforeId) return
    await placeTask(item, day, part, beforeId, slotTasks(day, part).filter((x) => x.status === 'open'))
    onChange()
  }

  return (
    <section className="card week-board-card">
      <div className="section-head">
        <h3>הלוז של השבוע</h3>
        <span className="muted small">{range}</span>
        <div className="seg">
          <button onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="שבוע קודם">→</button>
          <button className={weekStart === thisSunday ? 'on' : ''} onClick={() => setWeekStart(thisSunday)}>
            השבוע
          </button>
          <button onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="שבוע הבא">←</button>
        </div>
        {canPlan && !plan && (
          <button className="btn btn-secondary btn-sm" onClick={propose}>
            ✨ שבצי לי את השבוע
          </button>
        )}
      </div>

      {plan && (
        <div className="plan-bar">
          <span>
            <b>הצעת שיבוץ: {planned.length} משימות שעוד לא שובצו.</b> עד 4 ביום, הדחוף קודם, ולא אחרי המועד. לחיצה על
            משימה מקווקוות מוציאה אותה מההצעה.
          </span>
          <button className="btn btn-primary btn-sm" disabled={saving || !planned.length} onClick={approve}>
            לאשר את השיבוץ
          </button>
          <button className="link-btn small" onClick={() => setPlan(null)}>ביטול</button>
        </div>
      )}
      {!plan && (
        <p className="muted small" style={{ marginTop: -4 }}>
          גוררים משימות מהרשימה למטה לבוקר או לאחה״צ, ומסדרים בגרירה גם בתוך היום.
        </p>
      )}

      <div className="week-days">
        {days.map((day) => {
          const tasks = all.filter((x) => x.planned_for === day)
          const doneN = tasks.filter((x) => x.status === 'done').length
          // Tasks worked on this day that went on to another day (or finished later): a faded trace.
          const ghosts = all.filter((x) => (x.worked_days || []).includes(day) && x.planned_for !== day)
          const mins = tasks.reduce((s, x) => s + (x.minutes_spent || 0), 0)
          return (
            <div key={day} className={`week-day ${day === t ? 'today' : ''} ${day < t ? 'past' : ''}`}>
              <div className="week-day-head">
                <b>
                  {DAY_NAMES[new Date(`${day}T12:00:00`).getDay()]}
                  {day === t && ' · היום'}
                </b>
                <span>{Number(day.slice(8))}.{Number(day.slice(5, 7))}</span>
                <small>
                  {tasks.length === 0 ? 'פנוי' : doneN === tasks.length ? `${doneN} בוצעו` : `${tasks.length} משימות`}
                  {mins > 0 && ` · ${formatMinutes(mins)}`}
                </small>
              </div>
              {PARTS.map(([part, label]) => {
                const key = `${day}:${part}`
                const proposed = planned
                  .filter((id) => plan[id].day === day && plan[id].part === part)
                  .map((id) => byId[id])
                return (
                  <div
                    key={part}
                    className={`day-part ${over === key ? 'over' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setOver(key)
                    }}
                    onDragLeave={() => setOver(null)}
                    onDrop={(e) => drop(e, day, part)}
                  >
                    <span className="day-part-label">{label}</span>
                    {slotTasks(day, part).map((x) => (
                      <div
                        key={x.id}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setOver(key)
                        }}
                        onDrop={(e) => drop(e, day, part, x.id)}
                      >
                        <Tile task={x} weekDays={workDays} onChange={onChange} />
                      </div>
                    ))}
                    {proposed.map((x) => (
                      <button
                        key={x.id}
                        className="tile proposed"
                        onClick={() => {
                          const next = { ...plan }
                          delete next[x.id]
                          setPlan(next)
                        }}
                        title="להוציא מההצעה"
                      >
                        <span className="tile-main">
                          <span className="tile-title">{x.title}</span>
                          <span className="tile-meta">
                            <TaskTag arm={x.arm} type={x.type} small />
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )
              })}
              {ghosts.length > 0 && (
                <div className="day-part worked-part">
                  <span className="day-part-label">עבדתי גם על</span>
                  {ghosts.map((x) => (
                    <Tile key={x.id} task={x} weekDays={workDays} onChange={onChange} ghostDay={day} />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* ---------- All open work, by importance and timing ---------- */

const FILTERS = [
  ['all', 'הכל', () => true],
  ['websites', 'אתרים', (x) => x.arm === 'websites'],
  ['albums', 'אלבומים', (x) => x.arm === 'albums'],
  ['studio', 'סטודיו', (x) => x.arm === 'studio'],
  ['marketing', 'שיווק', (x) => x.type === 'marketing'],
  ['bizdev', 'פיתוח עסקי', (x) => x.type === 'bizdev'],
  ['learning', 'לימוד', (x) => x.type === 'learning'],
  ['money', 'כספים', (x) => x.type === 'money'],
]

const GROUPS = [
  ['late', 'באיחור או דחוף'],
  ['week', 'השבוע'],
  ['later', 'בהמשך'],
  ['none', 'בלי מועד'],
]

function groupOf(x, t, weekEnd) {
  const when = x.planned_for || x.due_date
  if (x.priority === 'urgent' || x.late || (x.due_date && x.due_date <= t)) return 'late'
  if (when && when <= weekEnd) return 'week'
  if (when) return 'later'
  return 'none'
}

function AllTasks({ open, derived, ctx, onChange }) {
  const t = localDate()
  const [filter, setFilter] = useState('all')
  const [over, setOver] = useState(false)
  const test = FILTERS.find((f) => f[0] === filter)[2]
  const sunday = sundayOf(t)
  const weekEnd = addDays(sunday, 6)
  const weekDays = Array.from({ length: 5 }, (_, i) => addDays(sunday, i))
  // Today's focus is shown above; everything else is here, including work derived from orders, leads, payments.
  const pool = [...open.filter((x) => !x.in_focus && !(x.planned_for && x.planned_for <= t)), ...derived]
  const shown = pool
    .filter(test)
    .sort((a, b) => {
      const wa = a.planned_for || a.due_date || '9999'
      const wb = b.planned_for || b.due_date || '9999'
      return wa.localeCompare(wb) || taskScore(b, ctx) - taskScore(a, ctx)
    })

  return (
    <section
      className={`card backlog ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        if (!dragging || dragging.virtual) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setOver(false)
        const item = dragging
        dragging = null
        if (!item || item.virtual) return
        await updateTask(item.id, { planned_for: null, in_focus: false })
        onChange()
      }}
    >
      <div className="section-head">
        <h3>כל המשימות הפתוחות</h3>
        <span className="muted small">{pool.length} מלבד הפוקוס של היום · גוררים ללוז כדי לשבץ</span>
      </div>
      <div className="toolbar">
        {FILTERS.map(([k, label, f]) => {
          const n = pool.filter(f).length
          if (k !== 'all' && n === 0) return null
          return (
            <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {label} {k !== 'all' && <span className="muted">{n}</span>}
            </button>
          )
        })}
      </div>
      {shown.length === 0 && <p className="muted">אין כאן משימות. אפשר להוסיף במשפט אחד למעלה.</p>}
      <div className="backlog-groups">
        {GROUPS.map(([g, label]) => {
          const tasks = shown.filter((x) => groupOf(x, t, weekEnd) === g)
          if (!tasks.length) return null
          if (g === 'none') tasks.sort((a, b) => taskScore(b, ctx) - taskScore(a, ctx))
          return (
            <div key={g} className="backlog-group">
              <div className={`task-group-head ${g === 'late' ? 'late-text' : ''}`}>
                {label} <span className="muted">({tasks.length})</span>
              </div>
              {tasks.map((x) => (
                <Tile key={x.id} task={x} weekDays={weekDays} onChange={onChange} showWhen />
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* ---------- A task tile: drag it, or tap to move ---------- */

const TIME_CHOICES = [
  [15, '15 דק׳'],
  [30, '30 דק׳'],
  [60, 'שעה'],
  [120, '2 שעות'],
  [240, 'חצי יום+'],
]

function Tile({ task, weekDays, onChange, showWhen, ghostDay }) {
  const [menu, setMenu] = useState(false)
  const [opened, setOpened] = useState(false)
  const [askTime, setAskTime] = useState(false)
  const ghost = !!ghostDay
  const t = localDate()
  const isDone = task.status === 'done'
  const link =
    task.link ||
    (task.projects?.client_id
      ? `/websites/${task.projects.client_id}`
      : task.order_id && task.client_id
        ? `/crm/clients/${task.client_id}`
        : null)

  async function set(fields) {
    await saveTask(task, fields)
    setMenu(false)
    onChange()
  }

  async function finish() {
    await updateTask(task.id, { status: 'done' })
    if (!task.timer_started_at && !task.minutes_spent) setAskTime(true)
    else {
      setMenu(false)
      onChange()
    }
  }

  return (
    <div
      className={`tile ${isDone ? 'done' : ''} ${ghost ? 'ghost' : ''} ${task.virtual ? 'derived' : ''} ${!ghost && task.planned_for && task.planned_for < t && !isDone ? 'late' : ''}`}
      draggable={!isDone && !ghost && !opened}
      onDragStart={(e) => {
        dragging = task
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', task.title)
      }}
      onDragEnd={() => setTimeout(() => (dragging = null), 0)}
    >
      <button type="button" className="tile-main" onClick={() => (task.virtual ? setMenu((v) => !v) : setOpened(true))}>
        <span className="tile-title">
          {task.timer_started_at && <span className="tile-timer" title="הטיימר רץ">⏱ </span>}
          {task.title}
        </span>
        <span className="tile-meta">
          <TaskTag arm={task.arm} type={task.type} small />
          {showWhen && !task.virtual && (
            <span className={`muted small ${task.priority === 'urgent' ? 'late-text' : ''}`}>
              {whenText(task)}
              {task.planned_for && ` · ${task.day_part === 'pm' ? 'אחה״צ' : 'בוקר'}`}
              {task.due_date && task.planned_for ? ` · עד ${shortDate(task.due_date)}` : ''}
            </span>
          )}
          {task.virtual && <span className={`small ${task.late ? 'late-text' : 'muted'}`}>{task.note}</span>}
          {task.projects?.name && <span className="muted small">{task.projects.name}</span>}
          {ghost && (
            <span className="muted small">
              {isDone ? '✓ הסתיים' : task.planned_for ? `↻ ממשיך ב${task.planned_for === t ? 'היום' : `יום ${dayName(task.planned_for)}`}` : '↻ עוד לא הסתיים'}
            </span>
          )}
          {!ghost && task.postponed >= 2 && <span className="postponed">נדחה {task.postponed} פעמים</span>}
          {!ghost && (task.worked_days || []).length > 0 && !isDone && (
            <span className="muted small">↻ יום {(task.worked_days || []).length + 1}</span>
          )}
        </span>
      </button>
      {opened && <TaskModal task={task} onClose={() => setOpened(false)} onChange={onChange} />}
      {menu && !askTime && (
        <div className="tile-menu">
          {weekDays.map((d) => (
            <button
              key={d}
              className={`chip ${task.planned_for === d ? 'on' : ''}`}
              onClick={() => set(d === t && !task.planned_for ? toToday() : { planned_for: d, day_part: task.day_part || 'am' })}
            >
              {d === t ? 'היום' : DAY_NAMES[new Date(`${d}T12:00:00`).getDay()]}
            </button>
          ))}
          <button className="chip" onClick={() => set({ planned_for: addDays(weekDays[0], 7) })}>שבוע הבא</button>
          {task.planned_for && (
            <button className="chip" onClick={() => set({ day_part: task.day_part === 'pm' ? 'am' : 'pm' })}>
              {task.day_part === 'pm' ? 'לבוקר' : 'לאחה״צ'}
            </button>
          )}
          {task.planned_for && <button className="chip" onClick={() => set({ planned_for: null, in_focus: false })}>בלי יום</button>}
          {!task.virtual && <button className="chip" onClick={finish}>✓ בוצע</button>}
          {link && <Link className="chip" to={link}>לתיק ←</Link>}
        </div>
      )}
      {askTime && (
        <div className="tile-menu">
          <span className="small">כמה זה לקח?</span>
          {TIME_CHOICES.map(([m, label]) => (
            <button
              key={m}
              className="chip"
              onClick={async () => {
                await updateTask(task.id, { minutes_spent: m })
                onChange()
              }}
            >
              {label}
            </button>
          ))}
          <button className="link-btn small" onClick={onChange}>דלגי</button>
        </div>
      )}
    </div>
  )
}
