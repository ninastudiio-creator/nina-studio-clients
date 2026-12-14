import { useEffect, useState } from 'react'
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
  'id, title, arm, type, project_id, client_id, order_id, priority, due_date, planned_for, in_focus, status, done_at, minutes_spent, timer_started_at, stage, advance, source, notes, created_at, position, day_part, postponed, lead_id, payment_id, projects(name, client_id)'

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
export function TaskRow({ task, onChange, showProject = true }) {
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
      const mins = Math.max(1, Math.round((Date.now() - new Date(task.timer_started_at)) / 60000))
      await supabase
        .from('tasks')
        .update({ timer_started_at: null, minutes_spent: (task.minutes_spent || 0) + mins })
        .eq('id', task.id)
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

  if (editing)
    return (
      <div className="task-row editing">
        <TaskEditor
          task={task}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false)
            onChange?.()
          }}
        />
      </div>
    )

  return (
    <div className={`task-row ${done ? 'done' : ''}`}>
      <input type="checkbox" checked={done} onChange={toggle} aria-label={`סימון: ${task.title}`} />
      <div className="task-body">
        <div className="task-title">{task.title}</div>
        <div className="task-meta">
          <TaskTag arm={task.arm} type={task.type} small />
          {showProject && projectName && (projectLink ? <Link to={projectLink}>{projectName}</Link> : <b>{projectName}</b>)}
          <span>{whenText(task)}</span>
          {task.minutes_spent > 0 && <span>· {formatMinutes(task.minutes_spent)}</span>}
          {task.postponed >= 2 && <span className="postponed">נדחה {task.postponed} פעמים</span>}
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
      <button type="button" className="edit-btn" onClick={() => setEditing(true)} aria-label="עריכת המשימה" title="עריכה">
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
        notes: f.notes.trim() || null,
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

function TimerSince({ from }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])
  const mins = Math.max(0, Math.round((Date.now() - new Date(from)) / 60000))
  return <>⏸ {formatMinutes(mins) || '0 דק׳'}</>
}

export function formatMinutes(m) {
  if (!m) return ''
  if (m < 60) return `${m} דק׳`
  const h = Math.round((m / 60) * 10) / 10
  return `${h} ש׳`
}

// A small form for a new task. Arm is fixed by the screen; project optional.
export function NewTaskForm({ arm, projects = [], projectId, onDone }) {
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
      stage: p?.stage || null,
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
