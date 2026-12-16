import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money, shortDate } from './lib'
import { localDate } from './tasks'

// The payment card on a website client file.
// The price is split by payment terms (50/50, 30/70 …) into parts that carry a percent;
// a payment without a percent is an extra (domain, add-on). Changing the price or the terms
// recalculates the parts that are not paid yet. Website prices are usually before VAT.

export const TERMS = [
  { key: 'full', label: 'מלא מראש', parts: [100] },
  { key: '50/50', label: '50/50', parts: [50, 50] },
  { key: '30/70', label: '30/70', parts: [30, 70] },
  { key: '40/30/30', label: '40/30/30', parts: [40, 30, 30] },
]
const PART_NAMES = { 1: ['תשלום מלא'], 2: ['מקדמה', 'יתרה'], 3: ['מקדמה', 'תשלום ביניים', 'יתרה'] }
export const partName = (i, n) => PART_NAMES[n]?.[i] || (i === 0 ? 'מקדמה' : i === n - 1 ? 'יתרה' : `תשלום ${i + 1}`)

// Percents (e.g. [50, 50]) → the terms key they match, or 'custom'.
export function termsKey(percents) {
  const t = TERMS.find((x) => x.parts.length === percents.length && x.parts.every((p, i) => Math.abs(p - percents[i]) < 0.6))
  return t ? t.key : 'custom'
}

const VAT = { excluded: '+ מע״מ', included: 'כולל מע״מ', none: 'בלי מע״מ' }
const NEXT_VAT = { excluded: 'included', included: 'none', none: 'excluded' }
const round = (n) => Math.round(Number(n) || 0)
const pctText = (p) => `${Math.round(Number(p) * 10) / 10}%`

