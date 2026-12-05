// Bringing a caseload in from a spreadsheet: which column fills which field,
// what each cell becomes, what is wrong with a row, and which rows are already
// in the firm. Everything here is plain code on text the counselor chose: no
// network, no model, nothing stored. The screen is screens/counselor/ImportStudents.tsx.

import { parseDelimited, type Delimiter } from './csv'
import type { Channel, Language, Parent, Student } from '../types'

export const MAX_ROWS = 500
export const MAX_BYTES = 2 * 1024 * 1024

// ── Fields ──────────────────────────────────────────────────────────────────

export type StudentField = 'firstName' | 'lastName' | 'fullName' | 'localName' | 'gradYear' | 'school' | 'city' | 'email' | 'phone' | 'language' | 'gpa' | 'gpaWeighted' | 'sat' | 'act' | 'majors' | 'notes'
export type ParentField = 'name' | 'relationship' | 'email' | 'phone' | 'language' | 'wechatId' | 'lineId'
export type ParentSlot = 1 | 2
export type ParentKey = `p${ParentSlot}.${ParentField}`
/** What a column of the sheet can fill. `fullName` is one "Name" column, split into first and last. */
export type FieldKey = StudentField | ParentKey
/** What a row of the review table holds: the same, with the name already split. */
export type ReviewKey = Exclude<FieldKey, 'fullName'>

const STUDENT_LABELS: Record<StudentField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  fullName: 'Full name, split into first and last',
  localName: 'Name in Chinese',
  gradYear: 'Graduation year or grade',
  school: 'School',
  city: 'City',
  email: 'Email',
  phone: 'Phone',
  language: 'Language',
  gpa: 'GPA',
  gpaWeighted: 'Weighted GPA',
  sat: 'SAT',
  act: 'ACT',
  majors: 'Intended majors',
  notes: 'Counselor notes',
}
const PARENT_LABELS: Record<ParentField, string> = { name: 'name', relationship: 'relationship', email: 'email', phone: 'phone', language: 'language', wechatId: 'WeChat ID', lineId: 'LINE ID' }
const PARENT_FIELDS = Object.keys(PARENT_LABELS) as ParentField[]
const SLOTS: ParentSlot[] = [1, 2]

export const STUDENT_FIELDS = Object.keys(STUDENT_LABELS) as StudentField[]
export const PARENT_KEYS: ParentKey[] = SLOTS.flatMap((slot) => PARENT_FIELDS.map((field) => `p${slot}.${field}` as ParentKey))
export const FIELD_KEYS: FieldKey[] = [...STUDENT_FIELDS, ...PARENT_KEYS]
export const REVIEW_KEYS = FIELD_KEYS.filter((key): key is ReviewKey => key !== 'fullName')
export const REQUIRED: ReviewKey[] = ['firstName', 'lastName', 'gradYear']

const isParentKey = (key: string): key is ParentKey => /^p[12]\./.test(key)
export const slotOf = (key: ParentKey) => Number(key[1]) as ParentSlot
export const parentFieldOf = (key: ParentKey) => key.slice(3) as ParentField

/** The field's name in a menu: "First name", "Parent 1: email". */
export function fieldLabel(key: FieldKey): string {
  return isParentKey(key) ? `Parent ${slotOf(key)}: ${PARENT_LABELS[parentFieldOf(key)]}` : STUDENT_LABELS[key]
}

/** The field's name over a column of the review table: "Graduation year", "Parent 1 email". */
export function columnLabel(key: ReviewKey): string {
  if (isParentKey(key)) return `Parent ${slotOf(key)} ${PARENT_LABELS[parentFieldOf(key)]}`
  return key === 'gradYear' ? 'Graduation year' : STUDENT_LABELS[key]
}

// ── Reading the sheet ───────────────────────────────────────────────────────

export interface Sheet {
  headers: string[]
  rows: string[][]
}

/** The sheet as headers and rows, or the sentence that says why it cannot be used. */
export function readSheet(text: string, delimiter?: Delimiter): { sheet: Sheet } | { error: string } {
  const table = parseDelimited(text, delimiter)
  if (table.length === 0) return { error: 'There is nothing in that sheet.' }
  if (table.length === 1) return { error: 'That sheet has one row. The first row is read as the column names, so it needs at least one student under it.' }
  const [first, ...rows] = table
  if (rows.length > MAX_ROWS) return { error: `That sheet has ${rows.length} students. An import takes ${MAX_ROWS} at most: split it into two sheets.` }
  const width = Math.max(...table.map((row) => row.length))
  const headers = Array.from({ length: width }, (_, i) => first[i] || `Column ${i + 1}`)
  return { sheet: { headers, rows: rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? '')) } }
}

