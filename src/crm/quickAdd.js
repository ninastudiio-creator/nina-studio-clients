import { addDays, localDate } from './tasks'

// Turns one free Hebrew sentence into a task.
// "אני צריכה מתישהו היום לענות לימיל של קופי פרינט" → "לענות למייל של קופי פרינט", today, albums.
// Fillers ("אני צריכה", "מתישהו") are dropped, the day/part/deadline/priority are taken out of the name,
// and the task is linked to a project, client or lead it mentions. "קשור ל…" at the end says what it belongs to
// and is not part of the name. Everything guessed is shown as tags that can be changed before saving.

const DAY_WORDS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const DAY_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']

// Hebrew has no \b in JS regex: a "word" is bounded by start/space/punctuation.
const B = `(^|[\\s,.;:!?()"'״])`
const E = `(?=$|[\\s,.;:!?()"'״])`
const W = (body, flags = '') => new RegExp(`${B}(${body})${E}`, flags)
// Hebrew prefix letters stuck to a word: ו, ב, ל, ה, מ, ש, כ (up to two), optionally with a hyphen.
const PRE = '(?:[ולבהמשכ]{1,2}-?)?'
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const TYPE_WORDS = [
  ['marketing', 'שיווק|פוסט|ריל|רילס|קרוסלה|סטורי|תוכן|אינסטגרם|קמפיין|ניוזלטר|מודעה|מודעות'],
  ['learning', 'לימוד|ללמוד|למידה|קורס|הרצאה|מחקר|לחקור'],
  ['money', 'כספים|חשבונית|חשבוניות|קבלה|קבלות|רואה חשבון|רו"ח|רו״ח|מע"מ|מע״מ|הוצאות|לגבות|גבייה|תשלום|תשלומים'],
  ['bizdev', 'פיתוח עסקי|ספק|ספקים|מוצר חדש|הצעת מחיר|שיתוף פעולה|מחירון|נטוורקינג'],
  ['client', 'לקוח|לקוחה|לקוחות|עבודת לקוח'],
]

const ARM_WORDS = [
  ['albums', 'אלבום|אלבומים|אלבומי|טמפלט|טמפלטים|דיפרינט|diprint|קופי\\s?פרינט|copy\\s?print|בית\\s+דפוס|דפוס|הדפסה'],
  ['websites', 'אתר|אתרים|אתרי|דף\\s+נחיתה|עמוד\\s+נחיתה|דומיין|וורדפרס|wordpress|וויקס|wix|מיתוג|לוגו|עיצוב\\s+גרפי'],
  ['studio', 'סטודיו|העסק|כללי'],
]

// Common slips when typing fast.
const TYPOS = [
  ['לימיל', 'למייל'],
  ['למיל', 'למייל'],
  ['הימיל', 'המייל'],
  ['מיל', 'מייל'],
  ['ימייל', 'מייל'],
]

const LEADS = [
  /^(?:(?:אני|אנחנו)\s+)?(?:צריכה|צריך|צריכים|חייבת|חייב|רוצה|אמורה|אמור)\s+(?:ש(?=[^\s]))?/,
  /^(?:לא\s+לשכוח|אל\s+תשכחי|תזכירי\s+לי|להזכיר\s+לי|לזכור|תזכורת|משימה|טודו|todo)\s*[:-]?\s+/i,
  /^(?:אני|גם|עוד|פשוט|ו)\s+/,
]
const FILLER = W('מתישהו|בבקשה|אולי|איכשהו', 'g')

function nextWeekday(from, dow) {
  const d = new Date(`${from}T12:00:00`)
  return addDays(from, (dow - d.getDay() + 7) % 7)
}

const has = (text, words) => new RegExp(`${B}${PRE}(?:${words})${E}`, 'i').test(text)

// The project/client/lead with the longest name mentioned in the text.
function findTarget(text, targets) {
  const lower = ` ${text.toLowerCase()} `
  let best = null
  for (const tg of targets) {
    for (const n of tg.names || []) {
      const name = (n || '').trim().toLowerCase()
      if (name.length < 3) continue
      if (new RegExp(`${B}${PRE}${esc(name)}${E}`, 'i').test(lower) && (!best || name.length > best.len)) {
        best = { tg, len: name.length }
      }
    }
  }
  return best?.tg || null
}

/**
 * targets: [{ label, names: [], arm, fields: { project_id, client_id, order_id, lead_id, stage } }]
 */
