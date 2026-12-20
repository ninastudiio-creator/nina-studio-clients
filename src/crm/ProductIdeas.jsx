import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import CrmLayout from './CrmLayout'

// Product development for the albums arm: a small board from idea to live.
// Drag a card between columns, or open it to write the next step, notes and a checklist.

const STAGES = [
  ['idea', 'רעיון'],
  ['research', 'בבדיקה'],
  ['building', 'בפיתוח'],
  ['live', 'באוויר'],
]
const PARKED = ['parked', 'בצד']

export default function ProductIdeas() {
  const [ideas, setIdeas] = useState(null)
  const [open, setOpen] = useState(null)
  const [dragging, setDragging] = useState(null)
  const [over, setOver] = useState(null)
  const [newName, setNewName] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.from('product_ideas').select('*').order('position').order('created_at')
    setIdeas(data || [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function save(id, fields) {
    setIdeas((list) => list.map((x) => (x.id === id ? { ...x, ...fields } : x)))
    await supabase.from('product_ideas').update(fields).eq('id', id)
  }

  async function add(e) {
    e.preventDefault()
    if (!newName.trim()) return
    await supabase.from('product_ideas').insert({ name: newName.trim(), stage: 'idea', position: ideas.length })
    setNewName('')
    load()
  }

  async function remove(id) {
    await supabase.from('product_ideas').delete().eq('id', id)
    setOpen(null)
    load()
  }

  const parked = (ideas || []).filter((x) => x.stage === 'parked')
  const current = open && ideas?.find((x) => x.id === open)

  return (
    <CrmLayout>
      <h1>פיתוח מוצרים</h1>
      {!ideas ? (
        <p>טוען...</p>
      ) : (
        <>
          <div className="pi-board">
            {STAGES.map(([key, label]) => {
              const items = ideas.filter((x) => x.stage === key)
              return (
                <section
                  key={key}
                  className={`pi-col ${over === key ? 'over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setOver(key)
                  }}
                  onDragLeave={() => setOver((o) => (o === key ? null : o))}
                  onDrop={(e) => {
                    e.preventDefault()
                    setOver(null)
                    if (dragging) save(dragging, { stage: key })
                    setDragging(null)
                  }}
                >
                  <h3>
                    {label} <span className="muted">{items.length || ''}</span>
                  </h3>
                  {items.map((x) => (
                    <IdeaCard key={x.id} x={x} onOpen={() => setOpen(x.id)} onDrag={setDragging} />
                  ))}
                  {key === 'idea' && (
                    <form onSubmit={add} className="pi-add">
                      <input type="text" placeholder="+ רעיון חדש" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="רעיון חדש" />
                    </form>
                  )}
                </section>
              )
            })}
          </div>
          {parked.length > 0 && (
            <div className="pi-parked">
              <span className="muted">{PARKED[1]}:</span>
              {parked.map((x) => (
                <button key={x.id} className="chip" onClick={() => setOpen(x.id)}>
                  {x.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {current && <IdeaModal x={current} onSave={(f) => save(current.id, f)} onDelete={() => remove(current.id)} onClose={() => setOpen(null)} />}
    </CrmLayout>
  )
}

function IdeaCard({ x, onOpen, onDrag }) {
  const list = x.checklist || []
  const done = list.filter((c) => c.done).length
  return (
    <button className="pi-card" draggable onDragStart={() => onDrag(x.id)} onDragEnd={() => onDrag(null)} onClick={onOpen}>
      <b>{x.name}</b>
      {x.next_step && <span className="pi-next">← {x.next_step}</span>}
      {list.length > 0 && (
        <span className="pi-progress">
          <i style={{ width: `${(done / list.length) * 100}%` }} />
        </span>
      )}
    </button>
  )
}

function IdeaModal({ x, onSave, onDelete, onClose }) {
  const [name, setName] = useState(x.name)
  const [next, setNext] = useState(x.next_step)
  const [notes, setNotes] = useState(x.notes)
  const [item, setItem] = useState('')
  const list = x.checklist || []

  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  const setList = (l) => onSave({ checklist: l })

  return createPortal(
    <div className="tm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pi-modal" role="dialog" aria-label={x.name}>
        <div className="pi-modal-head">
          <input className="pi-title" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== x.name && onSave({ name: name.trim() })} aria-label="שם" />
          <button className="pc-x" style={{ opacity: 0.7 }} onClick={onClose} aria-label="סגירה">✕</button>
        </div>

        <div className="pi-stages">
          {[...STAGES, PARKED].map(([k, l]) => (
            <button key={k} className={`chip ${x.stage === k ? 'on' : ''}`} onClick={() => onSave({ stage: k })}>
              {l}
            </button>
          ))}
        </div>

        <label className="pi-label">הצעד הבא</label>
        <input type="text" className="pi-input" placeholder="מה הדבר הבא שצריך לקרות?" value={next} onChange={(e) => setNext(e.target.value)} onBlur={() => next !== x.next_step && onSave({ next_step: next.trim() })} />

        <label className="pi-label">רעיונות והערות</label>
        <textarea className="pi-input" rows={5} placeholder="למי זה מתאים, מחיר, ספקים, השראה…" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== x.notes && onSave({ notes })} />

        <label className="pi-label">מה צריך לעשות</label>
        <ul className="pi-check">
          {list.map((c, i) => (
            <li key={i} className={c.done ? 'done' : ''}>
              <input type="checkbox" checked={!!c.done} onChange={() => setList(list.map((y, j) => (j === i ? { ...y, done: !y.done } : y)))} aria-label={c.text} />
              <span>{c.text}</span>
              <button className="pc-x" onClick={() => setList(list.filter((_, j) => j !== i))} aria-label="הסרה">✕</button>
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!item.trim()) return
            setList([...list, { text: item.trim(), done: false }])
            setItem('')
          }}
        >
          <input type="text" className="pi-input" placeholder="+ משימה" value={item} onChange={(e) => setItem(e.target.value)} />
        </form>

        <div className="pi-foot">
          <button
            className="pc-add"
            onClick={() => {
              if (confirm(`למחוק את "${x.name}"?`)) onDelete()
            }}
          >
            מחיקה
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
