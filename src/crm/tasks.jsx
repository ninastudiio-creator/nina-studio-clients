import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { shortDate } from './lib'

// Arm = colour, type = word. Together they make the tag on every task.
export const ARMS = {
  websites: { label: 'אתרים', color: '#2546a4', tint: '#e1e9f8', dark: '#1b367f' },
  albums: { label: 'אלבומים', color: '#659967', tint: '#e4efe4', dark: '#2f5a32' },
  studio: { label: 'סטודיו', color: '#57534a', tint: '#ebe7df', dark: '#3d3a33' },
}

export const TYPES = {
  client: 'עבודת לקוח',
  marketing: 'שיווק',
  bizdev: 'פיתוח עסקי',
  learning: 'לימוד',
  money: 'כספים',
}

export const PRIORITIES = { urgent: 'דחוף', important: 'חשוב', later: 'יכול לחכות' }

export const TASK_FIELDS =
  'id, title, arm, type, project_id, client_id, order_id, priority, due_date, planned_for, in_focus, status, done_at, minutes_spent, timer_started_at, stage, advance, source, notes, created_at, position, day_part, postponed, lead_id, payment_id, worked_days, checklist, projects(name, client_id)'

export function TaskTag({ arm, type, small }) {
  const a = ARMS[arm] || ARMS.studio
  return (
    <span className={`task-tag ${small ? 'small' : ''}`}>
      <span style={{ background: a.color, color: '#fff' }}>{a.label}</span>
      <span style={{ background: a.tint, color: a.dark }}>{TYPES[type] || type}</span>
    </span>
  )
}

// A date as YYYY-MM-DD in Israel time (toISOString would give UTC, a day off after midnight).
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const today = () => localDate()
export const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return localDate(d)
}

// Where a task stands in time: urgent/today, this week, or later.
export function urgencyOf(task) {
  const t = today()
  const in7 = addDays(t, 7)
  const when = task.planned_for || task.due_date
  if (task.priority === 'urgent' || task.in_focus || (when && when <= t)) return 0
  if (when && when <= in7) return 1
  if (task.priority === 'important' && !when) return 1
  return 2
}

export function whenText(task) {
  const when = task.planned_for || task.due_date
  if (!when) return task.priority === 'urgent' ? 'דחוף' : 'לא שובץ'
  const t = today()
  if (when < t) return `באיחור · ${shortDate(when)}`
  if (when === t) return 'היום'
  const days = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
  return `יום ${days[new Date(`${when}T12:00:00`).getDay()]} · ${shortDate(when)}`
}

const TIME_CHOICES = [
  [15, '15 דק׳'],
  [30, '30 דק׳'],
  [60, 'שעה'],
  [120, '2 שעות'],
  [240, 'חצי יום+'],
]