export function parseTask(text, targets = []) {
  const t = localDate()
  let rest = ` ${text.trim()} `
  const out = {
    arm: null,
    type: null,
    priority: 'important',
    planned_for: null,
    day_part: null,
    due_date: null,
    target: null,
    notes: '',
  }
  const cut = (re) => {
    const m = rest.match(re)
    if (!m) return null
    rest = rest.replace(m[0], m[1] || ' ')
    return m
  }

  // What it belongs to: "…, קשור לאלבומים" / "(סארו)" at the end.
  let hint = ''
  const rel = rest.match(/[\s,.;:—–-]+(?:וזה|זה)?\s*(?:קשור|קשורה|קשורים|קשורות|שייך|שייכת|שייכים)\s*:?\s*(?:ל|ב|של)?-?\s*([^,.;!?]+?)\s*[.!]?\s*$/)
  if (rel) {
    hint = rel[1].trim()
    rest = `${rest.slice(0, rel.index)} `
  }
  const paren = rest.match(/\(([^)]+)\)\s*$/)
  if (paren) {
    hint = hint || paren[1].trim()
    rest = `${rest.slice(0, paren.index)} `
  }

  // Part of the day
  if (cut(W('בבוקר|הבוקר'))) out.day_part = 'am'
  else if (cut(W('בצהריים|אחה["״]צ|אחרי\\s+הצהריים|אחר\\s+הצהריים|בערב'))) out.day_part = 'pm'

  // Deadline ("עד יום חמישי") and the day to do it
  const dateOf = (d, mo) => {
    const y = new Date().getFullYear()
    let iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (iso < addDays(t, -30)) iso = `${y + 1}${iso.slice(4)}`
    return iso
  }
  const DAYS = [
    ['מחרתיים', () => addDays(t, 2)],
    ['מחר', () => addDays(t, 1)],
    ['היום', () => t],
    ['הערב', () => ((out.day_part = 'pm'), t)],
    [`(?:ב?יום\\s+|ב)(${DAY_WORDS.join('|')})`, (g) => nextWeekday(t, DAY_WORDS.indexOf(g[0]))],
    [`ב?יום\\s+([${DAY_LETTERS.join('')}])['׳]?`, (g) => nextWeekday(t, DAY_LETTERS.indexOf(g[0]))],
    ['(?:ב|ל)?-?(\\d{1,2})[./](\\d{1,2})', (g) => dateOf(Number(g[0]), Number(g[1]))],
    ['(?:ב|ל)?שבוע\\s+הבא', () => addDays(t, 7 - new Date(`${t}T12:00:00`).getDay())],
  ]
  const takeDay = (prefix) => {
    for (const [body, fn] of DAYS) {
      const m = rest.match(new RegExp(`${B}${prefix}(?:${body})${E}`))
      if (m) {
        rest = rest.replace(m[0], m[1] || ' ')
        return fn(m.slice(2).filter((x) => x !== undefined))
      }
    }
    return null
  }
  out.due_date = takeDay('(?:עד|לא\\s+יאוחר\\s+מ)\\s*(?:ל|ה)?-?\\s*')
  out.planned_for = takeDay('')

  // Priority
  if (cut(W('לא\\s+דחוף|יכול\\s+לחכות|לא\\s+בוער'))) out.priority = 'later'
  else if (cut(W('דחוף!?|בדחיפות|asap'))) out.priority = 'urgent'

  // Fillers and slips
  rest = rest.replace(FILLER, '$1')
  for (const [a, b] of TYPOS) rest = rest.replace(W(a, 'g'), `$1${b}`)
  rest = rest.replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 4; i++) {
    const before = rest
    for (const re of LEADS) rest = rest.replace(re, '').trim()
    if (rest === before) break
  }

  // Link and arm
  const target = findTarget(`${rest} ${hint}`, targets)
  out.target = target
  const armIn = (s) => ARM_WORDS.find(([, words]) => has(s, words))?.[0]
  const typeIn = (s) => TYPE_WORDS.find(([, words]) => has(s, words))?.[0]
  out.arm = target?.arm || (hint && armIn(hint)) || armIn(rest) || 'studio'
  out.type = (hint && typeIn(hint)) || typeIn(rest) || (out.arm === 'studio' ? 'bizdev' : 'client')
  // A "קשור ל…" that matched nothing is kept in the notes, so nothing is lost.
  if (hint && !target && !armIn(hint) && !typeIn(hint)) out.notes = `קשור ל: ${hint}`

  out.title = rest.replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '') || text.trim()
  return out
}