// ── Matching headers to fields ──────────────────────────────────────────────
// By the header's words alone. Case, spacing and punctuation are ignored. A
// header that matches nothing is left as "Do not import": a blank beats a guess.

/** "Mother's E-mail" and "mothersEmail" both become "mothers e mail". */
export function plainHeader(header: string): string {
  return header
    .normalize('NFKC')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/(\p{L})(\d)/gu, '$1 $2')
    .replace(/(\d)(\p{L})/gu, '$1 $2')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const STUDENT_NAMES: Record<StudentField, string[]> = {
  firstName: ['first', 'first name', 'firstname', 'given name', 'given', 'fname', 'forename', 'preferred first name', 'legal first name'],
  lastName: ['last', 'last name', 'lastname', 'surname', 'family name', 'lname', 'legal last name'],
  fullName: ['name', 'full name', 'fullname', 'student', 'student name', 'students name', 'student full name'],
  localName: ['chinese name', 'name in chinese', 'name chinese', 'local name', '中文名', '中文姓名', '中文名字'],
  gradYear: ['class of', 'class year', 'grad year', 'grad yr', 'graduation year', 'graduation', 'year of graduation', 'hs grad year', 'hs graduation year', 'high school graduation year', 'graduating class', 'graduating year', 'yog', 'grade', 'grade level', 'current grade'],
  school: ['hs', 'high school', 'school', 'school name', 'high school name', 'current school'],
  city: ['city', 'town', 'home city'],
  email: ['email', 'e mail', 'email address', 'e mail address'],
  phone: ['phone', 'phone number', 'cell', 'cell phone', 'cell number', 'mobile', 'mobile phone', 'mobile number', 'telephone'],
  language: ['language', 'student language', 'message language'],
  gpa: ['gpa', 'unweighted gpa', 'uw gpa', 'gpa unweighted', 'gpa uw', 'cumulative gpa'],
  gpaWeighted: ['weighted gpa', 'w gpa', 'wgpa', 'gpa weighted', 'gpa w'],
  sat: ['sat', 'sat score', 'sat total', 'sat composite', 'best sat', 'sat superscore'],
  act: ['act', 'act score', 'act composite', 'best act'],
  majors: ['major', 'majors', 'intended major', 'intended majors', 'intended major s', 'prospective major', 'prospective majors', 'major interest', 'major interests', 'area of interest'],
  notes: ['notes', 'note', 'counselor notes', 'counselor note', 'comments', 'comment'],
}
const STUDENT_BY_NAME = new Map<string, StudentField>(STUDENT_FIELDS.flatMap((field) => STUDENT_NAMES[field].map((name) => [name, field] as const)))

const PARENT_NAMES: Record<ParentField, string[]> = {
  name: ['', 'name', 'full name', 'names'],
  relationship: ['relationship', 'relation'],
  email: ['email', 'e mail', 'email address', 'e mail address'],
  phone: ['phone', 'phone number', 'cell', 'cell phone', 'cell number', 'mobile', 'mobile phone', 'mobile number', 'telephone'],
  language: ['language', 'lang', 'preferred language'],
  wechatId: ['wechat', 'wechat id', 'we chat', 'we chat id', 'weixin', '微信'],
  lineId: ['line', 'line id'],
}
const PARENT_BY_NAME = new Map<string, ParentField>(PARENT_FIELDS.flatMap((field) => PARENT_NAMES[field].map((name) => [name, field] as const)))

