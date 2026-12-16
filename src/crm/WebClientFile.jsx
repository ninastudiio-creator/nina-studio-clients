import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import ProjectFiles from './ProjectFiles'
import { daysSince, money, shortDate, whatsappHref } from './lib'
import { NewTaskForm, TASK_FIELDS, TaskRow, formatMinutes, localDate, useProjectStages } from './tasks'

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
        .select('id, client_id, name, kind, stage, stage_since, status, price, price_vat, due_date, links, notes, created_at')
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
            {ball && <span className={`pill ${stage?.owner === 'client' ? 'client' : stage?.owner === 'done' ? 'done' : 'me'}`}>{ball}</span>}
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
                .filter((s) => !s.in_flow)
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
                  + משימה
                </button>
              </div>
              {adding && (
                <NewTaskForm
                  arm="websites"
                  projects={[project]}
                  projectId={project.id}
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
            <MoneyCard key={`m-${project.id}-${fresh}`} project={project} payments={payments} onChange={reloadAll} />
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

function MoneyCard({ project, payments, onChange }) {
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState('')
  const [price, setPrice] = useState(project.price ?? '')
  const savePrice = useDebouncedSave((v) =>
    supabase.from('projects').update({ price: v === '' ? null : Number(v) }).eq('id', project.id)
  )
  const t = localDate()
  const paid = payments.filter((p) => p.paid_at).reduce((s, p) => s + Number(p.amount || 0), 0)
  // VAT: website prices are usually quoted before VAT (18%). What the client actually pays is shown next to it.
  const vat = project.price_vat || 'excluded'
  const withVat = (n) => (vat === 'excluded' ? Math.round(Number(n || 0) * 1.18) : Number(n || 0))
  const VAT_LABEL = { excluded: '+ מע״מ', included: 'כולל מע״מ', none: 'בלי מע״מ' }
  const nextVat = { excluded: 'included', included: 'none', none: 'excluded' }

  useEffect(() => setPrice(project.price ?? ''), [project.id, project.price])

  async function add(e) {
    e.preventDefault()
    if (!label.trim()) return
    await supabase.from('project_payments').insert({
      project_id: project.id,
      label: label.trim(),
      amount: amount === '' ? null : Number(amount),
      due_date: due || null,
      position: payments.length,
    })
    setLabel('')
    setAmount('')
    setDue('')
    onChange()
  }

  async function togglePaid(p) {
    await supabase.from('project_payments').update({ paid_at: p.paid_at ? null : t }).eq('id', p.id)
    onChange()
  }

  return (
    <section className="card">
      <h3>כסף</h3>
      <label className="money-line">
        <span>מחיר הפרויקט</span>
        <input
          type="number"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value)
            savePrice(e.target.value)
          }}
          aria-label="מחיר הפרויקט"
        />
        <button
          type="button"
          className="chip vat-chip"
          title="לחיצה משנה"
          onClick={async () => {
            await supabase.from('projects').update({ price_vat: nextVat[vat] }).eq('id', project.id)
            onChange()
          }}
        >
          {VAT_LABEL[vat]}
        </button>
      </label>
      {vat === 'excluded' && Number(price) > 0 && (
        <div className="muted small vat-total">סה״כ עם מע״מ: {money(withVat(price))}</div>
      )}
      {payments.map((p) => (
        <div key={p.id} className="money-line">
          <span className="pay-name">
            <b>{p.label}</b>
            {p.when_text && <small className="muted">{p.when_text}</small>}
            {p.due_date && !p.paid_at && <small className={p.due_date < t ? 'late-text' : 'muted'}>עד {shortDate(p.due_date)}</small>}
            {p.paid_at && <small className="muted">שולם {shortDate(p.paid_at)}{p.morning_doc_id ? ' · לפי מורנינג' : ''}</small>}
          </span>
          <span className="pay-amount">
            {money(p.amount)}
            {vat === 'excluded' && p.amount ? <small className="muted">{money(withVat(p.amount))} עם מע״מ</small> : null}
          </span>
          <button className={`pill ${p.paid_at ? 'done' : p.due_date && p.due_date <= t ? 'flag' : 'neutral'}`} onClick={() => togglePaid(p)}>
            {p.paid_at ? 'שולם' : 'לסמן ששולם'}
          </button>
        </div>
      ))}
      {payments.length > 0 && (
        <div className="muted">
          שולם עד עכשיו: {money(paid)}
          {vat === 'excluded' && paid > 0 ? ` (${money(withVat(paid))} עם מע״מ)` : ''}
        </div>
      )}
      <form className="pay-form" onSubmit={add}>
        <input type="text" placeholder="תשלום (למשל: מקדמה)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="שם התשלום" />
        <input type="number" placeholder="סכום" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="סכום" />
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="מועד" />
        <button className="btn btn-secondary btn-sm" disabled={!label.trim()}>הוספה</button>
      </form>
    </section>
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
