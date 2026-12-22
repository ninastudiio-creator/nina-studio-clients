import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import PaymentCard from './PaymentCard'
import ProjectFiles from './ProjectFiles'
import { daysSince, shortDate, whatsappHref } from './lib'
import { NewTaskForm, TASK_FIELDS, TaskRow, formatMinutes, useProjectStages } from './tasks'

const LINKS = [
  ['drive', 'תיקיית חומרים בדרייב'],
  ['figma', 'עיצוב בפיגמה'],
  ['staging', 'אתר בבנייה'],
  ['live', 'האתר באוויר'],
]

// Saves a field a moment after the last keystroke.
function useDebouncedSave(save, delay = 700) {
  const timer = useRef(null)
  return (value) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => save(value), delay)
  }
}

export default function WebClientFile() {
  const { clientId } = useParams()
  const navigate = useNavigate()
  const stages = useProjectStages()
  const [client, setClient] = useState(null)
  const [projects, setProjects] = useState(null)
  const [projectId, setProjectId] = useState(null)
  const [tasks, setTasks] = useState([])
  const [payments, setPayments] = useState([])
  const [events, setEvents] = useState([])
  const [survey, setSurvey] = useState(undefined)
  const [documents, setDocuments] = useState([])
  const [adding, setAdding] = useState(false)
  // Bumped after a quote is poured into the file, so the cards below re-read their fields.
  const [fresh, setFresh] = useState(0)
  const [error, setError] = useState('')

  const loadProjects = useCallback(async () => {
    const [{ data: c, error: ce }, { data: ps }] = await Promise.all([
      supabase.from('clients').select('id, name, contact_name, phone, email, instagram, notes').eq('id', clientId).single(),
      supabase
        .from('projects')
        .select('id, client_id, name, kind, stage, stage_since, status, price, price_vat, payment_terms, due_date, links, notes, created_at')
        .eq('client_id', clientId)
        .eq('arm', 'websites')
        .order('created_at', { ascending: false }),
    ])
    if (ce || !c) {
      setError('הלקוחה לא נמצאה')
      return
    }
    setClient(c)
    setProjects(ps || [])
    setProjectId((cur) => cur || ps?.find((p) => p.status === 'active')?.id || ps?.[0]?.id || null)
  }, [clientId])

  const loadProject = useCallback(async () => {
    if (!projectId) return
    const [{ data: t }, { data: pay }, { data: ev }] = await Promise.all([
      supabase.from('tasks').select(TASK_FIELDS).eq('project_id', projectId).order('position'),
      supabase.from('project_payments').select('*').eq('project_id', projectId).order('position').order('created_at'),
      supabase
        .from('events')
        .select('id, type, text, created_at, actor')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .limit(30),
    ])
    setTasks(t || [])
    setPayments(pay || [])
    setEvents(ev || [])
  }, [projectId])

  useEffect(() => {
    loadProjects()
    supabase
      .from('surveys')
      .select('id, responses(updated_at)')
      .eq('client_id', clientId)
      .maybeSingle()
      .then(({ data }) => setSurvey(data || null))
    supabase
      .from('documents')
      .select('id, title, updated_at')
      .eq('client_id', clientId)
      .order('created_at')
      .then(({ data }) => setDocuments(data || []))
  }, [clientId, loadProjects])

  useEffect(() => {
    loadProject()
  }, [loadProject])

  const reloadAll = () => {
    loadProjects()
    loadProject()
  }

  if (error) return <CrmLayout><p className="late-text">{error}</p></CrmLayout>
  if (!client || !projects || !stages) return <CrmLayout><p>טוען...</p></CrmLayout>

  const project = projects.find((p) => p.id === projectId)
  const flow = stages.filter((s) => s.in_flow)
  const stage = stages.find((s) => s.key === project?.stage)
  const curIndex = flow.findIndex((s) => s.key === project?.stage)
  const next = curIndex >= 0 ? flow[curIndex + 1] : null
  const ball = { me: 'הכדור אצלי', client: 'הכדור אצל הלקוחה', paused: 'בהולד', done: 'באוויר' }[stage?.owner]
  const wa = whatsappHref(client.phone)

  const open = tasks.filter((t) => t.status === 'open')
  const done = tasks.filter((t) => t.status === 'done')
  // A live site stays live. A maintenance task is a task on it with stage 'maintenance'; while one is open the status reads
  // "maintenance task", and when the last one is done it goes back to "live" with no change to the live date.
  const inMaintenance = project?.stage === 'live' && open.some((t) => t.stage === 'maintenance')
  const nextTask = open.find((t) => t.stage === project?.stage) || open[0]
  const totalMinutes = tasks.reduce((s, t) => s + (t.minutes_spent || 0), 0)

  async function setStage(key) {
    const s = stages.find((x) => x.key === key)
    if (!window.confirm(`להעביר את ${client.name} ל״${s.label}״?`)) return
    const { error } = await supabase.from('projects').update({ stage: key, status: 'active' }).eq('id', project.id)
    if (error) alert('השמירה נכשלה')
    reloadAll()
  }

  async function startNext() {
    if (!nextTask) return
    if (!nextTask.timer_started_at) {
      await supabase.from('tasks').update({ timer_started_at: new Date().toISOString() }).eq('id', nextTask.id)
    }
    loadProject()
  }

  return (
    <CrmLayout>
      <Link to="/websites" className="back-link">→ חזרה לאתרים</Link>

      <section className="card file-hero">
        <div className="file-hero-top">
          <span className="avatar big">{client.name.slice(0, 1)}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1>{client.name}</h1>
            <div className="muted">
              {[project?.kind, client.contact_name, project && `התחיל ${shortDate(project.created_at)}`].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div className="hero-actions">
            {inMaintenance ? (
              <span className="pill me">משימת תחזוקה</span>
            ) : (
              ball && <span className={`pill ${stage?.owner === 'client' ? 'client' : stage?.owner === 'done' ? 'done' : 'me'}`}>{ball}</span>
            )}
            {wa && (
              <a className="btn btn-ghost btn-sm" href={wa} target="_blank" rel="noreferrer">
                וואטסאפ
              </a>
            )}
            {next && project?.status === 'active' && (
              <button className="btn btn-primary btn-sm" onClick={() => setStage(next.key)}>
                ל״{next.label}״ ←
              </button>
            )}
          </div>
        </div>

        {projects.length > 1 && (
          <div className="toolbar">
            {projects.map((p) => (
              <button key={p.id} className={`chip ${p.id === projectId ? 'on' : ''}`} onClick={() => setProjectId(p.id)}>
                {p.name}
                {p.kind ? ` · ${p.kind}` : ''}
              </button>
            ))}
          </div>
        )}

        {!project ? (
          <p className="muted">
            אין עדיין פרויקט ללקוחה הזאת. <NewProjectButton client={client} onDone={reloadAll} />
          </p>
        ) : (
          <>
            <ol className="stepper">
              {flow.map((s, i) => (
                <li key={s.key} className={i < curIndex ? 'past' : i === curIndex ? 'current' : ''}>
                  <button onClick={() => s.key !== project.stage && setStage(s.key)} title={`להעביר ל״${s.label}״`}>
                    <span className="bar" />
                    <span className="label">{s.label}</span>
                    <span className="who">{s.owner === 'client' ? 'אצל הלקוחה' : s.owner === 'me' ? 'אצלי' : ''}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="side-toggle">
              {stages
                .filter((s) => !s.in_flow && s.key !== 'maintenance')
                .map((s) => (
                  <button
                    key={s.key}
                    className={`chip ${project.stage === s.key ? 'on' : ''}`}
                    onClick={() => s.key !== project.stage && setStage(s.key)}
                  >
                    {s.label}
                  </button>
                ))}
              {project.stage_since && (
                <span className="muted">בשלב הנוכחי {daysSince(project.stage_since)} ימים</span>
              )}
            </div>
          </>
        )}
      </section>

      {project && (
        <div className="file-columns">
          <div className="file-main">
            {nextTask && (
              <section className="next-step">
                <div>
                  <small>הצעד הבא</small>
                  <b>{nextTask.title}</b>
                  {nextTask.advance && next && <span>כשמסמנים את זה, הפרויקט עובר לבד ל״{next.label}״</span>}
                </div>
                {!nextTask.timer_started_at && (
                  <button className="btn btn-sm next-step-btn" onClick={startNext}>
                    ▶ להתחיל לעבוד
                  </button>
                )}
              </section>
            )}

            <section className="card">
              <div className="section-head">
                <h3>משימות בפרויקט</h3>
                <button className="btn btn-secondary btn-sm" onClick={() => setAdding((v) => !v)}>
                  {project.stage === 'live' ? '+ משימת תחזוקה' : '+ משימה'}
                </button>
              </div>
              {adding && (
                <NewTaskForm
                  arm="websites"
                  projects={[project]}
                  projectId={project.id}
                  forceStage={project.stage === 'live' ? 'maintenance' : undefined}
                  onDone={() => {
                    setAdding(false)
                    loadProject()
                  }}
                />
              )}
              {open.length === 0 && <p className="muted">אין משימות פתוחות בפרויקט.</p>}
              {open.map((t) => (
                <TaskRow key={t.id} task={t} onChange={reloadAll} showProject={false} />
              ))}
              {done.length > 0 && (
                <details className="done-tasks">
                  <summary>הושלמו ({done.length})</summary>
                  {done.map((t) => (
                    <TaskRow key={t.id} task={t} onChange={reloadAll} showProject={false} />
                  ))}
                </details>
              )}
              {totalMinutes > 0 && <p className="muted">עד עכשיו: {formatMinutes(totalMinutes)} בפרויקט</p>}
            </section>

            <section className="card">
              <h3>מה קרה בפרויקט</h3>
              {events.length === 0 && <p className="muted">עוד אין היסטוריה.</p>}
              <div className="timeline">
                {events.map((e) => (
                  <div key={e.id}>
                    {e.type === 'stage_change' ? `עבר ל״${e.text}״` : e.text}
                    {e.actor === 'system' && <span className="muted"> · אוטומטי</span>}
                    <small>{shortDate(e.created_at)}</small>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="file-side">
            <PaymentCard key={`m-${project.id}-${fresh}`} project={project} payments={payments} onChange={reloadAll} />
            <ProjectFiles
              client={client}
              project={project}
              payments={payments}
              onApplied={async () => {
                await Promise.all([loadProjects(), loadProject()])
                setFresh((n) => n + 1)
              }}
            />
            <section className="card">
              <h3>קישורים וקבצים</h3>
              <div className="file-links">
                <Link to={`/clients/${clientId}/survey`}>
                  שאלון אפיון · {survey === undefined ? '…' : survey === null ? 'לא נוצר' : survey.responses ? 'נענה' : 'טרם נענה'}
                </Link>
                {documents.map((d) => (
                  <Link key={d.id} to={`/clients/${clientId}/documents/${d.id}`}>{d.title}</Link>
                ))}
                <button
                  className="link-btn"
                  onClick={async () => {
                    const { data } = await supabase.from('documents').insert({ client_id: clientId, title: 'מסמך חדש' }).select('id').single()
                    if (data) navigate(`/clients/${clientId}/documents/${data.id}`)
                  }}
                >
                  + מסמך חדש
                </button>
              </div>
              <ProjectLinks project={project} onChange={loadProjects} />
            </section>
            <ContactCard key={`c-${fresh}`} client={client} />
            <NotesCard key={`n-${project.id}-${fresh}`} project={project} />
          </aside>
        </div>
      )}
    </CrmLayout>
  )
}

function NewProjectButton({ client, onDone }) {
  return (
    <button
      className="link-btn"
      onClick={async () => {
        await supabase.from('projects').insert({ client_id: client.id, arm: 'websites', name: client.name, stage: 'lead' })
        onDone()
      }}
    >
      לפתוח פרויקט חדש
    </button>
  )
}

function ProjectLinks({ project, onChange }) {
  const [links, setLinks] = useState(project.links || {})
  const save = useDebouncedSave(async (next) => {
    await supabase.from('projects').update({ links: next }).eq('id', project.id)
    onChange()
  })
  useEffect(() => setLinks(project.links || {}), [project.id])

  return (
    <div className="link-fields">
      {LINKS.map(([k, label]) => (
        <label key={k}>
          <span>
            {label}
            {links[k] && (
              <a href={links[k]} target="_blank" rel="noreferrer"> · פתיחה</a>
            )}
          </span>
          <input
            type="url"
            dir="ltr"
            placeholder="https://"
            value={links[k] || ''}
            onChange={(e) => {
              const next = { ...links, [k]: e.target.value }
              setLinks(next)
              save(next)
            }}
          />
        </label>
      ))}
    </div>
  )
}

function ContactCard({ client }) {
  const [f, setF] = useState(client)
  const save = useDebouncedSave((next) =>
    supabase
      .from('clients')
      .update({ contact_name: next.contact_name, phone: next.phone, email: next.email, instagram: next.instagram })
      .eq('id', client.id)
  )
  const field = (k, label, type = 'text') => (
    <label>
      <span>{label}</span>
      <input
        type={type}
        value={f[k] || ''}
        dir={type === 'text' ? undefined : 'ltr'}
        onChange={(e) => {
          const next = { ...f, [k]: e.target.value }
          setF(next)
          save(next)
        }}
      />
    </label>
  )
  return (
    <section className="card link-fields">
      <h3>פרטי קשר</h3>
      {field('contact_name', 'איש/אשת קשר')}
      {field('phone', 'טלפון', 'tel')}
      {field('email', 'מייל', 'email')}
      {field('instagram', 'אינסטגרם')}
    </section>
  )
}

function NotesCard({ project }) {
  const [notes, setNotes] = useState(project.notes || '')
  const save = useDebouncedSave((v) => supabase.from('projects').update({ notes: v }).eq('id', project.id))
  useEffect(() => setNotes(project.notes || ''), [project.id])
  return (
    <section className="card">
      <h3>הערות</h3>
      <textarea
        rows={5}
        value={notes}
        placeholder="העדפות, דגשים, דברים שחשוב לזכור"
        onChange={(e) => {
          setNotes(e.target.value)
          save(e.target.value)
        }}
        aria-label="הערות"
      />
    </section>
  )
}