/** Who a header is about, from its first words. "Mom" and an unnumbered "Parent" are the first parent; "Dad" is the second. */
const PARENT_WORDS: { words: string; slot: ParentSlot; relationship?: Parent['relationship'] }[] = [
  { words: 'parent guardian 1', slot: 1 },
  { words: 'parent guardian 2', slot: 2 },
  { words: 'parent guardian', slot: 1 },
  { words: 'parent 1', slot: 1 },
  { words: 'parent one', slot: 1 },
  { words: 'parent 2', slot: 2 },
  { words: 'parent two', slot: 2 },
  { words: 'guardian 1', slot: 1 },
  { words: 'guardian 2', slot: 2 },
  { words: 'p 1', slot: 1 },
  { words: 'p 2', slot: 2 },
  { words: 'primary parent', slot: 1 },
  { words: 'second parent', slot: 2 },
  { words: 'secondary parent', slot: 2 },
  { words: 'mothers', slot: 1, relationship: 'Mother' },
  { words: 'mother', slot: 1, relationship: 'Mother' },
  { words: 'moms', slot: 1, relationship: 'Mother' },
  { words: 'mom', slot: 1, relationship: 'Mother' },
  { words: 'fathers', slot: 2, relationship: 'Father' },
  { words: 'father', slot: 2, relationship: 'Father' },
  { words: 'dads', slot: 2, relationship: 'Father' },
  { words: 'dad', slot: 2, relationship: 'Father' },
  { words: 'parents', slot: 1 },
  { words: 'parent', slot: 1 },
  { words: 'guardians', slot: 1 },
  { words: 'guardian', slot: 1 },
]

export interface HeaderMatch {
  field: FieldKey
  /** "Mom email" says the first parent is the mother. */
  relationship?: Parent['relationship']
}

/** The field one header names, or undefined: "Do not import". */
export function matchHeader(header: string): HeaderMatch | undefined {
  const plain = plainHeader(header)
  if (!plain) return undefined
  const student = STUDENT_BY_NAME.get(plain) ?? (plain.startsWith('student ') || plain.startsWith('students ') ? STUDENT_BY_NAME.get(plain.replace(/^students? /, '')) : undefined)
  if (student) return { field: student }
  // "Parent email 2" reads as "Parent 2 email".
  const moved = plain.replace(/^(parent|guardian|parent guardian) (.+) ([12])$/, '$1 $3 $2')
  for (const who of PARENT_WORDS) {
    if (moved !== who.words && !moved.startsWith(`${who.words} `)) continue
    const field = PARENT_BY_NAME.get(moved.slice(who.words.length).trim())
    return field ? { field: `p${who.slot}.${field}`, relationship: who.relationship } : undefined
  }
  return undefined
}

export interface Matching {
  /** For each column of the sheet, the field it fills, or '' for "Do not import". */
  columns: (FieldKey | '')[]
  /** What the headers said about each parent ("Mom", "Dad"), for a sheet with no relationship column. */
  relationships: Partial<Record<ParentSlot, Parent['relationship']>>
}

/** Every column's first guess. A field is filled by one column: the first that names it. A "Name" column is split only when there is no first or last name column. */
export function matchHeaders(headers: readonly string[]): Matching {
  const matches = headers.map(matchHeader)
  const hasParts = matches.some((m) => m?.field === 'firstName' || m?.field === 'lastName')
  const taken = new Set<FieldKey>()
  const relationships: Matching['relationships'] = {}
  const columns = matches.map((match) => {
    if (!match || taken.has(match.field) || (match.field === 'fullName' && hasParts)) return ''
    taken.add(match.field)
    if (isParentKey(match.field) && match.relationship) relationships[slotOf(match.field)] ??= match.relationship
    return match.field
  })
  return { columns, relationships }
}

/** The required fields no column fills yet, in words, for the sentence beside Continue. */
export function missingRequired(columns: readonly (FieldKey | '')[]): string[] {
  const has = (field: FieldKey) => columns.includes(field)
  const missing: string[] = []
  if (!has('fullName')) {
    if (!has('firstName')) missing.push('first name')
    if (!has('lastName')) missing.push('last name')
  }
  if (!has('gradYear')) missing.push('graduation year or grade')
  return missing
}

// ── What a cell becomes ─────────────────────────────────────────────────────

/** "Zhang, Kevin" is last then first. Otherwise the last word is the last name. */
export function splitName(value: string): { firstName: string; lastName: string } {
  const text = value.replace(/\s+/g, ' ').trim()
  const comma = text.indexOf(',')
  if (comma >= 0) return { firstName: text.slice(comma + 1).trim(), lastName: text.slice(0, comma).trim() }
  const words = text.split(' ')
  if (words.length < 2) return { firstName: text, lastName: '' }
  return { firstName: words.slice(0, -1).join(' '), lastName: words[words.length - 1] }
}

/** The year the current seniors graduate. The school year turns over in August, as everywhere else in the app. */
export const seniorYear = (today: Date) => (today.getMonth() >= 7 ? today.getFullYear() + 1 : today.getFullYear())

const GRADE_NAMES: Record<string, number> = { freshman: 9, frosh: 9, sophomore: 10, junior: 11, senior: 12 }

