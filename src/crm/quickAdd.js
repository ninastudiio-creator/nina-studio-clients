import { addDays, localDate } from './tasks'

// Turns one Hebrew sentence into a task: arm, type, day, priority and project.
// Everything it guesses is shown as tags that can be changed with a tap.

const DAY_WORDS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const DAY_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']

// Hebrew has no \b in JS regex: a "word" is bounded by start/space/punctuation.
const W = (body) => new RegExp(`(^|[\\s,.;:!?])(${body})(?=$|[\\s,.;:!?])`)

const TYPE_WORDS = [
  ['marketing', 'שיווק|פוסט|ריל|רילס|קרוסלה|סטורי|תוכן|אינסטגרם|קמפיין|ניוזלטר|מודעה'],
  ['learning', 'לימוד|ללמוד|קורס|הרצאה|מחקר|לחקור'],
  ['money', 'כספים|חשבונית|חשבוניות|קבלה|קבלות|רואה חשבון|רו"ח|רו״ח|מע"מ|מע״מ|הוצאות|לגבות|גבייה'],
  ['bizdev', 'פיתוח עסקי|ספק|ספקים|בית דפוס|מוצר חדש|הצעת מחיר|שיתוף פעולה|מחירון|נטוורקינג'],
]

function nextWeekday(from, dow) {
  const d = new Date(`${from}T12:00:00`)
  const diff = (dow - d.getDay() + 7) % 7
  return addDays(from, diff)
}

export function parseTask(text, projects = []) {
  const t = localDate()
  let rest = ` ${text.trim()} `
  const out = { arm: null, type: null, priority: 'important', planned_for: null, project: null }
  const cut = (re) => {
    const m = rest.match(re)
    if (!m) return null
    rest = rest.replace(m[0], m[1] || ' ')
    return m
  }

  // Day
  if (cut(W('מחרתיים'))) out.planned_for = addDays(t, 2)
  else if (cut(W('מחר'))) out.planned_for = addDays(t, 1)
  else if (cut(W('היום'))) out.planned_for = t
  else {
    let m = cut(W(`(?:ב?יום\\s+)(${DAY_WORDS.join('|')})|ב(${DAY_WORDS.join('|')})`))
    if (m) {
      const word = m[3] || m[4]
      out.planned_for = nextWeekday(t, DAY_WORDS.indexOf(word))
    } else if ((m = cut(W(`ב?יום\\s+([${DAY_LETTERS.join('')}])['׳]?`)))) {
      out.planned_for = nextWeekday(t, DAY_LETTERS.indexOf(m[3]))
    } else if ((m = cut(W('ב?(\\d{1,2})[./](\\d{1,2})')))) {
      const [d, mo] = [Number(m[3]), Number(m[4])]
      let y = new Date().getFullYear()
      let iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      if (iso < addDays(t, -30)) iso = `${y + 1}${iso.slice(4)}`
      out.planned_for = iso
    }
  }

  // Priority
  if (cut(W('לא דחוף|יכול לחכות|מתישהו'))) out.priority = 'later'
  else if (cut(W('דחוף|דחוף!'))) out.priority = 'urgent'

  // Project: by project or client name (longest match wins)
  const lower = rest.toLowerCase()
  const hits = projects
    .flatMap((p) => [p.name, p.clients?.name].filter(Boolean).map((n) => ({ p, n: n.toLowerCase() })))
    .filter(({ n }) => n.length > 1 && lower.includes(n))
    .sort((a, b) => b.n.length - a.n.length)
  if (hits[0]) out.project = hits[0].p

  // Arm
  if (out.project) out.arm = out.project.arm || 'websites'
  else if (W('[ובלהמש]{0,2}(?:אלבום|אלבומים|אלבומי)').test(rest)) out.arm = 'albums'
  else if (W('[ובלהמש]{0,2}(?:אתר|אתרים|אתרי)').test(rest)) out.arm = 'websites'
  else out.arm = 'studio'

  // Type
  for (const [type, words] of TYPE_WORDS) {
    if (W(words).test(rest)) {
      out.type = type
      break
    }
  }
  if (!out.type) out.type = out.arm === 'studio' ? 'bizdev' : 'client'

  out.title = rest.replace(/\s+/g, ' ').trim()
  return out
}