export default function PaymentCard({ project, payments, onChange }) {
  const [price, setPrice] = useState(project.price ?? '')
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  const timer = useRef(null)
  const menuRef = useRef(null)
  const vat = project.price_vat || 'excluded'
  const terms = project.payment_terms
  const custom = terms === 'custom'
  const withVat = (n) => (vat === 'excluded' ? round(Number(n) * 1.18) : round(n))
  const today = localDate()

  // Legacy payments (no terms yet) count as the split.
  const split = payments.filter((p) => p.percent != null || !terms)
  const extras = payments.filter((p) => !(p.percent != null || !terms))
  const total = Number(price || 0) + extras.reduce((s, p) => s + Number(p.amount || 0), 0)
  const paid = payments.filter((p) => p.paid_at).reduce((s, p) => s + Number(p.amount || 0), 0)
  const left = Math.max(0, total - paid)
  const splitSum = split.reduce((s, p) => s + Number(p.amount || 0), 0)

  useEffect(() => setPrice(project.price ?? ''), [project.id, project.price])

  useEffect(() => {
    if (!menu) return
    const close = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenu(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])

  function changePrice(v) {
    setPrice(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const p = v === '' ? null : Number(v)
      await supabase.from('projects').update({ price: p }).eq('id', project.id)
      // Parts not paid yet follow the new price.
      if (p) {
        await Promise.all(
          split
            .filter((x) => !x.paid_at && x.percent != null)
            .map((x) => supabase.from('project_payments').update({ amount: round((p * x.percent) / 100) }).eq('id', x.id))
        )
      }
      onChange()
    }, 700)
  }

  async function applyTerms(key) {
    setMenu(false)
    if (key === 'custom') {
      await supabase.from('projects').update({ payment_terms: 'custom' }).eq('id', project.id)
      return onChange()
    }
    const parts = TERMS.find((t) => t.key === key).parts
    const n = parts.length
    const p = Number(price || 0)
    const jobs = parts.map((pct, i) => {
      const row = split[i]
      const fields = { label: partName(i, n), percent: pct }
      if (row) {
        if (!row.paid_at) fields.amount = round((p * pct) / 100)
        return supabase.from('project_payments').update(fields).eq('id', row.id)
      }
      return supabase
        .from('project_payments')
        .insert({ ...fields, project_id: project.id, amount: round((p * pct) / 100), position: i })
    })
    // Parts beyond the new split: drop them if unpaid, keep paid ones as extras.
    split.slice(n).forEach((row) =>
      jobs.push(
        row.paid_at
          ? supabase.from('project_payments').update({ percent: null }).eq('id', row.id)
          : supabase.from('project_payments').delete().eq('id', row.id)
      )
    )
    jobs.push(supabase.from('projects').update({ payment_terms: key }).eq('id', project.id))
    await Promise.all(jobs)
    onChange()
  }

  async function togglePaid(row) {
    await supabase
      .from('project_payments')
      .update(row.paid_at ? { paid_at: null, morning_doc_id: null } : { paid_at: today })
      .eq('id', row.id)
    onChange()
  }

  async function saveAmount(row, v) {
    const amount = v === '' ? null : Number(v)
    if (amount === Number(row.amount)) return
    const fields = { amount }
    if (row.percent != null && Number(price) > 0 && amount != null) fields.percent = Math.round((amount / Number(price)) * 10000) / 100
    await supabase.from('project_payments').update(fields).eq('id', row.id)
    onChange()
  }

  async function remove(row) {
    await supabase.from('project_payments').delete().eq('id', row.id)
    onChange()
  }

  async function add(label, amount) {
    const isPart = custom
    const p = Number(price || 0)
    await supabase.from('project_payments').insert({
      project_id: project.id,
      label: label || (isPart ? partName(split.length, split.length + 1) : 'תשלום נוסף'),
      amount: amount === '' ? null : Number(amount),
      percent: isPart && p > 0 && amount !== '' ? Math.round((Number(amount) / p) * 10000) / 100 : null,
      position: payments.length,
    })
    setAdding(false)
    onChange()
  }

  const termsLabel = terms ? (custom ? 'חלוקה שלי' : TERMS.find((t) => t.key === terms)?.label) : 'תנאי תשלום'

  return (
    <section className="card pc">
      <div className="pc-head">
        <h3>תשלום</h3>
        {Number(price) > 0 && (
          <div className="pc-terms" ref={menuRef}>
            <button className={`pc-terms-btn ${terms ? '' : 'empty'}`} onClick={() => setMenu((m) => !m)} aria-haspopup="menu">
              {termsLabel} <span aria-hidden>▾</span>
            </button>
            {menu && (
              <div className="pc-menu" role="menu">
                {TERMS.map((t) => (
                  <button key={t.key} role="menuitem" className={t.key === terms ? 'on' : ''} onClick={() => applyTerms(t.key)}>
                    {t.label}
                    {t.parts.length > 1 && <small>{t.parts.map((p, i) => partName(i, t.parts.length)).join(' · ')}</small>}
                  </button>
                ))}
                <button role="menuitem" className={custom ? 'on' : ''} onClick={() => applyTerms('custom')}>
                  חלוקה שלי
                  <small>סכומים שאת קובעת</small>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="pc-price">
        <span className="pc-shekel">₪</span>
        <input
          type="text"
          inputMode="numeric"
          placeholder="מחיר הפרויקט"
          value={price === '' || price == null ? '' : Number(price).toLocaleString('he-IL')}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '')
            changePrice(digits === '' ? '' : String(Number(digits)))
          }}
          aria-label="מחיר הפרויקט"
        />
      </div>
      <div className="pc-vat">
        <button
          title="לחיצה משנה"
          onClick={async () => {
            await supabase.from('projects').update({ price_vat: NEXT_VAT[vat] }).eq('id', project.id)
            onChange()
          }}
        >
          {VAT[vat]}
        </button>
        {vat === 'excluded' && Number(price) > 0 && <span>{money(withVat(price))} כולל</span>}
      </div>

      {payments.length > 0 && (
        <ul className="pc-rows">
          {[...split, ...extras].map((row) => {
            const isPart = split.includes(row)
            return (
              <li key={row.id} className={row.paid_at ? 'paid' : ''}>
                <button
                  className="pc-check"
                  onClick={() => togglePaid(row)}
                  aria-label={row.paid_at ? 'לבטל ששולם' : 'לסמן ששולם'}
                  title={row.paid_at ? 'לבטל ששולם' : 'לסמן ששולם'}
                >
                  {row.paid_at ? '✓' : ''}
                </button>
                <span className="pc-name">
                  {row.label}
                  {isPart && row.percent != null && <small> · {pctText(row.percent)}</small>}
                  {row.paid_at ? (
                    <small className="pc-when">שולם {shortDate(row.paid_at)}</small>
                  ) : row.due_date ? (
                    <small className={`pc-when ${row.due_date < today ? 'late-text' : ''}`}>עד {shortDate(row.due_date)}</small>
                  ) : null}
                </span>
                <span className="pc-amount">
                  {custom && isPart && !row.paid_at ? (
                    <input
                      type="number"
                      defaultValue={row.amount ?? ''}
                      onBlur={(e) => saveAmount(row, e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      aria-label={`סכום ${row.label}`}
                    />
                  ) : (
                    money(row.amount)
                  )}
                  {vat === 'excluded' && row.amount ? <small> ({money(withVat(row.amount))})</small> : null}
                </span>
                {(!isPart || custom) && !row.paid_at ? (
                  <button className="pc-x" onClick={() => remove(row)} aria-label={`למחוק את ${row.label}`}>
                    ✕
                  </button>
                ) : (
                  <span className="pc-x" />
                )}
              </li>
            )
          })}
        </ul>
      )}

      {custom && Number(price) > 0 && Math.abs(splitSum - Number(price)) > 1 && (
        <div className="pc-note">
          {splitSum < Number(price) ? `חסרים ${money(Number(price) - splitSum)} בחלוקה` : `החלוקה גבוהה מהמחיר ב-${money(splitSum - Number(price))}`}
        </div>
      )}

      {adding ? (
        <AddRow custom={custom} onAdd={add} onCancel={() => setAdding(false)} />
      ) : (
        <div className="pc-foot">
          {payments.length > 0 && total > 0 ? (
            <span>
              {left > 0 ? (
                <>
                  נשאר {money(left)}
                  {vat === 'excluded' && <small> ({money(withVat(left))})</small>}
                </>
              ) : (
                '✓ הכול שולם'
              )}
            </span>
          ) : (
            <span />
          )}
          <button className="pc-add" onClick={() => setAdding(true)}>
            + {custom ? 'חלק לחלוקה' : 'תשלום נוסף'}
          </button>
        </div>
      )}
    </section>
  )
}

function AddRow({ custom, onAdd, onCancel }) {
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  return (
    <form
      className="pc-addrow"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd(label.trim(), amount)
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <input autoFocus placeholder={custom ? 'שם (למשל: תשלום ביניים)' : 'על מה (למשל: דומיין)'} value={label} onChange={(e) => setLabel(e.target.value)} aria-label="שם התשלום" />
      <input type="number" placeholder="₪" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="סכום" />
      <button className="btn btn-primary btn-sm" disabled={!label.trim() && amount === ''}>
        הוספה
      </button>
      <button type="button" className="pc-x" onClick={onCancel} aria-label="ביטול">
        ✕
      </button>
    </form>
  )
}