/**
 * A graduation year from what the cell says: a year ("2028", "Class of 2028",
 * "'28"), or a grade ("11", "11th grade", "Junior", "Rising senior") turned
 * into a year from today's date. `fromGrade` is true when it was a grade, so
 * the screen can say so.
 */
export function gradYearFrom(value: string, today: Date): { year?: number; fromGrade?: boolean } {
  const text = value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!text) return {}
  const year = /^(?:class of |co )?(\d{4})$/.exec(text)
  if (year) return { year: Number(year[1]) }
  const short = /^(?:class of |co )?['’](\d{2})$/.exec(text) ?? /^(?:class of |co )(\d{2})$/.exec(text)
  if (short) return { year: 2000 + Number(short[1]) }
  const rising = text.startsWith('rising ')
  const rest = rising ? text.slice(7) : text
  const number = /^(?:grade )?(\d{1,2})(?:st|nd|rd|th)?(?: grade| grader)?$/.exec(rest)
  const grade = number ? Number(number[1]) : GRADE_NAMES[rest]
  if (!grade || grade < 1 || grade > 12) return {}
  // Before August a "rising senior" is still in the class below.
  return { year: seniorYear(today) + (12 - grade) + (rising && today.getMonth() < 7 ? 1 : 0), fromGrade: true }
}

export const LANGUAGE_LABEL: Record<Language, string> = { en: 'English', 'zh-Hans': 'Chinese (Simplified)', 'zh-Hant': 'Chinese (Traditional)' }

/** The language a cell names, undefined when it names one Platinum does not write in. A blank is English. */
export function languageFrom(value: string): Language | undefined {
  const text = value.normalize('NFKC').replace(/[\s_()-]+/g, ' ').trim().toLowerCase()
  if (!text || ['en', 'eng', 'english', '英文', '英语', '英語'].includes(text)) return 'en'
  if (['zh hant', 'zh tw', 'zh hk', 'traditional', 'traditional chinese', 'chinese traditional', '繁體', '繁體中文', '繁体', '繁体中文', 'cantonese', 'taiwanese mandarin'].includes(text)) return 'zh-Hant'
  if (['zh', 'zh hans', 'zh cn', 'chinese', 'mandarin', 'simplified', 'simplified chinese', 'chinese simplified', 'mandarin chinese', '中文', '简体', '简体中文', '簡體', '簡體中文', '普通话', '汉语'].includes(text)) return 'zh-Hans'
  return undefined
}

/** Mother, Father, or Guardian for anything else. */
export function relationshipFrom(value: string, fallback: Parent['relationship'] = 'Guardian'): Parent['relationship'] {
  const text = value.trim().toLowerCase()
  if (!text) return fallback
  if (['mother', 'mom', 'mum', 'mommy', 'mama', '母亲', '母親', '妈妈', '媽媽'].includes(text)) return 'Mother'
  if (['father', 'dad', 'daddy', 'papa', '父亲', '父親', '爸爸'].includes(text)) return 'Father'
  return 'Guardian'
}

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>.]+$/
export const isEmail = (value: string) => EMAIL.test(value.trim())

/**
 * True when the text can be read as a phone number. With no "+" it is taken as
 * a US number: ten digits, or eleven starting with 1. The app's own forms keep
 * a phone as it was typed, so an import does the same.
 */
export function isPhone(value: string): boolean {
  const text = value.trim()
  if (!/^\+?[\d\s().-]+$/.test(text)) return false
  const digits = text.replace(/\D/g, '')
  if (text.startsWith('+')) return digits.length >= 8 && digits.length <= 15
  return digits.length === 10 || (digits.length === 11 && digits.startsWith('1'))
}

const numberFrom = (value: string) => (value.trim() === '' || !/^\d*\.?\d+$/.test(value.trim()) ? undefined : Number(value.trim()))

/** "Biology; Public Health, Economics" is three majors. */
export const majorsFrom = (value: string) => value.split(/[,;，；、\n]/).map((major) => major.trim()).filter(Boolean)

// ── Rows of the review table ────────────────────────────────────────────────

export interface ReviewRow {
  /** The row's place in the sheet, from 1. It does not change when cells are edited. */
  id: number
  values: Record<ReviewKey, string>
  /** The counselor's own tick. Undefined until they press it: then a row is ticked unless it is already here. */
  ticked?: boolean
}

const emptyValues = () => Object.fromEntries(REVIEW_KEYS.map((key) => [key, ''])) as Record<ReviewKey, string>

