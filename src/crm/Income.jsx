import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { PRODUCTS, money, dateText } from './lib'

// Money that actually came in, from Morning receipts (synced hourly by the WhatsApp agent).
// Counted: 320 tax invoice/receipt + 400 receipt, minus 330 credit notes.
// 300/305 are invoices without payment, so they are left out to avoid double counting.
const PAID = [320, 400]
const CREDIT = 330
const TYPE_HE = { 300: 'חשבון עסקה', 305: 'חשבונית מס', 320: 'חשבונית מס/קבלה', 330: 'זיכוי', 400: 'קבלה' }

const THIS = '#4a6fd1'
const LAST = '#c9c2b3'
const MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳']
const MONTHS_FULL = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']

const signed = (d) => (d.type === CREDIT ? -Number(d.amount) : Number(d.amount))
const isIncome = (d) => PAID.includes(d.type) || d.type === CREDIT
const total = (list) => list.reduce((s, d) => s + signed(d), 0)
const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null)
const pctText = (p, label) => (p === null ? '' : ` · ${p > 0 ? '+' : ''}${p}% ${label}`)

function niceTicks(v) {
  if (v <= 0) return [0, 1000]
  const raw = v / 5
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)
  const ticks = []
  for (let t = 0; t < v + step; t += step) ticks.push(t)
  return ticks
}

function barPath(x, y, w, h) {
  if (h <= 0) return ''
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

const Swatch = ({ color }) => (
  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: color, marginLeft: 6, verticalAlign: 'middle' }} />
)

