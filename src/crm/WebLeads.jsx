import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { daysSince, shortDate, whatsappHref } from './lib'

// Website leads: website projects at the lead / discovery stage.
// From here a lead moves on (call held, closed → work starts) or is marked as not closed, with a reason.

const SOURCES = ['אינסטגרם', 'המלצה', 'גוגל', 'לקוחה חוזרת', 'אחר']
const LOST = ['יקר לה', 'בחרה מישהו אחר', 'לא ענתה', 'לא הזמן', 'לא מתאים לי']
const LEAD_STAGES = ['lead', 'discovery']
const STAGE_TEXT = { lead: 'ליד חדש', discovery: 'שיחת אפיון' }

export default function WebLeads() {
  const [list, setList] = useState(null)
  const [adding, setAdding] = useState(false)
  const [showLost, setShowLost] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('projects')
      .select('id, client_id, name, kind, stage, stage_since, status, lead_source, lost_reason, notes, created_at, clients(name, contact_name, phone)')
      .eq('arm', 'websites')
      .order('created_at', { ascending: false })
    setList(data || [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function move(p, fields) {
    await supabase.from('projects').update(fields).eq('id', p.id)
    load()
  }

  if (!list) {
    return (
      <CrmLayout>
        <h1>לידים · אתרים</h1>
        <p>טוען...</p>
      </CrmLayout>
    )
  }

  const open = list.filter((p) => p.status === 'active' && LEAD_STAGES.includes(p.stage))
  const lost = list.filter((p) => p.status === 'dropped' && (p.lost_reason || LEAD_STAGES.includes(p.stage)))
  const year = String(new Date().getFullYear())
  const thisYear = list.filter((p) => p.created_at?.startsWith(year))
  const won = thisYear.filter((p) => p.status !== 'dropped' && !LEAD_STAGES.includes(p.stage))
  const decided = thisYear.filter((p) => !LEAD_STAGES.includes(p.stage) || p.status === 'dropped')
  const rate = decided.length ? Math.round((won.length / decided.length) * 100) : null

  return (
    <CrmLayout>
      <div className="web-head">
        <h1>לידים · אתרים</h1>
        <button className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
          + ליד חדש
        </button>
      </div>

      <div className="wl-kpis">
        <span><b>{open.length}</b> פתוחים</span>
        <span><b>{won.length}</b> נסגרו השנה</span>
        {rate != null && <span><b>{rate}%</b> סגירה</span>}
      </div>

      {adding && <NewLead onDone={() => { setAdding(false); load() }} />}

      {open.length === 0 ? (
        <div className="card muted">אין לידים פתוחים כרגע.</div>
      ) : (
        <div className="wl-list">
          {open.map((p) => (
            <LeadRow key={p.id} p={p} onMove={move} />
          ))}
        </div>
      )}

      {lost.length > 0 && (
        <div className="wl-lost">
          <button className="pc-add" onClick={() => setShowLost((v) => !v)}>
            {showLost ? '▾' : '▸'} לא נסגרו ({lost.length})
          </button>
          {showLost && (
            <ul>
              {lost.map((p) => (
                <li key={p.id}>
                  <Link to={`/websites/${p.client_id}`}>{p.clients?.name || p.name}</Link>
                  <span className="muted">{p.lost_reason || '—'}</span>
                  <span className="muted">{shortDate(p.created_at)}</span>
                  <button className="pc-add" onClick={() => move(p, { status: 'active', stage: 'lead', stage_since: new Date().toISOString(), lost_reason: null })}>
                    להחזיר
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </CrmLayout>
  )
}

function LeadRow({ p, onMove }) {
  const [asking, setAsking] = useState(false)
  const days = daysSince(p.stage_since || p.created_at)
  const late = days >= (p.stage === 'lead' ? 2 : 4)
  const wa = whatsappHref(p.clients?.phone)
  const now = new Date().toISOString()

  return (
    <div className="card wl-row">
      <div className="wl-main">
        <Link to={`/websites/${p.client_id}`} className="wl-name">
          {p.clients?.name || p.name}
        </Link>
        <div className="wl-meta">
          {[p.kind, p.lead_source, p.clients?.contact_name].filter(Boolean).join(' · ')}
        </div>
        {p.notes && <div className="wl-note">{p.notes.split('\n')[0]}</div>}
      </div>
      <div className="wl-stage">
        <b>{STAGE_TEXT[p.stage]}</b>
        <span className={late ? 'late-text' : 'muted'}>{days === 0 ? 'היום' : `לפני ${days} ימים`}</span>
      </div>
      <div className="wl-actions">
        {asking ? (
          <div className="wl-why">
            <span className="muted">למה?</span>
            {LOST.map((r) => (
              <button key={r} className="chip" onClick={() => onMove(p, { status: 'dropped', lost_reason: r, stage_since: now })}>
                {r}
              </button>
            ))}
            <button className="pc-x" style={{ opacity: 0.7 }} onClick={() => setAsking(false)} aria-label="ביטול">✕</button>
          </div>
        ) : (
          <>
            {wa && (
              <a className="wl-wa" href={wa} target="_blank" rel="noreferrer" title="וואטסאפ">
                וואטסאפ
              </a>
            )}
            {p.stage === 'lead' && (
              <button className="btn btn-secondary btn-sm" onClick={() => onMove(p, { stage: 'discovery', stage_since: now })}>
                נקבעה שיחה
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => onMove(p, { stage: 'materials', stage_since: now })}>
              נסגר 🎉
            </button>
            <button className="pc-add" onClick={() => setAsking(true)}>
              לא נסגר
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function NewLead({ onDone }) {
  const [f, setF] = useState({ name: '', phone: '', source: '', kind: 'אתר תדמית', note: '' })
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    if (!f.name.trim()) return
    setSaving(true)
    const { data: c, error } = await supabase
      .from('clients')
      .insert({ name: f.name.trim(), phone: f.phone.trim() || null, lines: ['website'], source: f.source || null })
      .select('id')
      .single()
    if (!error) {
      await supabase.from('projects').insert({
        client_id: c.id,
        arm: 'websites',
        name: f.name.trim(),
        kind: f.kind.trim() || null,
        stage: 'lead',
        lead_source: f.source || null,
        notes: f.note.trim(),
      })
    }
    setSaving(false)
    if (error) return alert('השמירה נכשלה')
    onDone()
  }

  return (
    <form className="card wl-new" onSubmit={submit}>
      <input autoFocus type="text" placeholder="שם הלקוחה / העסק" value={f.name} onChange={set('name')} aria-label="שם" />
      <input type="tel" placeholder="טלפון" value={f.phone} onChange={set('phone')} aria-label="טלפון" />
      <input type="text" placeholder="מה היא צריכה" value={f.kind} onChange={set('kind')} list="wl-kinds" aria-label="מה היא צריכה" />
      <datalist id="wl-kinds">
        <option value="אתר תדמית" />
        <option value="עמוד נחיתה" />
        <option value="חנות" />
        <option value="מיתוג" />
      </datalist>
      <div className="wl-sources">
        {SOURCES.map((s) => (
          <button type="button" key={s} className={`chip ${f.source === s ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, source: x.source === s ? '' : s }))}>
            {s}
          </button>
        ))}
      </div>
      <input type="text" placeholder="הערה (לא חובה)" value={f.note} onChange={set('note')} aria-label="הערה" className="wl-wide" />
      <button className="btn btn-primary btn-sm" disabled={saving || !f.name.trim()}>
        {saving ? 'שומרת…' : 'הוספה'}
      </button>
    </form>
  )
}