/** The sheet's rows as review rows: each matched column's cell in its field, a "Name" column split, relationship and language in the app's own words. */
export function buildRows(sheet: Sheet, matching: Matching): ReviewRow[] {
  return sheet.rows.map((cells, index) => {
    const values = emptyValues()
    matching.columns.forEach((field, column) => {
      const cell = cells[column] ?? ''
      if (!field) return
      if (field === 'fullName') Object.assign(values, splitName(cell))
      else values[field] = cell
    })
    for (const slot of SLOTS) {
      const any = PARENT_FIELDS.some((field) => values[`p${slot}.${field}`] !== '')
      if (!any) continue
      values[`p${slot}.relationship`] = relationshipFrom(values[`p${slot}.relationship`], matching.relationships[slot])
      const language = languageFrom(values[`p${slot}.language`])
      if (language) values[`p${slot}.language`] = language
    }
    const studentLanguage = languageFrom(values.language)
    if (studentLanguage) values.language = studentLanguage
    return { id: index + 1, values }
  })
}

/** The columns the review table shows: the three required ones, then every field a column of the sheet filled. */
export function reviewColumns(matching: Matching): ReviewKey[] {
  const used = new Set<ReviewKey>(REQUIRED)
  for (const field of matching.columns) {
    if (field === 'fullName' || field === '') continue
    used.add(field)
    // A parent always shows a name, a relationship and a language, so the defaults can be seen and changed.
    if (isParentKey(field)) for (const extra of ['name', 'relationship', 'language'] as const) used.add(`p${slotOf(field)}.${extra}`)
  }
  return REVIEW_KEYS.filter((key) => used.has(key))
}

export type Problems = Partial<Record<ReviewKey, string>>

/** What is wrong with a row, by cell. Empty when it can be imported. */
export function rowProblems(values: Record<ReviewKey, string>, today: Date): Problems {
  const problems: Problems = {}
  const has = (key: ReviewKey) => values[key].trim() !== ''
  if (!has('firstName')) problems.firstName = 'Missing'
  if (!has('lastName')) problems.lastName = 'Missing'
  if (!has('gradYear')) problems.gradYear = 'Missing'
  else {
    const { year } = gradYearFrom(values.gradYear, today)
    const first = today.getFullYear()
    if (year === undefined) problems.gradYear = 'Not a year or a grade'
    else if (year < first || year > first + 6) problems.gradYear = `Outside ${first} to ${first + 6}`
  }
  if (has('email') && !isEmail(values.email)) problems.email = 'Not an email address'
  if (has('phone') && !isPhone(values.phone)) problems.phone = 'Not a phone number'
  if (has('language') && !languageFrom(values.language)) problems.language = 'Choose a language'
  for (const key of ['gpa', 'gpaWeighted'] as const) {
    const n = numberFrom(values[key])
    if (has(key) && (n === undefined || n <= 0 || n > 100)) problems[key] = 'Not a GPA'
  }
  const sat = numberFrom(values.sat)
  if (has('sat') && (sat === undefined || !Number.isInteger(sat) || sat < 400 || sat > 1600)) problems.sat = 'Not 400 to 1600'
  const act = numberFrom(values.act)
  if (has('act') && (act === undefined || !Number.isInteger(act) || act < 1 || act > 36)) problems.act = 'Not 1 to 36'
  for (const slot of SLOTS) {
    const key = (field: ParentField): ParentKey => `p${slot}.${field}`
    const any = (['name', 'email', 'phone', 'wechatId', 'lineId'] as const).some((field) => has(key(field)))
    if (!any) continue
    if (!has(key('name'))) problems[key('name')] = 'Missing'
    if (has(key('email')) && !isEmail(values[key('email')])) problems[key('email')] = 'Not an email address'
    if (has(key('phone')) && !isPhone(values[key('phone')])) problems[key('phone')] = 'Not a phone number'
    if (has(key('language')) && !languageFrom(values[key('language')])) problems[key('language')] = 'Choose a language'
  }
  return problems
}

/** Two students are the same when first name, last name and graduation year match, whatever the capitals and spacing. */
export function sameStudentKey(firstName: string, lastName: string, gradYear: number | undefined): string | undefined {
  const plain = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!plain(firstName) || !plain(lastName) || gradYear === undefined) return undefined
  return `${plain(firstName)}|${plain(lastName)}|${gradYear}`
}

