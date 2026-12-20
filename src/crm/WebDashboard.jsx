import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { daysSince, isSnoozed, money, stageSinceText } from './lib'
import { NewTaskForm, TASK_FIELDS, TaskRow, TYPES, urgencyOf, useProjectStages, localDate } from './tasks'

const today = () => localDate()

const MODES = [
  ['urgency', 'לפי דחיפות'],
  ['type', 'לפי סוג'],
  ['project', 'לפי פרויקט'],
]
const URGENCY = [
  ['דחוף והיום', 'var(--color-danger)'],
  ['השבוע', 'var(--color-navy)'],
  ['אחר כך', 'var(--color-text-muted)'],
]

export default function WebDashboard() {
  const stages = useProjectStages()
  const [projects, setProjects] = useState(null)
  const [tasks, setTasks] = useState(null)
  const [mode, setMode] = useState(() => localStorage.getItem('web-task-mode') || 'urgency')
  const [clientFilter, setClientFilter] = useState('open')
  const [adding, setAdding] = useState(false)
  const [showNewProject, setShowNewProject] = useState(false)

  const load = useCallback(() => {
    supabase
      .from('projects')
      .select('id, client_id, name, kind, stage, stage_since, status, snooze_until, price, clients(name), project_payments(amount, due_date, paid_at)')
      .eq('arm', 'websites')
      .order('stage_since', { ascending: false })
      .then(({ data }) => setProjects(data || []))
    supabase
      .from('tasks')
      .select(TASK_FIELDS)
      .eq('arm', 'websites')
      .eq('status', 'open')
      .then(({ data }) => setTasks(data || []))
  }, [])

  useEffect(load, [load])

  function pickMode(m) {
    setMode(m)
    localStorage.setItem('web-task-mode', m)
  }

  const loading = !projects || !tasks || !stages
  const stageOf = (key) => stages?.find((s) => s.key === key)
  const active = loading ? [] : projects.filter((p) => p.status === 'active')
  const owner = (p) => stageOf(p.stage)?.owner
  const late = (p) => {
    const s = stageOf(p.stage)
    return !!s?.late_days && daysSince(p.stage_since) > s.late_days
  }

  // Money: unpaid payments, and for projects without a payment plan, their price.
  const t = today()
  let dueNow = 0
  let dueCount = 0
  let dueLate = 0
  let expected = 0
  for (const p of loading ? [] : projects) {
    if (p.status === 'dropped') continue
    const unpaid = (p.project_payments || []).filter((x) => !x.paid_at)
    for (const x of unpaid) {
      if (p.status === 'active') expected += Number(x.amount || 0)
      if (x.due_date && x.due_date <= t) {
        dueNow += Number(x.amount || 0)
        dueCount++
        if (x.due_date < t) dueLate++
      }
    }
    if (p.status === 'active' && !(p.project_payments || []).length) expected += Number(p.price || 0)
  }

  const mine = active.filter((p) => owner(p) === 'me' && !['lead', 'discovery'].includes(p.stage))
  const atClients = active.filter((p) => owner(p) === 'client')
  const leads = active.filter((p) => ['lead', 'discovery'].includes(p.stage) && !isSnoozed(p))
  const oldestAtClient = atClients.reduce((m, p) => Math.max(m, daysSince(p.stage_since)), 0)

  // Task groups for the chosen view.
  let groups = []
  if (!loading) {
    const sorted = [...tasks].sort(
      (a, b) => urgencyOf(a) - urgencyOf(b) || (a.planned_for || a.due_date || '9').localeCompare(b.planned_for || b.due_date || '9')
    )
    if (mode === 'type') {
      groups = Object.entries(TYPES).map(([k, label]) => ({ key: k, label, tasks: sorted.filter((x) => x.type === k) }))
    } else if (mode === 'project') {
      const names = {}
      sorted.forEach((x) => (names[x.project_id || ''] = x.projects?.name || 'כללי'))
      groups = Object.keys(names)
        .sort((a, b) => (a === '') - (b === ''))
        .map((k) => ({ key: k, label: names[k], tasks: sorted.filter((x) => (x.project_id || '') === k) }))
    } else {
      groups = URGENCY.map(([label, color], i) => ({ key: i, label, color, tasks: sorted.filter((x) => urgencyOf(x) === i) }))
    }
    groups = groups.filter((g) => g.tasks.length)
  }

  // Clients: one line per client, with her latest project.
  const byClient = new Map()
  for (const p of loading ? [] : projects) if (p.client_id && !byClient.has(p.client_id)) byClient.set(p.client_id, p)
  const clientRows = [...byClient.values()].filter((p) =>
    clientFilter === 'open'
      ? p.status === 'active' && !['lead', 'discovery'].includes(p.stage)
      : clientFilter === 'leads'
        ? p.status === 'active' && ['lead', 'discovery'].includes(p.stage)
        : p.status !== 'active'
  )

  const flow = (stages || []).filter((s) => s.in_flow)
  const side = (stages || []).filter((s) => !s.in_flow)

  return (
    <CrmLayout>
      <div className="web-head">
        <h1>אתרים</h1>
        <button className="btn btn-primary btn-sm" onClick={() => setShowNewProject((v) => !v)}>
          + פרויקט או ליד
        </button>
      </div>

      {showNewProject && <NewProjectForm stages={flow} onDone={() => setShowNewProject(false)} />}

      {loading ? (
        <p>טוען...</p>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi"><b>{mine.length}</b><span>הכדור אצלי</span></div>
            <div className="kpi">
              <b>{atClients.length}</b>
              <span>הכדור אצל לקוחות{atClients.length > 0 && ` · הכי ותיק ${oldestAtClient} ימים`}</span>
            </div>
            <div className="kpi"><b>{leads.length}</b><span>לידים פתוחים</span></div>
            <div className="kpi">
              <b className={dueLate ? 'late-text' : ''}>{money(dueNow)}</b>
              <span>תשלומים שמחכים לך{dueCount > 0 && ` · ${dueCount}${dueLate ? `, ${dueLate} באיחור` : ''}`}</span>
            </div>
            <div className="kpi"><b>{money(expected)}</b><span>הכנסה צפויה מפרויקטים פתוחים</span></div>
          </div>

          <div className="web-top">
            <section className="card web-tasks">
              <div className="section-head">
                <h3>משימות פתוחות באתרים</h3>
                <div className="seg" role="group" aria-label="חלוקה">
                  {MODES.map(([k, label]) => (
                    <button key={k} className={mode === k ? 'on' : ''} onClick={() => pickMode(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setAdding((v) => !v)}>
                  + משימה
                </button>
              </div>
              {adding && (
                <NewTaskForm
                  arm="websites"
                  projects={active}
                  onDone={() => {
                    setAdding(false)
                    load()
                  }}
                />
              )}
              {groups.length === 0 && <p className="muted">אין משימות פתוחות באתרים.</p>}
              <div className="task-groups">
                {groups.map((g) => (
                  <div key={g.key} className="task-group">
                    <div className="task-group-head" style={g.color ? { color: g.color } : null}>
                      {g.label} <span className="muted">{g.tasks.length}</span>
                    </div>
                    {g.tasks.map((x) => (
                      <TaskRow key={x.id} task={x} onChange={load} showProject={mode !== 'project'} />
                    ))}
                  </div>
                ))}
              </div>
            </section>

            <aside className="card web-clients">
              <div className="section-head">
                <h3>לקוחות</h3>
                <Link to="/websites/all" className="link-btn small" style={{ marginInlineStart: 'auto' }}>כל הלקוחות והפרויקטים ←</Link>
              </div>
              <div className="toolbar">
                {[
                  ['open', 'פתוחים'],
                  ['leads', 'לידים'],
                  ['closed', 'סגורים'],
                ].map(([k, label]) => (
                  <button key={k} className={`chip ${clientFilter === k ? 'on' : ''}`} onClick={() => setClientFilter(k)}>
                    {label}
                  </button>
                ))}
              </div>
              {clientRows.length === 0 && <p className="muted">אין כאן לקוחות כרגע.</p>}
              {clientRows.map((p) => (
                <Link key={p.client_id} to={`/websites/${p.client_id}`} className="list-row">
                  <span className="avatar">{(p.clients?.name || '?').slice(0, 1)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="name">{p.clients?.name}</div>
                    <div className="muted">
                      {[stageOf(p.stage)?.label, p.kind].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {p.status === 'active' && owner(p) === 'client' && <span className="pill client">אצל הלקוחה</span>}
                </Link>
              ))}
            </aside>
          </div>

          <h2 className="today-sub">פרויקטים לפי שלב</h2>
          <div className="legend muted">
            <span><i className="dot client" /> הכדור אצל הלקוחה</span>
            <span><i className="dot me" /> הכדור אצלי</span>
          </div>
          <div className="board web-board">
            {flow.map((s) => {
              const items = (s.key === 'live'
                ? projects.filter((p) => p.stage === 'live' && daysSince(p.stage_since) <= 30)
                : active.filter((p) => p.stage === s.key))
              return (
                <div key={s.key} className={`board-col ${s.owner}`}>
                  <h4>
                    {s.label} <span>{items.length || ''}</span>
                  </h4>
                  {items.map((p) => (
                    <ProjectTile key={p.id} p={p} late={late(p)} />
                  ))}
                  {s.key === 'live' && <div className="muted small">30 הימים האחרונים</div>}
                </div>
              )
            })}
          </div>
          <div className="side-states">
            {side.map((s) => {
              const items = active.filter((p) => p.stage === s.key)
              return (
                <div key={s.key} className="side-state">
                  <b>{s.label}</b>
                  {items.length === 0 && <span className="muted">אין כרגע</span>}
                  {items.map((p) => (
                    <Link key={p.id} to={`/websites/${p.client_id}`} className="pill neutral">
                      {p.clients?.name || p.name}
                    </Link>
                  ))}
                </div>
              )
            })}
          </div>
        </>
      )}
    </CrmLayout>
  )
}

function ProjectTile({ p, late }) {
  return (
    <Link to={`/websites/${p.client_id}`} className={`board-tile ${late ? 'late' : ''}`}>
      <div className="name">{p.clients?.name || p.name}</div>
      {p.kind && <div className="muted">{p.kind}</div>}
      <div className={`muted ${late ? 'late-text' : ''}`}>{stageSinceText(p)}</div>
    </Link>
  )
}

// New client project (or lead). Picks an existing website client or creates a new one.
function NewProjectForm({ stages, onDone }) {
  const navigate = useNavigate()
  const [clients, setClients] = useState([])
  const [clientId, setClientId] = useState('')
  const [name, setName] = useState('')
  const [kind, setKind] = useState('אתר תדמית')
  const [stage, setStage] = useState('lead')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    supabase
      .from('clients')
      .select('id, name')
      .contains('lines', ['website'])
      .order('name')
      .then(({ data }) => setClients(data || []))
  }, [])

  async function submit(e) {
    e.preventDefault()
    if (!clientId && !name.trim()) return
    setSaving(true)
    let cid = clientId
    if (!cid) {
      const { data, error } = await supabase.from('clients').insert({ name: name.trim(), lines: ['website'] }).select('id').single()
      if (error) {
        setSaving(false)
        alert('יצירת הלקוחה נכשלה')
        return
      }
      cid = data.id
    }
    const projectName = clientId ? clients.find((c) => c.id === clientId)?.name : name.trim()
    const { error } = await supabase.from('projects').insert({ client_id: cid, arm: 'websites', name: projectName, kind, stage })
    setSaving(false)
    if (error) {
      alert('יצירת הפרויקט נכשלה')
      return
    }
    onDone?.()
    navigate(`/websites/${cid}`)
  }

  return (
    <form className="card new-project" onSubmit={submit}>
      <label>
        לקוחה קיימת
        <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">— לקוחה חדשה —</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      {!clientId && (
        <label>
          שם הלקוחה / העסק
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <label>
        סוג
        <input type="text" value={kind} onChange={(e) => setKind(e.target.value)} list="project-kinds" />
        <datalist id="project-kinds">
          <option value="אתר תדמית" />
          <option value="עמוד נחיתה" />
          <option value="מיתוג" />
          <option value="חנות" />
        </datalist>
      </label>
      <label>
        שלב
        <select value={stage} onChange={(e) => setStage(e.target.value)}>
          {stages.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn btn-primary btn-sm" disabled={saving || (!clientId && !name.trim())}>
        יצירה
      </button>
    </form>
  )
}
