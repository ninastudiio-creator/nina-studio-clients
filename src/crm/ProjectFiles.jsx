import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { partName, termsKey } from './PaymentCard'
import { money, shortDate } from './lib'

// Files on a client's website file. A price quote is read by the agent (Claude), and what it found
// can be poured into the file with one approval: price, payments, scope, deadline, contact details.

const KINDS = {
  quote: 'הצעת מחיר',
  invoice: 'חשבונית / קבלה',
  contract: 'חוזה',
  brief: 'אפיון / בריף',
  design: 'עיצוב',
  other: 'אחר',
}

// Morning names its PDFs "<number> <client>.pdf", so a name that starts with a number is an invoice/receipt.
const guessKind = (name) =>
  /חשבונית|קבלה|invoice|receipt/i.test(name) || /^\d{4,}\s/.test(name)
    ? 'invoice'
    : /הצע|quote|proposal|price|מחיר/i.test(name)
    ? 'quote'
    : /חוזה|הסכם|contract|agreement/i.test(name)
      ? 'contract'
      : /אפיון|בריף|brief|שאלון/i.test(name)
        ? 'brief'
        : /עיצוב|design|figma|סקיצ/i.test(name)
          ? 'design'
          : 'other'

// "מקדמה - עם החתימה על ההצעה" → "מקדמה" (the timing is kept apart, in small print).
const shortLabel = (l = '') => l.split(/\s[-–—]\s/)[0].trim() || l

const READ_KINDS = ['quote', 'invoice']

const readable = (mime) => /pdf|image\/(png|jpeg|webp|gif)/.test(mime || '')

function sizeText(n) {
  if (!n) return ''
  if (n < 1024 * 1024) return `${Math.round(n / 1024)}KB`
  return `${(n / 1024 / 1024).toFixed(1)}MB`
}