export interface CheckedRow {
  row: ReviewRow
  problems: Problems
  /** Matches a student already in the firm, or a row above it in the sheet. */
  alreadyHere: boolean
  /** Whether this row goes in when Import is pressed. Never true with a problem. */
  ticked: boolean
}

/** Every row with what is wrong with it, whether it is already here, and whether it is ticked. */
export function checkRows(rows: readonly ReviewRow[], existing: readonly Pick<Student, 'firstName' | 'lastName' | 'gradYear'>[], today: Date): CheckedRow[] {
  const seen = new Set(existing.map((s) => sameStudentKey(s.firstName, s.lastName, s.gradYear)))
  return rows.map((row) => {
    const problems = rowProblems(row.values, today)
    const key = sameStudentKey(row.values.firstName, row.values.lastName, gradYearFrom(row.values.gradYear, today).year)
    const alreadyHere = key !== undefined && seen.has(key)
    if (key) seen.add(key)
    const blocked = Object.keys(problems).length > 0
    return { row, problems, alreadyHere, ticked: !blocked && (row.ticked ?? !alreadyHere) }
  })
}

/** "24 to import, 3 need a look, 2 already here". A part with nothing in it is left out, except the first. */
export function reviewSummary(checked: readonly CheckedRow[]): string {
  const ticked = checked.filter((c) => c.ticked).length
  const look = checked.filter((c) => Object.keys(c.problems).length > 0).length
  const here = checked.filter((c) => c.alreadyHere && Object.keys(c.problems).length === 0).length
  return [`${ticked} to import`, look > 0 ? `${look} ${look === 1 ? 'needs' : 'need'} a look` : '', here > 0 ? `${here} already here` : ''].filter(Boolean).join(', ')
}

// ── What is saved ───────────────────────────────────────────────────────────

export type ImportParent = Omit<Parent, 'id'>

/** One student as the store's own actions take them: what Add student saves, the profile fields, and the parents. */
export interface ImportStudent {
  student: Pick<Student, 'firstName' | 'lastName' | 'gradYear' | 'school' | 'city' | 'language'> & Partial<Pick<Student, 'localName' | 'email' | 'phone'>>
  profile: Partial<Pick<Student, 'gpa' | 'gpaWeighted' | 'tests' | 'majors' | 'counselorNotes'>>
  parents: ImportParent[]
}

const tidy = (value: string) => value.replace(/[ \t]+/g, ' ').trim()
const optional = (value: string) => tidy(value) || undefined

/** A checked row with no problems, as what is saved. A parent is on email when they have an address, otherwise text; the first is the main contact. */
export function toImportStudent(values: Record<ReviewKey, string>, today: Date): ImportStudent {
  const profile: ImportStudent['profile'] = {}
  const gpa = numberFrom(values.gpa)
  const gpaWeighted = numberFrom(values.gpaWeighted)
  const sat = numberFrom(values.sat)
  const act = numberFrom(values.act)
  const majors = majorsFrom(values.majors)
  if (gpa !== undefined) profile.gpa = gpa
  if (gpaWeighted !== undefined) profile.gpaWeighted = gpaWeighted
  if (sat !== undefined || act !== undefined) profile.tests = { ...(sat !== undefined ? { sat } : {}), ...(act !== undefined ? { act } : {}), aps: [] }
  if (majors.length > 0) profile.majors = majors
  if (values.notes.trim()) profile.counselorNotes = values.notes.trim()
  const parents: ImportParent[] = []
  for (const slot of SLOTS) {
    const at = (field: ParentField) => values[`p${slot}.${field}`]
    if (!tidy(at('name'))) continue
    const email = optional(at('email'))
    const channel: Channel = email ? 'email' : 'text'
    parents.push({
      name: tidy(at('name')),
      relationship: relationshipFrom(at('relationship')),
      language: languageFrom(at('language')) ?? 'en',
      channel,
      phone: optional(at('phone')),
      email,
      wechatId: optional(at('wechatId')),
      lineId: optional(at('lineId')),
      isPrimary: parents.length === 0,
    })
  }
  return {
    student: {
      firstName: tidy(values.firstName),
      lastName: tidy(values.lastName),
      gradYear: gradYearFrom(values.gradYear, today).year ?? seniorYear(today),
      school: tidy(values.school),
      city: tidy(values.city),
      localName: optional(values.localName),
      email: optional(values.email),
      phone: optional(values.phone),
      language: languageFrom(values.language) ?? 'en',
    },
    profile,
    parents,
  }
}

/** Ids in groups of `size`, for saving a few students at a time. */
export function inBatches<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