// This year vs last year, month by month (January on the right).
function YearChart({ months, year }) {
  const [hover, setHover] = useState(null)
  const W = 760, H = 260, top = 16, bottom = 28, left = 8, right = 56
  const ticks = niceTicks(Math.max(...months.flatMap((m) => [m.now, m.last]), 0))
  const max = ticks[ticks.length - 1]
  const band = (W - left - right) / 12
  const bw = Math.min(16, band / 2 - 4)
  const y = (v) => top + (H - top - bottom) * (1 - Math.max(0, v) / max)
  const bandX = (i) => W - right - band * (i + 1)

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={`הכנסות לפי חודש, ${year} מול ${year - 1}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke="#ece8df" strokeWidth="1" />
            <text x={W - right + 8} y={y(t) + 4} fontSize="11" fill="#6b6759" textAnchor="start">
              {t >= 1000 ? `${(t / 1000).toLocaleString('he-IL')}K` : t}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const x = bandX(i)
          const cx = x + band / 2
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={x} y={top} width={band} height={H - top - bottom} fill={hover === i ? '#f4f1eb' : 'transparent'} />
              {/* This year on the right of the pair, last year on the left (RTL reading order). */}
              <path d={barPath(cx + 1, y(m.now), bw, y(0) - y(m.now))} fill={THIS} />
              <path d={barPath(cx - 1 - bw, y(m.last), bw, y(0) - y(m.last))} fill={LAST} />
              <text x={cx} y={H - 8} fontSize="11" fill="#6b6759" textAnchor="middle">{MONTHS[i]}</text>
            </g>
          )
        })}
        <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke="#cfc8ba" strokeWidth="1" />
      </svg>
      {hover !== null && (months[hover].now || months[hover].last) ? (
        <div
          style={{
            position: 'absolute', top: 0, right: `${((W - bandX(hover) - band / 2) / W) * 100}%`, transform: 'translateX(50%)',
            background: '#192648', color: '#fff', borderRadius: 10, padding: '8px 12px', fontSize: 13, pointerEvents: 'none', whiteSpace: 'nowrap',
          }}
        >
          <b>{MONTHS_FULL[hover]}</b><br />
          <Swatch color={THIS} /> {year}: {money(months[hover].now)} ({months[hover].n} קבלות)<br />
          <Swatch color={LAST} /> {year - 1}: {money(months[hover].last)}
        </div>
      ) : null}
    </div>
  )
}

// One or two plain-language observations from the numbers.
function insights(docs, year, view) {
  const out = []
  const now = new Date()
  const byYearMonth = {}
  for (const d of docs) {
    const k = d.document_date.slice(0, 7)
    byYearMonth[k] = (byYearMonth[k] || 0) + signed(d)
  }
  // Average per calendar month over complete past months.
  const thisKey = now.toISOString().slice(0, 7)
  const perMonth = Array.from({ length: 12 }, () => [])
  for (const [k, v] of Object.entries(byYearMonth)) if (k < thisKey) perMonth[Number(k.slice(5, 7)) - 1].push(v)
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null)
  const all = perMonth.flat()
  const overall = avg(all)
  if (overall && year === now.getFullYear()) {
    const next = (now.getMonth() + 1) % 12
    const nextAvg = avg(perMonth[next])
    if (nextAvg !== null && perMonth[next].length) {
      const diff = Math.round(((nextAvg - overall) / overall) * 100)
      if (diff <= -15) out.push(`${MONTHS_FULL[next]} בדרך כלל חלש ב-${-diff}% מחודש ממוצע. זה זמן טוב לקמפיין או למבצע.`)
      else if (diff >= 15) out.push(`${MONTHS_FULL[next]} בדרך כלל חזק ב-${diff}% מחודש ממוצע. כדאי להתכונן לעומס.`)
    }
  }
  if (view.ytdDelta !== null) {
    if (view.ytdDelta <= -10) out.push(`מתחילת השנה נכנס ${-view.ytdDelta}% פחות מאשר באותה תקופה ב-${year - 1}.`)
    else if (view.ytdDelta >= 10) out.push(`מתחילת השנה נכנס ${view.ytdDelta}% יותר מאשר באותה תקופה ב-${year - 1} 🎉`)
  }
  const albums = view.split.albums, other = view.split.other
  if (albums + other > 0 && other / (albums + other) > 0.25) {
    out.push(`${Math.round((other / (albums + other)) * 100)}% מההכנסות השנה לא משויכות להזמנת אלבום (אתרים או קבלות שלא שויכו).`)
  }
  return out
}

export default function Income() {
  const [docs, setDocs] = useState(null)
  const [noReceipt, setNoReceipt] = useState([])
  const [year, setYear] = useState(new Date().getFullYear())
  const [showTable, setShowTable] = useState(false)
  const [error, setError] = useState('')

  const load = () => {
    supabase
      .from('morning_documents')
      .select('id, number, type, document_date, amount, client_name, description, url, order_id, match_method, orders(id, product, profit, price, client_id)')
      .order('document_date', { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(error.message)
        setDocs(data || [])
      })
    const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)
    supabase
      .from('orders')
      .select('id, client_id, ordered_at, price, paid_via, receipt, clients(name), morning_documents(id)')
      .gte('ordered_at', since)
      .gt('price', 0)
      .order('ordered_at', { ascending: false })
      .then(({ data }) =>
        setNoReceipt((data || []).filter((o) => !o.receipt && !o.morning_documents?.length && o.paid_via !== 'שת"פ')),
      )
  }
  useEffect(load, [])

  const income = useMemo(() => (docs || []).filter(isIncome), [docs])
  const years = useMemo(() => [...new Set(income.map((d) => Number(d.document_date.slice(0, 4))))].sort((a, b) => b - a), [income])

  const view = useMemo(() => {
    if (!docs) return null
    const now = new Date()
    const isCurrent = year === now.getFullYear()
    const cutoff = isCurrent ? now.toISOString().slice(5, 10) : '12-31'
    const inYear = income.filter((d) => d.document_date.startsWith(String(year)))
    const lastYearAll = income.filter((d) => d.document_date.startsWith(String(year - 1)))
    const lastYearSame = lastYearAll.filter((d) => d.document_date.slice(5, 10) <= cutoff)
    const months = MONTHS.map((_, i) => {
      const mm = String(i + 1).padStart(2, '0')
      const cur = inYear.filter((d) => d.document_date.slice(5, 7) === mm)
      return { now: total(cur), n: cur.filter((d) => d.type !== CREDIT).length, last: total(lastYearAll.filter((d) => d.document_date.slice(5, 7) === mm)) }
    })
    const mIdx = now.getMonth()
    const day = now.toISOString().slice(8, 10)
    const thisMonth = isCurrent ? months[mIdx].now : null
    const lastYearMonthSoFar = isCurrent
      ? total(lastYearAll.filter((d) => d.document_date.slice(5, 7) === String(mIdx + 1).padStart(2, '0') && d.document_date.slice(8, 10) <= day))
      : null
    const ytd = total(inYear)
    const ytdLast = total(lastYearSame)
    const receipts = inYear.filter((d) => d.type !== CREDIT)

    const products = Object.keys(PRODUCTS)
      .map((p) => {
        const list = inYear.filter((d) => d.orders?.product === p)
        const orderIds = [...new Set(list.map((d) => d.order_id))]
        const profit = orderIds.reduce((s, id) => s + (Number(list.find((d) => d.order_id === id)?.orders?.profit) || 0), 0)
        return { key: p, n: list.length, income: total(list), profit, orders: orderIds.length }
      })
      .filter((p) => p.n)
      .sort((a, b) => b.income - a.income)
    const albums = total(inYear.filter((d) => d.order_id))
    const other = total(inYear.filter((d) => !d.order_id))

    const unlinked = docs.filter((d) => !d.order_id && d.type !== CREDIT && d.match_method !== 'ignored' && d.document_date >= `${year - 1}-01-01`)

    const v = {
      months, thisMonth, lastYearMonthSoFar, ytd, ytdLast, ytdDelta: pct(ytd, ytdLast),
      count: receipts.length, avg: receipts.length ? total(receipts) / receipts.length : 0,
      products, split: { albums, other }, unlinked, cutoff, isCurrent,
    }
    v.tips = insights(income, year, v)
    return v
  }, [docs, income, year])

  const ignore = async (doc) => {
    const { error } = await supabase.from('morning_documents').update({ match_method: 'ignored' }).eq('id', doc.id)
    if (error) return setError(error.message)
    setDocs((list) => list.map((d) => (d.id === doc.id ? { ...d, match_method: 'ignored' } : d)))
  }

  return (
    <CrmLayout>
      <h1>הכנסות</h1>
      <p className="sub">כסף שנכנס בפועל לפי הקבלות במורנינג (כולל מע"מ, פחות זיכויים). מתעדכן כל שעה.</p>
      {error && <p style={{ color: 'var(--color-danger)' }}>{error}</p>}

      <div className="toolbar">
        {years.map((y) => (
          <button key={y} className={`chip ${year === y ? 'on' : ''}`} onClick={() => setYear(y)}>{y}</button>
        ))}
      </div>

      {!view ? (
        <p>טוען...</p>
      ) : !income.length ? (
        <div className="card"><p className="muted">עוד אין קבלות ממורנינג. הסוכן מושך אותן כל שעה.</p></div>
      ) : (
        <>
          <div className="kpis">
            {view.isCurrent && (
              <div className="kpi">
                <b>{money(view.thisMonth)}</b>
                <span>{MONTHS_FULL[new Date().getMonth()]} עד היום{pctText(pct(view.thisMonth, view.lastYearMonthSoFar), `מול ${year - 1}`)}</span>
              </div>
            )}
            <div className="kpi">
              <b>{money(view.ytd)}</b>
              <span>{view.isCurrent ? 'מתחילת השנה' : `כל ${year}`}{pctText(view.ytdDelta, `מול ${year - 1}`)}</span>
            </div>
            <div className="kpi"><b>{view.count}</b><span>קבלות</span></div>
            <div className="kpi"><b>{money(view.avg)}</b><span>קבלה ממוצעת</span></div>
          </div>
          {view.isCurrent && view.ytdLast > 0 && (
            <p className="muted" style={{ marginTop: -8 }}>ההשוואה ל-{year - 1} היא לאותה תקופה (עד {view.cutoff.split('-').reverse().join('.')}).</p>
          )}

          {view.tips.length > 0 && (
            <div className="card" style={{ marginBottom: 16, borderRight: `4px solid ${THIS}` }}>
              <h3 style={{ marginTop: 0 }}>💡 מה רואים</h3>
              {view.tips.map((t) => <p key={t} style={{ margin: '4px 0' }}>{t}</p>)}
            </div>
          )}

          <div className="card" style={{ marginBottom: 16 }}>
            <div className="file-head" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>הכנסות לפי חודש · {year} מול {year - 1}</h3>
              <div className="btn-row" style={{ alignItems: 'center', fontSize: '0.85rem' }}>
                <span><Swatch color={THIS} />{year}</span>
                <span><Swatch color={LAST} />{year - 1}</span>
                <button className="chip" onClick={() => setShowTable((v) => !v)}>{showTable ? 'גרף' : 'טבלה'}</button>
              </div>
            </div>
            {showTable ? (
              <table>
                <thead><tr><th>חודש</th><th>{year}</th><th>קבלות</th><th>{year - 1}</th><th>שינוי</th></tr></thead>
                <tbody>
                  {view.months.map((m, i) => (
                    <tr key={i}>
                      <td>{MONTHS_FULL[i]}</td><td>{money(m.now)}</td><td>{m.n}</td><td>{money(m.last)}</td>
                      <td className="muted">{pct(m.now, m.last) === null ? '' : `${pct(m.now, m.last) > 0 ? '+' : ''}${pct(m.now, m.last)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <YearChart months={view.months} year={year} />
            )}
          </div>

          <div className="crm-grid">
            <div className="card">
              <h3>מאיפה הכסף · {year}</h3>
              <table>
                <tbody>
                  <tr><td>מקושר להזמנת אלבום</td><td>{money(view.split.albums)}</td><td className="muted">{Math.round((view.split.albums / ((view.split.albums + view.split.other) || 1)) * 100)}%</td></tr>
                  <tr><td>לא משויך (אתרים / אחר)</td><td>{money(view.split.other)}</td><td className="muted">{Math.round((view.split.other / ((view.split.albums + view.split.other) || 1)) * 100)}%</td></tr>
                </tbody>
              </table>
              <h3 style={{ marginTop: 20 }}>אלבומים לפי מוצר</h3>
              <table>
                <thead><tr><th>מוצר</th><th>הזמנות</th><th>נכנס</th><th>רווח נטו</th></tr></thead>
                <tbody>
                  {view.products.map((p) => (
                    <tr key={p.key}>
                      <td>
                        {PRODUCTS[p.key]}
                        <div style={{ height: 6, borderRadius: 3, background: THIS, width: `${(p.income / (view.products[0]?.income || 1)) * 100}%`, marginTop: 4 }} />
                      </td>
                      <td>{p.orders}</td>
                      <td>{money(p.income)}</td>
                      <td>{money(p.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted" style={{ margin: '8px 0 0' }}>רווח נטו = מה שנשאר אחרי מע"מ, הדפסה ומשלוח (מתוך ההזמנות ב-CRM).</p>
            </div>

            <div className="card accent-alert">
              <h3>🧾 שולם ואין קבלה ({noReceipt.length})</h3>
              <p className="muted" style={{ marginTop: 0 }}>הזמנות מ-60 הימים האחרונים בלי קבלה במורנינג.</p>
              {noReceipt.length === 0 ? (
                <p className="muted">הכל מסודר 🎉</p>
              ) : (
                noReceipt.map((o) => (
                  <Link key={o.id} to={`/crm/clients/${o.client_id}`} className="list-row">
                    <div><div className="name">{o.clients?.name}</div><div className="muted">{dateText(o.ordered_at)}{o.paid_via ? ` · ${o.paid_via}` : ''}</div></div>
                    <div className="days">{money(o.price)}</div>
                  </Link>
                ))
              )}

              <h3 style={{ marginTop: 20 }}>קבלות שלא שויכו להזמנה ({view.unlinked.length})</h3>
              <p className="muted" style={{ marginTop: 0 }}>מ-{year - 1} והלאה. אם זו קבלה של אתר או משהו שלא קשור לאלבומים, אפשר להסתיר אותה.</p>
              {view.unlinked.slice(0, 30).map((d) => (
                <div key={d.id} className="list-row">
                  <div>
                    <div className="name">{d.client_name || 'ללא שם'}</div>
                    <div className="muted">{dateText(d.document_date)} · {TYPE_HE[d.type] || 'מסמך'} {d.number}{d.description ? ` · ${d.description}` : ''}</div>
                  </div>
                  <div className="btn-row" style={{ alignItems: 'center' }}>
                    <span className="days">{money(d.amount)}</span>
                    {d.url && <a className="chip" href={d.url} target="_blank" rel="noreferrer">PDF</a>}
                    <button className="chip" onClick={() => ignore(d)}>לא אלבום</button>
                  </div>
                </div>
              ))}
              {view.unlinked.length > 30 && <p className="muted">ועוד {view.unlinked.length - 30}…</p>}
            </div>
          </div>
        </>
      )}
    </CrmLayout>
  )
}
