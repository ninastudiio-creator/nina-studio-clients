import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { daysSince, money, shortDate } from './lib'
import { formatMinutes, localDate, useProjectStages } from './tasks'

const DAY = 86400000
const daysBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / DAY))

// Website clients and projects: what is moving now (with its next step and money),
// leads and paused ones, and what finished (with how long it took).
export default function WebProjects() {
  const stages = useProjectStages()
  const [projects, setProjects] = useState(null)
  const [tasks, setTasks] = useState([])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    supabase
      .from('projects')
      .select(
        'id, client_id, name, kind, stage, stage_since, status, price, created_at, updated_at, clients(name, contact_name), project_payments(label, amount, due_date, paid_at)'
      )
      .eq('arm', 'websites')
      .order('updated_at', { ascending: false })
      .then(({ data }) => setProjects(data || []))
    supabase
      .from('tasks')
      .select('id, project_id, title, status, stage, minutes_spent, position, created_at')
      .eq('arm', 'websites')
      .not('project_id', 'is', null)
      .neq('status', 'dropped')
      .then(({ data }) => setTasks(data || []))
  }, [])

  if (!projects || !stages) return <CrmLayout><p>טוען...</p></CrmLayout>

  const stageOf = (k) => stages.find((s) => s.key === k)
  const flow = stages.filter((s) => s.in_flow)
  const t = localDate()
  const needle = q.trim().toLowerCase()
  const match = (p) =>
    !needle || [p.clients?.name, p.clients?.contact_name, p.name, p.kind].some((v) => v?.toLowerCase().includes(needle))
  const list = projects.filter(match)

  const projectTasks = (p) => tasks.filter((x) => x.project_id === p.id)
  const minutesOf = (p) => projectTasks(p).reduce((s, x) => s + (x.minutes_spent || 0), 0)
  const paidOf = (p) => (p.project_payments || []).filter((x) => x.paid_at).reduce((s, x) => s + Number(x.amount || 0), 0)

  const active = list.filter((p) => p.status === 'active' && !['lead', 'discovery', 'hold', 'maintenance'].includes(p.stage))
  const leads = list.filter((p) => p.status === 'active' && ['lead', 'discovery'].includes(p.stage))
  const paused = list.filter((p) => p.status === 'active' && ['hold', 'maintenance'].includes(p.stage))
  const finished = list
    .filter((p) => p.status !== 'active')
    .sort((a, b) => (b.stage_since || '').localeCompare(a.stage_since || ''))

  // Averages over finished projects (only where there is data).
  const durations = finished.filter((p) => p.status === 'done' && p.stage_since).map((p) => daysBetween(p.created_at, p.stage_since))
    .filter((d) => d > 0) // projects brought in from Notion have no real start date
  const measured = finished.map(minutesOf).filter((m) => m > 0)
  const avg = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0)

  const STATUS = {
    active: ['בעבודה', 'me'],
    leads: ['ליד', 'client'],
    paused: ['בהולד', 'neutral'],
    done: ['הסתיים', 'done'],
  }
  const statusOf = (p) =>
    p.status !== 'active'
      ? 'done'
      : ['lead', 'discovery'].includes(p.stage)
        ? 'leads'
        : ['hold', 'maintenance'].includes(p.stage)
          ? 'paused'
          : 'active'
  const groups = { active, leads, paused, done: finished }
  const rows = (filter === 'all' ? [...active, ...leads, ...paused, ...finished] : groups[filter])

  return (
    <CrmLayout>
      <div className="web-head">
        <h1>לקוחות ופרויקטים · אתרים</h1>
        <input
          type="search"
          className="projects-search"
          placeholder="חיפוש לקוחה או פרויקט"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="חיפוש"
        />
      </div>

      <div className="toolbar">
        {[['all', 'הכל', list.length], ...Object.entries(STATUS).map(([k, [label]]) => [k, label, groups[k].length])].map(
          ([k, label, n]) => (
            <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {label} <span className="muted">{n}</span>
            </button>
          )
        )}
      </div>

      {(durations.length > 0 || measured.length > 0) && (
        <p className="muted">
          {durations.length > 0 && `פרויקט לוקח בממוצע ${Math.round(avg(durations))} ימים מההתחלה ועד האוויר`}
          {durations.length > 0 && measured.length > 0 && ' · '}
          {measured.length > 0 && `כ-${formatMinutes(Math.round(avg(measured)))} עבודה (לפי ${measured.length} פרויקטים שנמדדו)`}
        </p>
      )}

      <section className="card projects-table">
        <div className="pt-row pt-head">
          <span>לקוחה</span>
          <span>סטטוס</span>
          <span>שלב</span>
          <span>הצעד הבא</span>
          <span>זמן</span>
          <span>כסף</span>
        </div>
        {rows.length === 0 && <p className="muted" style={{ padding: '0 18px' }}>לא נמצאו פרויקטים.</p>}
        {rows.map((p) => {
          const st = statusOf(p)
          const s = stageOf(p.stage)
          const i = flow.findIndex((x) => x.key === p.stage)
          const open = projectTasks(p)
            .filter((x) => x.status === 'open')
            .sort((a, b) => (a.stage === p.stage ? 0 : 1) - (b.stage === p.stage ? 0 : 1) || (a.position ?? 0) - (b.position ?? 0))
          const days = daysSince(p.stage_since)
          const late = st === 'active' && s?.late_days && days > s.late_days
          const mins = minutesOf(p)
          const dur = st === 'done' && p.status === 'done' ? daysBetween(p.created_at, p.stage_since) : 0
          const nextPay = (p.project_payments || [])
            .filter((x) => !x.paid_at)
            .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'))[0]
          return (
            <Link key={p.id} to={`/websites/${p.client_id}`} className={`pt-row ${st === 'done' ? 'is-done' : ''}`}>
              <span className="pt-client">
                <span className="avatar">{(p.clients?.name || '?').slice(0, 1)}</span>
                <span style={{ minWidth: 0 }}>
                  <b>{p.clients?.name || '—'}</b>
                  <span className="muted small pt-sub">{[p.name !== p.clients?.name && p.name, p.kind].filter(Boolean).join(' · ')}</span>
                </span>
              </span>
              <span>
                <span className={`pill ${STATUS[st][1]}`}>{p.status === 'dropped' ? 'בוטל' : STATUS[st][0]}</span>
              </span>
              <span>
                {st === 'done' ? (
                  <span className="muted">{p.status === 'dropped' ? '—' : `באוויר · ${shortDate(p.stage_since)}`}</span>
                ) : (
                  <>
                    <span>{s?.label}</span>
                    {i >= 0 && (
                      <span className="pt-progress">
                        {flow.map((x, j) => (
                          <i key={x.key} className={j < i ? 'past' : j === i ? 'current' : ''} />
                        ))}
                      </span>
                    )}
                    <span className={`small ${late ? 'late-text' : 'muted'}`}>
                      {s?.owner === 'client' ? 'אצל הלקוחה' : 'אצלי'} · {days} ימים
                    </span>
                  </>
                )}
              </span>
              <span>
                {st === 'done' ? (
                  <span className="muted">—</span>
                ) : open[0] ? (
                  <>
                    <span>{open[0].title}</span>
                    {open.length > 1 && <span className="muted small"> · עוד {open.length - 1}</span>}
                  </>
                ) : (
                  <span className="late-text small">אין משימה פתוחה</span>
                )}
              </span>
              <span className="muted">
                {dur > 0 && <span>{dur} ימים</span>}
                {mins > 0 && <span className="small"> {dur > 0 ? '· ' : ''}{formatMinutes(mins)} עבודה</span>}
                {!dur && !mins && '—'}
              </span>
              <span>
                {p.price ? money(p.price) : <span className="muted">—</span>}
                {p.price > 0 && st !== 'done' && <span className="muted small"> · שולם {money(paidOf(p))}</span>}
                {nextPay?.due_date && st !== 'done' && (
                  <span className={`small pt-sub ${nextPay.due_date <= t ? 'late-text' : 'muted'}`}>
                    {nextPay.label} · {shortDate(nextPay.due_date)}
                  </span>
                )}
              </span>
            </Link>
          )
        })}
      </section>
    </CrmLayout>
  )
}
