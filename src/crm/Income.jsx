import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'
import { PRODUCTS, money, dateText } from './lib'
import { ARMS } from './tasks'

// Income as Morning counts it (synced hourly by the WhatsApp agent):
// tax invoices 305 + tax invoice/receipts 320, minus 330 credit notes.
// 400 receipts only record payment of a 305 (or cancel a 320), and 300 is a proforma, so both are left out.
const PAID = [305, 320]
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
          <Swatch color={THIS} /> {year}: {money(months[hover].now)} ({months[hover].n} חשבוניות)<br />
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
  const { albums, websites } = view.split
  if (view.arm === 'all' && albums + websites > 0) {
    out.push(`השנה ${Math.round((websites / (albums + websites)) * 100)}% מההכנסות הגיעו מאתרים ו-${Math.round((albums / (albums + websites)) * 100)}% מאלבומים.`)
  }
  return out
}

export default function Income() {
  const [docs, setDocs] = useState(null)
  const [noReceipt, setNoReceipt] = useState([])
  const [year, setYear] = useState(new Date().getFullYear())
  const [showTable, setShowTable] = useState(false)
  const [error, setError] = useState('')
  const [arm, setArm] = useState('all')
  const [expected, setExpected] = useState(null)

  const load = () => {
    supabase
      .from('morning_documents')
      .select('id, number, type, document_date, amount, client_name, description, url, order_id, match_method, arm, project_id, orders(id, product, profit, price, client_id)')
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

  // Money still expected from website projects: open payments, or the price of active projects with no payments set.
  useEffect(() => {
    supabase
      .from('projects')
      .select('id, price, status, project_payments(amount, paid_at)')
      .eq('arm', 'websites')
      .eq('status', 'active')
      .then(({ data }) => {
        let sum = 0
        for (const p of data || []) {
          const pays = p.project_payments || []
          sum += pays.length ? pays.filter((x) => !x.paid_at).reduce((s, x) => s + Number(x.amount || 0), 0) : Number(p.price || 0)
        }
        setExpected(sum)
      })
  }, [])

  const allIncome = useMemo(() => (docs || []).filter(isIncome), [docs])
  const income = useMemo(() => (arm === 'all' ? allIncome : allIncome.filter((d) => d.arm === arm)), [allIncome, arm])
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
    const allInYear = allIncome.filter((d) => d.document_date.startsWith(String(year)))
    const albums = total(allInYear.filter((d) => d.arm === 'albums'))
    const websites = total(allInYear.filter((d) => d.arm === 'websites'))
    const none = total(allInYear.filter((d) => !d.arm))

    // Receipts with no arm yet, and album receipts not linked to an order.
    const noArm = docs.filter((d) => !d.arm && d.type !== CREDIT && d.document_date >= `${year - 1}-01-01`)
    const unlinked = docs.filter(
      (d) => d.arm === 'albums' && !d.order_id && d.type !== CREDIT && d.match_method !== 'ignored' && d.document_date >= `${year - 1}-01-01`
    )
    // Website income by client.
    const byClient = {}
    for (const d of inYear.filter((x) => x.arm === 'websites')) {
      const k = d.client_name || 'ללא שם'
      byClient[k] = (byClient[k] || 0) + signed(d)
    }
    const webClients = Object.entries(byClient).sort((a, b) => b[1] - a[1])

    const v = {
      months, thisMonth, lastYearMonthSoFar, ytd, ytdLast, ytdDelta: pct(ytd, ytdLast),
      count: receipts.length, avg: receipts.length ? total(receipts) / receipts.length : 0,
      products, split: { albums, websites, none }, unlinked, noArm, webClients, cutoff, isCurrent, arm,
    }
    v.tips = insights(income, year, v)
    return v
  }, [docs, income, allIncome, year, arm])

  const setDocArm = async (doc, value) => {
    const { error } = await supabase.from('morning_documents').update({ arm: value, arm_manual: true }).eq('id', doc.id)
    if (error) return setError(error.message)
    setDocs((list) => list.map((d) => (d.id === doc.id ? { ...d, arm: value } : d)))
  }

  return (
    <CrmLayout>
      <h1>הכנסות</h1>
      <p className="sub">כל העסק: ההכנסות כמו שמורנינג סופר אותן (חשבוניות מס וחשבוניות מס/קבלה, כולל מע"מ, פחות זיכויים). מתעדכן כל שעה.</p>
      {error && <p style={{ color: 'var(--color-danger)' }}>{error}</p>}

      <div className="toolbar">
        {[['all', 'כל העסק'], ['albums', 'אלבומים'], ['websites', 'אתרים']].map(([k, label]) => (
          <button
            key={k}
            className={`chip arm-chip ${arm === k ? 'on' : ''}`}
            style={arm === k && ARMS[k] ? { background: ARMS[k].color, borderColor: ARMS[k].color, color: '#fff' } : undefined}
            onClick={() => setArm(k)}
          >
            {label}
          </button>
        ))}
        <span className="toolbar-sep" />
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
            <div className="kpi"><b>{view.count}</b><span>חשבוניות · ממוצע {money(view.avg)}</span></div>
            {arm !== 'albums' && expected !== null && (
              <div className="kpi"><b>{money(expected)}</b><span>צפוי להיכנס מפרויקטי אתרים פתוחים</span></div>
            )}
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
                <thead><tr><th>חודש</th><th>{year}</th><th>חשבוניות</th><th>{year - 1}</th><th>שינוי</th></tr></thead>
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
              {arm === 'all' && (
                <>
                  <h3>מאיפה הכסף · {year}</h3>
                  {(() => {
                    const { albums, websites, none } = view.split
                    const all = albums + websites + none || 1
                    return (
                      <>
                        <div className="balance-bar" style={{ height: 12 }}>
                          <span style={{ width: `${(albums / all) * 100}%`, background: ARMS.albums.color }} />
                          <span style={{ width: `${(websites / all) * 100}%`, background: ARMS.websites.color }} />
                          <span style={{ width: `${(Math.max(0, none) / all) * 100}%`, background: '#c9c2b3' }} />
                        </div>
                        <table style={{ marginTop: 8 }}>
                          <tbody>
                            <tr><td><Swatch color={ARMS.albums.color} />אלבומים</td><td>{money(albums)}</td><td className="muted">{Math.round((albums / all) * 100)}%</td></tr>
                            <tr><td><Swatch color={ARMS.websites.color} />אתרים ועיצוב</td><td>{money(websites)}</td><td className="muted">{Math.round((websites / all) * 100)}%</td></tr>
                            {none !== 0 && <tr><td><Swatch color="#c9c2b3" />בלי תחום</td><td>{money(none)}</td><td className="muted">{Math.round((none / all) * 100)}%</td></tr>}
                          </tbody>
                        </table>
                      </>
                    )
                  })()}
                </>
              )}
              {arm !== 'websites' && (
                <>
                  <h3 style={{ marginTop: arm === 'all' ? 20 : 0 }}>אלבומים לפי מוצר</h3>
                  <table>
                    <thead><tr><th>מוצר</th><th>הזמנות</th><th>נכנס</th><th>רווח נטו</th></tr></thead>
                    <tbody>
                      {view.products.map((p) => (
                        <tr key={p.key}>
                          <td>
                            {PRODUCTS[p.key]}
                            <div style={{ height: 6, borderRadius: 3, background: ARMS.albums.color, width: `${(p.income / (view.products[0]?.income || 1)) * 100}%`, marginTop: 4 }} />
                          </td>
                          <td>{p.orders}</td>
                          <td>{money(p.income)}</td>
                          <td>{money(p.profit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="muted" style={{ margin: '8px 0 0' }}>רווח נטו = מה שנשאר אחרי מע"מ, הדפסה ומשלוח (מתוך ההזמנות ב-CRM).</p>
                </>
              )}
              {arm !== 'albums' && (
                <>
                  <h3 style={{ marginTop: arm === 'all' ? 20 : 0 }}>אתרים ועיצוב לפי לקוח · {year}</h3>
                  {view.webClients.length === 0 && <p className="muted">עוד אין קבלות של אתרים השנה.</p>}
                  <table>
                    <tbody>
                      {view.webClients.map(([name, sum]) => (
                        <tr key={name}>
                          <td>
                            {name}
                            <div style={{ height: 6, borderRadius: 3, background: ARMS.websites.color, width: `${(sum / (view.webClients[0]?.[1] || 1)) * 100}%`, marginTop: 4 }} />
                          </td>
                          <td>{money(sum)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>

            <div className="card accent-alert">
              {view.noArm.length > 0 && (
                <>
                  <h3>קבלות בלי תחום ({view.noArm.length})</h3>
                  <p className="muted" style={{ marginTop: 0 }}>המערכת לא הצליחה לזהות לבד. לחיצה אחת משייכת.</p>
                  {view.noArm.map((d) => (
                    <div key={d.id} className="list-row">
                      <div>
                        <div className="name">{d.client_name || 'ללא שם'}</div>
                        <div className="muted">{dateText(d.document_date)} · {money(d.amount)}{d.description ? ` · ${d.description}` : ''}</div>
                      </div>
                      <div className="btn-row" style={{ alignItems: 'center' }}>
                        <button className="chip" onClick={() => setDocArm(d, 'albums')}>אלבומים</button>
                        <button className="chip" onClick={() => setDocArm(d, 'websites')}>אתרים</button>
                      </div>
                    </div>
                  ))}
                </>
              )}

              {arm !== 'websites' && (
                <>
                  <h3 style={{ marginTop: view.noArm.length ? 20 : 0 }}>🧾 אלבומים: שולם ואין קבלה ({noReceipt.length})</h3>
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

                  <h3 style={{ marginTop: 20 }}>קבלות אלבומים שלא שויכו להזמנה ({view.unlinked.length})</h3>
                  <p className="muted" style={{ marginTop: 0 }}>מ-{year - 1} והלאה. אם זו בעצם קבלה של אתר, לחיצה מעבירה אותה.</p>
                  {view.unlinked.slice(0, 30).map((d) => (
                    <div key={d.id} className="list-row">
                      <div>
                        <div className="name">{d.client_name || 'ללא שם'}</div>
                        <div className="muted">{dateText(d.document_date)} · {TYPE_HE[d.type] || 'מסמך'} {d.number}{d.description ? ` · ${d.description}` : ''}</div>
                      </div>
                      <div className="btn-row" style={{ alignItems: 'center' }}>
                        <span className="days">{money(d.amount)}</span>
                        {d.url && <a className="chip" href={d.url} target="_blank" rel="noreferrer">PDF</a>}
                        <button className="chip" onClick={() => setDocArm(d, 'websites')}>זה אתר</button>
                      </div>
                    </div>
                  ))}
                  {view.unlinked.length > 30 && <p className="muted">ועוד {view.unlinked.length - 30}…</p>}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </CrmLayout>
  )
}