export default function ProjectFiles({ client, project, payments, onApplied }) {
  const [files, setFiles] = useState(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('project_files')
      .select('*')
      .eq('client_id', client.id)
      .order('created_at', { ascending: false })
    setFiles(data || [])
  }, [client.id])

  useEffect(() => {
    load()
  }, [load])

  // While a quote is being read, check again every few seconds.
  const waiting = (files || []).some((f) => f.parse_status === 'pending')
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [waiting, load])

  async function upload(list) {
    setBusy(true)
    for (const file of list) {
      const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '').toLowerCase()
      const path = `${client.id}/${crypto.randomUUID()}${ext}`
      const { error } = await supabase.storage.from('project-files').upload(path, file, { contentType: file.type || undefined })
      if (error) {
        alert(`ההעלאה נכשלה: ${file.name}`)
        continue
      }
      const kind = guessKind(file.name)
      await supabase.from('project_files').insert({
        client_id: client.id,
        project_id: project?.id || null,
        name: file.name,
        path,
        size: file.size,
        mime: file.type,
        kind,
        parse_status: READ_KINDS.includes(kind) && readable(file.type) ? 'pending' : 'none',
      })
    }
    setBusy(false)
    load()
  }

  async function open(f) {
    const { data, error } = await supabase.storage.from('project-files').createSignedUrl(f.path, 3600)
    if (error) return alert('לא הצלחתי לפתוח את הקובץ')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function setKind(f, kind) {
    const fields = { kind }
    // Changing to a kind that is read (quote/invoice) reads the file again with the right questions.
    if (READ_KINDS.includes(kind) && readable(f.mime) && kind !== f.kind) {
      fields.parse_status = 'pending'
      fields.extracted = null
      fields.applied_at = null
    }
    await supabase.from('project_files').update(fields).eq('id', f.id)
    load()
  }

  async function remove(f) {
    if (!window.confirm(`למחוק את "${f.name}"?`)) return
    await supabase.storage.from('project-files').remove([f.path])
    await supabase.from('project_files').delete().eq('id', f.id)
    load()
  }

  return (
    <section
      className={`card files-card ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files?.length) upload([...e.dataTransfer.files])
      }}
    >
      <div className="section-head">
        <h3>קבצים</h3>
        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'מעלה…' : '+ העלאה'}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) upload([...e.target.files])
            e.target.value = ''
          }}
        />
      </div>
      {files && files.length === 0 && (
        <p className="muted small" style={{ margin: 0 }}>
          גוררים לכאן קבצים, או לוחצים "העלאה". הצעת מחיר (PDF) נקראת לבד, והפרטים שבה נכנסים לתיק באישור שלך.
        </p>
      )}
      {(files || []).map((f) => (
        <div key={f.id} className="file-row">
          <div className="file-line">
            <button type="button" className="file-name" onClick={() => open(f)} title="פתיחה">
              📄 {f.name}
            </button>
            <select value={f.kind} onChange={(e) => setKind(f, e.target.value)} aria-label="סוג הקובץ">
              {Object.entries(KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button type="button" className="tm-x" onClick={() => remove(f)} aria-label={`למחוק: ${f.name}`}>
              ✕
            </button>
          </div>
          <div className="muted small">
            {shortDate(f.created_at)}
            {f.size ? ` · ${sizeText(f.size)}` : ''}
            {f.parse_status === 'pending' && ` · ⏳ קוראת את ${f.kind === 'invoice' ? 'החשבונית' : 'ההצעה'}… (עד דקה)`}
            {f.parse_status === 'error' && <span className="late-text"> · לא הצלחתי לקרוא: {f.parse_error}</span>}
            {f.applied_at && f.parse_status === 'done' && ` · ✓ טופל ${shortDate(f.applied_at)}`}
          </div>
          {f.kind === 'invoice' && f.parse_status === 'done' && f.extracted && (
            <InvoiceResult file={f} project={project} payments={payments} onDone={() => { load(); onApplied?.() }} />
          )}
          {f.kind === 'quote' && f.parse_status === 'done' && f.extracted && !f.applied_at && (
            <QuoteReview file={f} client={client} project={project} payments={payments} onDone={() => { load(); onApplied?.() }} />
          )}
        </div>
      ))}
    </section>
  )
}

// What was found in the quote, with a tick for each part that should go into the file.
function QuoteReview({ file, client, project, payments, onDone }) {
  const x = file.extracted
  const hasPayments = (payments || []).length > 0
  const contact = [
    ['contact_name', 'איש/אשת קשר', x.contact_name],
    ['phone', 'טלפון', x.phone],
    ['email', 'מייל', x.email],
  ].filter(([k, , v]) => v && !client[k])
  const [pick, setPick] = useState({
    price: x.total_price != null && project && Number(project.price || 0) !== Number(x.total_price),
    payments: (x.payments || []).length > 0 && !hasPayments,
    scope: (x.scope || []).length > 0 || !!x.timeline,
    due: !!x.due_date && !project?.due_date,
    contact: contact.length > 0,
  })
  const [saving, setSaving] = useState(false)
  const toggle = (k) => setPick({ ...pick, [k]: !pick[k] })

  async function apply() {
    setSaving(true)
    const fields = {}
    if (pick.price) {
      fields.price = x.total_price
      if (x.vat === 'included' || x.vat === 'excluded') fields.price_vat = x.vat
    }
    if (pick.due) fields.due_date = x.due_date
    if (pick.scope) {
      const lines = [
        `מהצעת המחיר (${file.name}):`,
        ...(x.project_kind ? [x.project_kind] : []),
        ...(x.scope || []).map((s) => `• ${s}`),
        ...(x.timeline ? [`לוח זמנים: ${x.timeline}`] : []),
      ]
      fields.notes = [project.notes, lines.join('\n')].filter(Boolean).join('\n\n')
    }
    if (Object.keys(fields).length) await supabase.from('projects').update(fields).eq('id', project.id)
    if (pick.payments) {
      // The quote's split becomes the payment terms (50/50 …); it replaces the unpaid parts.
      const base = Number(pick.price ? x.total_price : project.price) || Number(x.total_price) || 0
      const pcts = x.payments.map((p) => (base > 0 && p.amount != null ? Math.round((p.amount / base) * 10000) / 100 : null))
      const known = pcts.every((v) => v != null)
      const key = known ? termsKey(pcts) : 'custom'
      const n = x.payments.length
      await supabase.from('project_payments').delete().eq('project_id', project.id).is('paid_at', null).not('percent', 'is', null)
      await supabase.from('project_payments').insert(
        x.payments.map((p, i) => ({
          project_id: project.id,
          label: key === 'custom' ? shortLabel(p.label) : partName(i, n),
          amount: p.amount,
          percent: pcts[i],
          position: i,
        }))
      )
      await supabase.from('projects').update({ payment_terms: key }).eq('id', project.id)
    }
    if (pick.contact) {
      await supabase
        .from('clients')
        .update(Object.fromEntries(contact.map(([k, , v]) => [k, v])))
        .eq('id', client.id)
    }
    await supabase.from('project_files').update({ applied_at: new Date().toISOString() }).eq('id', file.id)
    setSaving(false)
    onDone()
  }

  const Row = ({ k, label, children, disabled }) => (
    <label className={`qr-row ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={!!pick[k]} disabled={disabled} onChange={() => toggle(k)} />
      <span>
        <b>{label}</b>
        <span className="qr-val">{children}</span>
      </span>
    </label>
  )

  return (
    <div className="quote-review">
      <div className="qr-head">✨ מה מצאתי בהצעה</div>
      {x.summary && <p className="small" style={{ margin: '0 0 8px' }}>{x.summary}</p>}
      {!project && <p className="small late-text">אין פרויקט פתוח ללקוחה, אז אפשר רק לשמור פרטי קשר.</p>}
      {x.total_price != null && (
        <Row k="price" label="מחיר" disabled={!project}>
          {money(x.total_price)}
          {x.vat === 'excluded' ? ' + מע"מ' : x.vat === 'included' ? ' כולל מע"מ' : ''}
          {project?.price ? <span className="muted"> (בתיק עכשיו: {money(project.price)})</span> : null}
        </Row>
      )}
      {(x.payments || []).length > 0 && (
        <Row k="payments" label={`פריסת תשלומים (${x.payments.length})`} disabled={!project}>
          {x.payments.map((p) => `${p.label}${p.amount != null ? ` ${money(p.amount)}` : ''}`).join(' · ')}
          {hasPayments && <span className="muted"> · כבר יש תשלומים בתיק, הם יתווספו אליהם</span>}
        </Row>
      )}
      {((x.scope || []).length > 0 || x.timeline) && (
        <Row k="scope" label="מה כלול ולוח זמנים → להערות" disabled={!project}>
          {[x.project_kind, ...(x.scope || [])].filter(Boolean).join(' · ')}
          {x.timeline ? ` · ${x.timeline}` : ''}
        </Row>
      )}
      {x.due_date && (
        <Row k="due" label="תאריך סיום" disabled={!project}>
          {shortDate(x.due_date)}
        </Row>
      )}
      {contact.length > 0 && (
        <Row k="contact" label="פרטי קשר חסרים">
          {contact.map(([, l, v]) => `${l}: ${v}`).join(' · ')}
        </Row>
      )}
      {x.valid_until && <p className="muted small" style={{ margin: '6px 0 0' }}>ההצעה בתוקף עד {shortDate(x.valid_until)}</p>}
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn btn-primary btn-sm" disabled={saving || !Object.values(pick).some(Boolean)} onClick={apply}>
          {saving ? 'מכניסה…' : 'להכניס לתיק'}
        </button>
        <button
          className="link-btn small"
          onClick={async () => {
            await supabase.from('project_files').update({ applied_at: new Date().toISOString() }).eq('id', file.id)
            onDone()
          }}
        >
          לא צריך
        </button>
      </div>
    </div>
  )
}

// An invoice/receipt that was read: if Morning has it, it is already linked and the payment marked paid.
// Otherwise, one click marks the right payment as paid (or adds it as a paid payment).
function InvoiceResult({ file, project, payments, onDone }) {
  const x = file.extracted
  const [docId, setDocId] = useState(undefined)
  const [saving, setSaving] = useState(false)
  const num = String(x.number || '').replace(/\D/g, '')
  const paidBy = docId ? (payments || []).find((p) => p.morning_doc_id === docId) : null
  const open = (payments || []).filter((p) => !p.paid_at)
  const near = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) <= 2
  const guess = open.find((p) => near(p.amount, x.total) || near(Number(p.amount) * 1.18, x.total) || near(p.amount, x.before_vat))
  const [choice, setChoice] = useState(guess?.id || (open[0]?.id ?? 'new'))

  useEffect(() => {
    if (!num) return setDocId(null)
    supabase
      .from('morning_documents')
      .select('id')
      .eq('number', num)
      .in('type', [305, 320, 400])
      .limit(1)
      .then(({ data }) => setDocId(data?.[0]?.id || null))
  }, [num])

  async function apply() {
    if (!project) return
    setSaving(true)
    const date = x.date || new Date().toISOString().slice(0, 10)
    if (choice === 'new') {
      await supabase.from('project_payments').insert({
        project_id: project.id,
        label: x.description || 'תשלום',
        amount: x.before_vat ?? x.total,
        paid_at: date,
        morning_doc_id: docId || null,
        position: payments?.length || 0,
      })
    } else {
      await supabase.from('project_payments').update({ paid_at: date, morning_doc_id: docId || null }).eq('id', choice)
    }
    await supabase.from('project_files').update({ applied_at: new Date().toISOString() }).eq('id', file.id)
    setSaving(false)
    onDone()
  }

  const kind = { tax_invoice_receipt: 'חשבונית מס/קבלה', receipt: 'קבלה', tax_invoice: 'חשבונית מס', other: 'מסמך' }[x.doc_type] || 'מסמך'
  return (
    <div className="quote-review">
      <div className="qr-head">
        🧾 {kind} {x.number} · {money(x.total)}
        {x.date ? ` · ${shortDate(x.date)}` : ''}
      </div>
      {x.description && <p className="small" style={{ margin: '0 0 6px' }}>{x.description}</p>}
      {paidBy ? (
        <p className="small" style={{ margin: 0 }}>
          ✓ נמצאה במורנינג ושויכה לפרויקט. התשלום "{paidBy.label}" סומן כשולם.
        </p>
      ) : file.applied_at ? (
        <p className="small" style={{ margin: 0 }}>✓ טופל</p>
      ) : !x.paid ? (
        <p className="small muted" style={{ margin: 0 }}>זו חשבונית בלי קבלה, כלומר עוד לא סומן שהכסף התקבל.</p>
      ) : (
        <>
          <p className="small" style={{ margin: '0 0 6px' }}>
            {docId ? 'נמצאה במורנינג. ' : ''}לאיזה תשלום זה שייך?
          </p>
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="איזה תשלום שולם">
              {open.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} · {money(p.amount)}
                </option>
              ))}
              <option value="new">תשלום חדש ששולם</option>
            </select>
            <button className="btn btn-primary btn-sm" disabled={saving || !project} onClick={apply}>
              {saving ? 'מסמנת…' : 'לסמן ששולם'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