// One task line: tick to finish; after finishing without the timer, one tap says how long it took.
export function TaskRow({ task, onChange, showProject = true, action = null }) {
  const [asked, setAsked] = useState(false)
  const [editing, setEditing] = useState(false)
  const [localDone, setLocalDone] = useState(null)
  const done = localDone ?? task.status === 'done'

  async function toggle() {
    const status = done ? 'open' : 'done'
    const hadTimer = !!task.timer_started_at
    setLocalDone(status === 'done')
    const { error } = await supabase.from('tasks').update({ status }).eq('id', task.id)
    if (error) {
      setLocalDone(null)
      alert('השמירה נכשלה')
      return
    }
    // Ask how long it took before the list refreshes (the task then leaves the open list).
    if (status === 'done' && !hadTimer && !task.minutes_spent) setAsked(true)
    else onChange?.()
  }

  async function setTime(minutes) {
    if (minutes) await supabase.from('tasks').update({ minutes_spent: minutes }).eq('id', task.id)
    setAsked(false)
    onChange?.()
  }

  async function timer() {
    if (task.timer_started_at) {
      await supabase.from('tasks').update(stopTimerFields(task)).eq('id', task.id)
    } else {
      await supabase.from('tasks').update({ timer_started_at: new Date().toISOString() }).eq('id', task.id)
    }
    onChange?.()
  }

  const projectName = task.projects?.name || (task.order_id ? 'תיק הלקוחה' : null)
  const projectLink = task.projects?.client_id
    ? `/websites/${task.projects.client_id}`
    : task.order_id && task.client_id
      ? `/crm/clients/${task.client_id}`
      : null

  return (
    <div className={`task-row ${done ? 'done' : ''}`}>
      {editing && <TaskModal task={task} onClose={() => setEditing(false)} onChange={onChange} />}
      <input type="checkbox" checked={done} onChange={toggle} aria-label={`סימון: ${task.title}`} />
      <div className="task-body">
        <button type="button" className="task-title link-like" onClick={() => setEditing('view')}>
          {task.title}
        </button>
        <div className="task-meta">
          <TaskTag arm={task.arm} type={task.type} small />
          {showProject && projectName && (projectLink ? <Link to={projectLink}>{projectName}</Link> : <b>{projectName}</b>)}
          <span>{whenText(task)}</span>
          {task.minutes_spent > 0 && <span>· {formatMinutes(task.minutes_spent)}</span>}
          {task.postponed >= 2 && <span className="postponed">נדחה {task.postponed} פעמים</span>}
          {action}
        </div>
        {asked && (
          <div className="time-ask">
            <span>כמה זה לקח בערך?</span>
            {TIME_CHOICES.map(([m, label]) => (
              <button key={m} type="button" className="chip" onClick={() => setTime(m)}>
                {label}
              </button>
            ))}
            <button type="button" className="link-btn" onClick={() => setTime(0)}>
              דלגי
            </button>
          </div>
        )}
      </div>
      <button type="button" className="edit-btn" onClick={() => setEditing('edit')} aria-label="עריכת המשימה" title="עריכה">
        ✎
      </button>
      {!done && (
        <button type="button" className={`timer-btn ${task.timer_started_at ? 'on' : ''}`} onClick={timer}>
          {task.timer_started_at ? <TimerSince from={task.timer_started_at} /> : '▶'}
        </button>
      )}
    </div>
  )
}

// Edit everything about a task in place, or delete it (kept as "dropped", so nothing is truly lost).
export function TaskEditor({ task, onDone, onCancel }) {
  const [f, setF] = useState({
    title: task.title || '',
    arm: task.arm || 'studio',
    type: task.type || 'client',
    priority: task.priority || 'important',
    planned_for: task.planned_for || '',
    due_date: task.due_date || '',
    notes: task.notes || '',
    hours: Math.floor((task.minutes_spent || 0) / 60),
    minutes: (task.minutes_spent || 0) % 60,
  })
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save(e) {
    e.preventDefault()
    if (!f.title.trim()) return
    setSaving(true)
    const { error } = await supabase
      .from('tasks')
      .update({
        title: f.title.trim(),
        arm: f.arm,
        type: f.type,
        priority: f.priority,
        planned_for: f.planned_for || null,
        due_date: f.due_date || null,
        notes: f.notes.trim(),
        minutes_spent: Math.max(0, Number(f.hours || 0) * 60 + Number(f.minutes || 0)),
      })
      .eq('id', task.id)
    setSaving(false)
    if (error) return alert('השמירה נכשלה')
    onDone?.()
  }

  async function remove() {
    if (!window.confirm(`למחוק את המשימה "${task.title}"?`)) return
    const { error } = await supabase.from('tasks').update({ status: 'dropped' }).eq('id', task.id)
    if (error) return alert('המחיקה נכשלה')
    onDone?.()
  }

  return (
    <form className="task-editor" onSubmit={save} onClick={(e) => e.stopPropagation()}>
      <input type="text" value={f.title} onChange={set('title')} aria-label="שם המשימה" autoFocus />
      <div className="te-row">
        <label>
          תחום
          <select value={f.arm} onChange={set('arm')}>
            {Object.entries(ARMS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </label>
        <label>
          סוג
          <select value={f.type} onChange={set('type')}>
            {Object.entries(TYPES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          עדיפות
          <select value={f.priority} onChange={set('priority')}>
            {Object.entries(PRIORITIES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          יום בלוז
          <input type="date" value={f.planned_for} onChange={set('planned_for')} />
        </label>
        <label>
          מועד אחרון
          <input type="date" value={f.due_date} onChange={set('due_date')} />
        </label>
        <label>
          זמן עבודה
          <span className="te-time">
            <input type="number" min="0" value={f.hours} onChange={set('hours')} aria-label="שעות" /> ש׳
            <input type="number" min="0" max="59" value={f.minutes} onChange={set('minutes')} aria-label="דקות" /> דק׳
          </span>
        </label>
      </div>
      <textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="הערות (לא חובה)" aria-label="הערות" />
      <div className="te-actions">
        <button className="btn btn-primary btn-sm" disabled={saving || !f.title.trim()}>שמירה</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>ביטול</button>
        <button type="button" className="link-btn small te-delete" onClick={remove}>מחיקת המשימה</button>
      </div>
    </form>
  )
}

const DAY_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
export const dayName = (iso) => DAY_SHORT[new Date(`${iso}T12:00:00`).getDay()]
const partNow = () => (new Date().getHours() < 13 ? 'am' : 'pm')

// The next n working days (Sunday–Thursday), starting from `from`.
export function nextWorkdays(n = 5, from = today()) {
  const out = []
  let d = from
  while (out.length < n) {
    if (new Date(`${d}T12:00:00`).getDay() <= 4) out.push(d)
    d = addDays(d, 1)
  }
  return out
}

// Stopping the timer: count the minutes and keep today as a day the task was worked on.
export function stopTimerFields(task, count = true) {
  if (!count) return { timer_started_at: null }
  const mins = Math.max(1, Math.round((Date.now() - new Date(task.timer_started_at)) / 60000))
  const t = today()
  const days = task.worked_days || []
  return {
    timer_started_at: null,
    minutes_spent: (task.minutes_spent || 0) + mins,
    worked_days: days.includes(t) ? days : [...days, t],
  }
}

export function taskLink(task) {
  if (task.projects?.client_id) return { to: `/websites/${task.projects.client_id}`, label: task.projects.name }
  if (task.client_id && (task.order_id || task.arm === 'albums')) return { to: `/crm/clients/${task.client_id}`, label: 'תיק הלקוחה' }
  return null
}

// A task opened on its own. Everything can be changed in place: name, tags, description, sub-tasks,
// day, deadline, priority and work time. Nothing needs an "edit" mode.
export function TaskModal({ task, onClose, onChange }) {
  const [busy, setBusy] = useState(false)
  const [askTime, setAskTime] = useState(false)
  const [more, setMore] = useState(false)
  const [title, setTitle] = useState(task.title || '')
  const [editingTitle, setEditingTitle] = useState(false)
  const [notes, setNotes] = useState(task.notes || '')
  const [list, setList] = useState(Array.isArray(task.checklist) ? task.checklist : [])
  const [newItem, setNewItem] = useState('')
  const t = today()
  const done = task.status === 'done'
  const worked = [...(task.worked_days || [])].sort()
  const link = taskLink(task)
  // The day it sat on (if already here or past), else today: that is the day a "continue" leaves a trace on.
  const workedDay = task.planned_for && task.planned_for <= t ? task.planned_for : t
  const canContinue = !done && (!task.planned_for || task.planned_for <= t)
  const [keepTrace, setKeepTrace] = useState(canContinue && (task.minutes_spent > 0 || !!task.timer_started_at || worked.length > 0))

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function update(fields, close = false) {
    setBusy(true)
    const { error } = await supabase.from('tasks').update(fields).eq('id', task.id)
    setBusy(false)
    if (error) {
      alert('השמירה נכשלה')
      return false
    }
    onChange?.()
    if (close) onClose()
    return true
  }

  async function finish() {
    const fields = { status: 'done', ...(task.timer_started_at ? stopTimerFields(task) : {}) }
    if (!(await update(fields))) return
    if (!task.timer_started_at && !task.minutes_spent) setAskTime(true)
    else onClose()
  }

  async function remove() {
    if (!window.confirm(`למחוק את המשימה "${task.title}"?`)) return
    update({ status: 'dropped' }, true)
  }

  function saveTitle() {
    setEditingTitle(false)
    const v = title.trim()
    if (v && v !== task.title) update({ title: v })
    else setTitle(task.title)
  }

  const saveNotes = () => notes.trim() !== (task.notes || '').trim() && update({ notes: notes.trim() })

  function saveList(next) {
    setList(next)
    update({ checklist: next })
  }

  // Choosing a day: with "worked on it" ticked, the old day keeps a faded trace and it does not count as postponing.
  function pickDay(d) {
    const fields = { planned_for: d, day_part: d === t ? partNow() : task.day_part || 'am', in_focus: false }
    if (keepTrace && canContinue && d && d !== workedDay && !worked.includes(workedDay)) fields.worked_days = [...worked, workedDay]
    update(fields, true)
  }

  const days = nextWorkdays(5)
  const dayChip = (d) => (d === t ? 'היום' : d === addDays(t, 1) ? 'מחר' : `${dayName(d)} ${shortDate(d)}`)
  const doneItems = list.filter((x) => x.done).length
  const armKeys = Object.keys(ARMS)
  const typeKeys = Object.keys(TYPES)
  const prioKeys = Object.keys(PRIORITIES)
  const next = (keys, cur) => keys[(keys.indexOf(cur) + 1) % keys.length]
  const a = ARMS[task.arm] || ARMS.studio

  return createPortal(
    <div className="tm-overlay" onClick={onClose}>
      <div className="tm" role="dialog" aria-modal="true" aria-label={task.title} onClick={(e) => e.stopPropagation()}>
        <div className="tm-head">
          <button type="button" className="tm-pill" style={{ background: a.color, color: '#fff' }} title="לשנות תחום" onClick={() => update({ arm: next(armKeys, task.arm) })}>
            {a.label}
          </button>
          <button type="button" className="tm-pill" style={{ background: a.tint, color: a.dark }} title="לשנות סוג" onClick={() => update({ type: next(typeKeys, task.type) })}>
            {TYPES[task.type] || task.type}
          </button>
          {link && (
            <Link to={link.to} className="tm-pill tm-pill-link" onClick={onClose}>
              🔗 {link.label} ←
            </Link>
          )}
          {done && <span className="pill">בוצע</span>}
          <button type="button" className="tm-close" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </div>

        {askTime ? (
          <div className="tm-section">
            <h2 className="tm-title">✓ {task.title}</h2>
            <b>כמה זה לקח בערך?</b>
            <div className="tm-chips">
              {TIME_CHOICES.map(([m, label]) => (
                <button key={m} type="button" className="chip" onClick={() => update({ minutes_spent: m }, true)}>
                  {label}
                </button>
              ))}
              <button type="button" className="link-btn small" onClick={onClose}>
                דלגי
              </button>
            </div>
          </div>
        ) : (
          <div className="tm-body">
            <div className="tm-main">
              {editingTitle ? (
                <input
                  className="tm-title-input"
                  value={title}
                  autoFocus
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={saveTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setTitle(task.title)
                      setEditingTitle(false)
                    }
                  }}
                  aria-label="שם המשימה"
                />
              ) : (
                <h2 className="tm-title" onClick={() => setEditingTitle(true)} title="לחיצה לשינוי השם">
                  {task.title}
                </h2>
              )}

              <label className="tm-label" htmlFor={`notes-${task.id}`}>תיאור והערות</label>
              <textarea
                id={`notes-${task.id}`}
                className="tm-notes-input"
                rows={4}
                value={notes}
                placeholder="מה בדיוק צריך לעשות, קישורים, מה הלקוחה ביקשה…"
                onChange={(e) => setNotes(e.target.value)}
                onBlur={saveNotes}
              />

              <div className="tm-label">
                תת-משימות {list.length > 0 && <span className="muted">· {doneItems} מתוך {list.length}</span>}
              </div>
              {list.length > 0 && (
                <div className="goal-bar" style={{ marginBottom: 6 }}>
                  <span style={{ width: `${(doneItems / list.length) * 100}%`, background: a.color }} />
                </div>
              )}
              <ul className="tm-checklist">
                {list.map((item, i) => (
                  <li key={i} className={item.done ? 'done' : ''}>
                    <input
                      type="checkbox"
                      checked={!!item.done}
                      onChange={() => saveList(list.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}
                      aria-label={item.text}
                    />
                    <span>{item.text}</span>
                    <button type="button" className="tm-x" onClick={() => saveList(list.filter((_, j) => j !== i))} aria-label={`להסיר: ${item.text}`}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className="tm-add-item"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!newItem.trim()) return
                  saveList([...list, { text: newItem.trim(), done: false }])
                  setNewItem('')
                }}
              >
                <input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="+ תת-משימה" aria-label="תת-משימה חדשה" />
              </form>
            </div>

            <div className="tm-side">
              {!done && (
                <div className="tm-block">
                  <div className="tm-label">מתי?</div>
                  <div className="tm-chips">
                    {days.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`chip ${task.planned_for === d ? 'on' : ''}`}
                        disabled={busy}
                        onClick={() => pickDay(d)}
                      >
                        {dayChip(d)}
                      </button>
                    ))}
                    <button type="button" className={`chip ${!task.planned_for ? 'on' : ''}`} disabled={busy} onClick={() => update({ planned_for: null, in_focus: false }, true)}>
                      בלי יום
                    </button>
                  </div>
                  {task.planned_for && (
                    <div className="seg tm-seg">
                      <button type="button" className={task.day_part !== 'pm' ? 'on' : ''} onClick={() => update({ day_part: 'am' })}>
                        בוקר
                      </button>
                      <button type="button" className={task.day_part === 'pm' ? 'on' : ''} onClick={() => update({ day_part: 'pm' })}>
                        אחה״צ
                      </button>
                    </div>
                  )}
                  {task.planned_for && task.planned_for < t && <div className="small late-text">היה בלוז ל{dayName(task.planned_for)} {shortDate(task.planned_for)}</div>}
                  {canContinue && (
                    <label className="tm-trace">
                      <input type="checkbox" checked={keepTrace} onChange={(e) => setKeepTrace(e.target.checked)} />
                      <span>
                        עבדתי על זה {workedDay === t ? 'היום' : `ב${dayName(workedDay)}`}
                        <small>היום שבוחרים יהיה המשך, ו{workedDay === t ? 'היום' : `יום ${dayName(workedDay)}`} יישאר בלוז בצבע חלש</small>
                      </span>
                    </label>
                  )}
                </div>
              )}

              <div className="tm-block tm-facts">
                <label>
                  <span className="tm-label">מועד אחרון</span>
                  <input type="date" value={task.due_date || ''} onChange={(e) => update({ due_date: e.target.value || null })} />
                </label>
                <div>
                  <span className="tm-label">עדיפות</span>
                  <button
                    type="button"
                    className={`chip ${task.priority === 'urgent' ? 'urgent' : ''}`}
                    onClick={() => update({ priority: next(prioKeys, task.priority) })}
                    title="לחיצה משנה"
                  >
                    {PRIORITIES[task.priority] || '—'}
                  </button>
                </div>
              </div>

              <TimeBox task={task} update={update} busy={busy} />

              {(worked.length > 0 || task.postponed >= 2) && (
                <p className="small tm-worked">
                  {worked.length > 0 && <>עבדתי על זה ב: {worked.map((d) => `${dayName(d)} ${shortDate(d)}`).join(' · ')}</>}
                  {task.postponed >= 2 && <span className="postponed"> · נדחה {task.postponed} פעמים</span>}
                </p>
              )}

              {!done && task.order_id && task.stage && (
                <p className="muted small" style={{ margin: '4px 0 0' }}>
                  {['awaiting_shipping', 'shipping'].includes(task.stage)
                    ? 'סימון "בוצע" אומר שהמשלוח יצא, וסוגר את ההזמנה.'
                    : 'סימון "בוצע" מעביר את ההזמנה לשלב הבא.'}
                </p>
              )}
            </div>
          </div>
        )}

        {!askTime && (
          <div className="tm-actions">
            {!done ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={finish}>
                ✓ בוצע
              </button>
            ) : (
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => update({ status: 'open' }, true)}>
                לפתוח מחדש
              </button>
            )}
            <div className="tm-more">
              <button type="button" className="btn btn-ghost" onClick={() => setMore((v) => !v)} aria-label="עוד פעולות">
                ⋯
              </button>
              {more && (
                <div className="tm-more-menu">
                  <button type="button" onClick={remove}>
                    מחיקת המשימה
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

function TimeBox({ task, update, busy }) {
  const [fix, setFix] = useState(false)
  const [h, setH] = useState(Math.floor((task.minutes_spent || 0) / 60))
  const [m, setM] = useState((task.minutes_spent || 0) % 60)
  const running = !!task.timer_started_at
  const runningMins = running ? Math.round((Date.now() - new Date(task.timer_started_at)) / 60000) : 0
  const since = running
    ? new Date(task.timer_started_at).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : ''

  return (
    <div className="tm-block tm-time">
      <div className="tm-time-line">
        <span>
          ⏱ <b>{formatMinutes(task.minutes_spent) || '0'}</b>
        </span>
        {running ? (
          <>
            <button type="button" className="chip on" disabled={busy} onClick={() => update(stopTimerFields(task))}>
              ⏸ לעצור (<TimerSince from={task.timer_started_at} plain />)
            </button>
            <button type="button" className="link-btn small" disabled={busy} onClick={() => update(stopTimerFields(task, false))}>
              לעצור בלי לספור
            </button>
          </>
        ) : (
          task.status === 'open' && (
            <button type="button" className="chip" disabled={busy} onClick={() => update({ timer_started_at: new Date().toISOString() })}>
              ▶ טיימר
            </button>
          )
        )}
        <button type="button" className="link-btn small" onClick={() => setFix((v) => !v)}>
          תיקון
        </button>
      </div>
      {running && runningMins > 180 && (
        <p className="small late-text" style={{ margin: '6px 0 0' }}>
          הטיימר רץ מ{since}. שכחת לעצור? אפשר לעצור בלי לספור ולתקן ידנית.
        </p>
      )}
      {fix && (
        <form
          className="tm-fix"
          onSubmit={async (e) => {
            e.preventDefault()
            const ok = await update({
              minutes_spent: Math.max(0, Number(h || 0) * 60 + Number(m || 0)),
              ...(running ? { timer_started_at: null } : {}),
            })
            if (ok) setFix(false)
          }}
        >
          <input type="number" min="0" value={h} onChange={(e) => setH(e.target.value)} aria-label="שעות" /> ש׳
          <input type="number" min="0" max="59" value={m} onChange={(e) => setM(e.target.value)} aria-label="דקות" /> דק׳
          <button className="btn btn-primary btn-sm" disabled={busy}>
            שמירה
          </button>
        </form>
      )}
    </div>
  )
}

function TimerSince({ from, plain }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])
  const mins = Math.max(0, Math.round((Date.now() - new Date(from)) / 60000))
  return <>{plain ? '' : '⏸ '}{formatMinutes(mins) || '0 דק׳'}</>
}

export function formatMinutes(m) {
  if (!m) return ''
  if (m < 60) return `${m} דק׳`
  const h = Math.round((m / 60) * 10) / 10
  return `${h} ש׳`
}

// A small form for a new task. Arm is fixed by the screen; project optional.
export function NewTaskForm({ arm, projects = [], projectId, forceStage, onDone }) {
  const [title, setTitle] = useState('')
  const [type, setType] = useState('client')
  const [priority, setPriority] = useState('important')
  const [planned, setPlanned] = useState('')
  const [project, setProject] = useState(projectId || '')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    const p = projects.find((x) => x.id === project)
    await supabase.from('tasks').insert({
      title: title.trim(),
      arm,
      type,
      priority,
      planned_for: planned || null,
      project_id: project || null,
      client_id: p?.client_id || null,
      stage: forceStage || p?.stage || null,
    })
    setSaving(false)
    setTitle('')
    setPlanned('')
    onDone?.()
  }

  return (
    <form className="new-task" onSubmit={submit}>
      <input type="text" placeholder="משימה חדשה…" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="שם המשימה" />
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="סוג">
        {Object.entries(TYPES).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </select>
      <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="עדיפות">
        {Object.entries(PRIORITIES).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </select>
      <input type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} aria-label="יום" />
      {!projectId && projects.length > 0 && (
        <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="פרויקט">
          <option value="">כללי</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      )}
      <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !title.trim()}>
        הוספה
      </button>
    </form>
  )
}

// Project stages are fixed, so they load once per page load.
let projectStagesPromise = null
export function useProjectStages() {
  const [stages, setStages] = useState(null)
  useEffect(() => {
    if (!projectStagesPromise) {
      projectStagesPromise = supabase
        .from('project_stages')
        .select('*')
        .order('position')
        .then(({ data, error }) => {
          if (error) {
            projectStagesPromise = null
            throw error
          }
          return data
        })
    }
    projectStagesPromise.then(setStages).catch(() => setStages([]))
  }, [])
  return stages
}
