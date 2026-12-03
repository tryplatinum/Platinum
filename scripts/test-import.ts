// Offline checks for Import students. No keys, no network, no database.
//   node --import tsx scripts/test-import.ts   (also run by npm run test:notes)
//
// What is checked: the parser reads what spreadsheets write (quotes, commas and
// line breaks inside quotes, doubled quotes, a byte order mark, CRLF, a trailing
// empty line, tabs); headers are matched to fields by their words, and a header
// that names nothing is left alone; one "Name" column is split; a grade becomes
// a graduation year from a given date; a row's problems are found; a student
// already in the firm, or earlier in the sheet, is marked; and the sample sheet
// in docs/first-hour imports whole. Also: the import adds no outbound message.

import { readFileSync } from 'node:fs'
import { detectDelimiter, parseDelimited, toCsv } from '../src/lib/csv'
import { MAX_ROWS, buildRows, checkRows, gradYearFrom, inBatches, isEmail, isPhone, languageFrom, majorsFrom, matchHeader, matchHeaders, missingRequired, plainHeader, readSheet, relationshipFrom, reviewColumns, reviewSummary, rowProblems, sameStudentKey, splitName, toImportStudent, type ReviewRow } from '../src/lib/importStudents'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// ── The parser ──────────────────────────────────────────────────────────────
{
  check('plain rows', same(parseDelimited('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']]))
  check('a quoted field', same(parseDelimited('a,b\n"x",y'), [['a', 'b'], ['x', 'y']]))
  check('a comma inside quotes', same(parseDelimited('name,majors\nKit,"Biology, Public Health"'), [['name', 'majors'], ['Kit', 'Biology, Public Health']]))
  check('a line break inside quotes', same(parseDelimited('name,notes\nKit,"line one\nline two"\nLee,x'), [['name', 'notes'], ['Kit', 'line one\nline two'], ['Lee', 'x']]))
  check('a CRLF inside quotes is one line break', same(parseDelimited('n\r\n"a\r\nb"\r\n'), [['n'], ['a\nb']]))
  check('a doubled quote', same(parseDelimited('a\n"she said ""soon"""'), [['a'], ['she said "soon"']]))
  check('a quoted field that is only a doubled quote', same(parseDelimited('a,b\n"""",x'), [['a', 'b'], ['"', 'x']]))
  check('a byte order mark', same(parseDelimited('﻿First,Last\nKit,Lee'), [['First', 'Last'], ['Kit', 'Lee']]))
  check('a byte order mark before a quoted header', same(parseDelimited('﻿"First",Last\nKit,Lee')[0], ['First', 'Last']))
  check('CRLF line ends', same(parseDelimited('a,b\r\n1,2\r\n3,4'), [['a', 'b'], ['1', '2'], ['3', '4']]))
  check('old Mac CR line ends', same(parseDelimited('a,b\r1,2\r'), [['a', 'b'], ['1', '2']]))
  check('a trailing empty line', same(parseDelimited('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]))
  check('several trailing empty lines, and one of only commas', same(parseDelimited('a,b\n1,2\n\n,\n  \n'), [['a', 'b'], ['1', '2']]))
  check('empty cells keep their place', same(parseDelimited('a,b,c\n1,,3\n,,3'), [['a', 'b', 'c'], ['1', '', '3'], ['', '', '3']]))
  check('an empty quoted cell', same(parseDelimited('a,b\n"",2'), [['a', 'b'], ['', '2']]))
  check('spaces around a cell are trimmed, inside it kept', same(parseDelimited('a,b\n  Mary Ann  , "x y" '), [['a', 'b'], ['Mary Ann', 'x y']]))
  check('a quote in the middle of a plain cell is kept', same(parseDelimited('a\n5\' 11" tall'), [['a'], ['5\' 11" tall']]))
  check('tab separated, as pasted from a spreadsheet', same(parseDelimited('First\tLast\tNotes\nKit\tLee\tlikes maps, and atlases'), [['First', 'Last', 'Notes'], ['Kit', 'Lee', 'likes maps, and atlases']]))
  check('a pasted cell with a line break arrives quoted', same(parseDelimited('n\tnotes\nKit\t"one\ntwo"'), [['n', 'notes'], ['Kit', 'one\ntwo']]))
  check('tabs are found as the separator', detectDelimiter('a\tb,c\n1\t2') === '\t' && detectDelimiter('a,b\n1\t,2') === ',' && detectDelimiter('"a\tb",c\n') === ',')
  check('no final line end', same(parseDelimited('a,b\n1,"2"'), [['a', 'b'], ['1', '2']]))
  check('nothing at all', same(parseDelimited(''), []) && same(parseDelimited('﻿\r\n\r\n'), []))
  const table = [['Name', 'Notes'], ['Lee, Kit', 'said "soon"\nthen left'], ['', ' x ']]
  check('what toCsv writes is read back the same', same(parseDelimited(toCsv(table)), [['Name', 'Notes'], ['Lee, Kit', 'said "soon"\nthen left'], ['', 'x']]))
}

// ── The sheet and its limits ────────────────────────────────────────────────
{
  const none = readSheet('')
  check('an empty sheet says so', 'error' in none && none.error === 'There is nothing in that sheet.')
  const one = readSheet('First,Last\n')
  check('a header row alone says a student is needed', 'error' in one && /at least one student/.test(one.error))
  const many = readSheet(`First,Last,Class of\n${Array.from({ length: MAX_ROWS + 1 }, (_, i) => `A${i},B,2027`).join('\n')}`)
  check('501 students is over the limit, in words', 'error' in many && many.error.includes('501 students') && many.error.includes('500 at most'))
  const most = readSheet(`First,Last,Class of\n${Array.from({ length: MAX_ROWS }, (_, i) => `A${i},B,2027`).join('\n')}`)
  check('500 students is allowed', 'sheet' in most && most.sheet.rows.length === 500)
  const ragged = readSheet('First,Last\nKit\nLee,Ann,extra')
  check('short rows are padded and an unnamed column gets a name', 'sheet' in ragged && same(ragged.sheet.headers, ['First', 'Last', 'Column 3']) && same(ragged.sheet.rows, [['Kit', '', ''], ['Lee', 'Ann', 'extra']]))
}

// ── Headers ─────────────────────────────────────────────────────────────────
{
  check('case, spacing and punctuation are ignored', plainHeader("  Mother's   E-mail ") === 'mothers e mail' && plainHeader('parent1Email') === 'parent 1 email' && plainHeader('GRAD_YEAR') === 'grad year')
  const headers: [string, string | undefined][] = [
    ['First', 'firstName'],
    ['First Name', 'firstName'],
    ['Student First Name', 'firstName'],
    ['Given name', 'firstName'],
    ['LAST NAME', 'lastName'],
    ['Surname', 'lastName'],
    ['Name', 'fullName'],
    ['Student name', 'fullName'],
    ['Chinese Name', 'localName'],
    ['Class of', 'gradYear'],
    ['Grad year', 'gradYear'],
    ['Graduation year', 'gradYear'],
    ['YOG', 'gradYear'],
    ['Grade', 'gradYear'],
    ['HS', 'school'],
    ['High school', 'school'],
    ['City', 'city'],
    ['Student E-mail', 'email'],
    ['Cell Phone', 'phone'],
    ['GPA', 'gpa'],
    ['Weighted GPA', 'gpaWeighted'],
    ['GPA (weighted)', 'gpaWeighted'],
    ['SAT', 'sat'],
    ['ACT Composite', 'act'],
    ['Intended Major(s)', 'majors'],
    ['Counselor notes', 'notes'],
    ['Mom email', 'p1.email'],
    ["Mother's email", 'p1.email'],
    ['Parent 1 email', 'p1.email'],
    ['Parent email', 'p1.email'],
    ['Mom', 'p1.name'],
    ['Mother Name', 'p1.name'],
    ['Parent 1 Phone', 'p1.phone'],
    ['Mom WeChat', 'p1.wechatId'],
    ['Parent 1 LINE ID', 'p1.lineId'],
    ['Parent 1 Language', 'p1.language'],
    ['Parent 1 Relationship', 'p1.relationship'],
    ['Dad email', 'p2.email'],
    ["Father's Cell", 'p2.phone'],
    ['Parent 2 Name', 'p2.name'],
    ['Parent Email 2', 'p2.email'],
    ['Guardian 2 phone', 'p2.phone'],
    // Nothing is guessed for these.
    ['Favorite color', undefined],
    ['ID', undefined],
    ['Year', undefined],
    ['Address', undefined],
    ['Parent 1 first name', undefined],
    ['WeChat', undefined],
    ['Counselor', undefined],
    ['', undefined],
  ]
  for (const [header, field] of headers) check(`header “${header}” is ${field ?? 'not imported'}`, matchHeader(header)?.field === field, String(matchHeader(header)?.field))
  check('"Mom" and "Dad" say who the parent is', matchHeader('Mom email')?.relationship === 'Mother' && matchHeader('Dad email')?.relationship === 'Father' && matchHeader('Parent 1 email')?.relationship === undefined)

  const m = matchHeaders(['First Name', 'Last Name', 'Name', 'Email', 'E-mail', 'Shoe size', 'Mom email', 'Dad Name'])
  check('a field is filled by the first column that names it, and "Name" is not split beside first and last', same(m.columns, ['firstName', 'lastName', '', 'email', '', '', 'p1.email', 'p2.name']), m.columns.join())
  check('the headers give each parent a relationship', m.relationships[1] === 'Mother' && m.relationships[2] === 'Father')
  check('one "Name" column is enough for the name', same(missingRequired(matchHeaders(['Student Name', 'Grade']).columns), []))
  check('what is still needed is said in words', same(missingRequired(matchHeaders(['First', 'School']).columns), ['last name', 'graduation year or grade']))
}

// ── Splitting a name ────────────────────────────────────────────────────────
{
  check('"First Last"', same(splitName('Kit Lee'), { firstName: 'Kit', lastName: 'Lee' }))
  check('"Last, First"', same(splitName('Lee, Kit'), { firstName: 'Kit', lastName: 'Lee' }))
  check('"Last,First Middle"', same(splitName('De La Cruz,Ana Maria'), { firstName: 'Ana Maria', lastName: 'De La Cruz' }))
  check('middle names stay with the first name', same(splitName('  Mary  Ann   Okoro '), { firstName: 'Mary Ann', lastName: 'Okoro' }))
  check('one word is a first name with the last name missing', same(splitName('Kit'), { firstName: 'Kit', lastName: '' }))
  check('nothing', same(splitName(''), { firstName: '', lastName: '' }))
}

// ── A grade becomes a graduation year ───────────────────────────────────────
{
  const december = new Date(2026, 11, 3)
  const june = new Date(2027, 5, 10)
  const august = new Date(2027, 7, 20)
  const year = (text: string, at = december) => gradYearFrom(text, at).year
  check('a year is a year', year('2028') === 2028 && year(' Class of 2029 ') === 2029 && year("'27") === 2027 && year('Class of 28') === 2028 && !gradYearFrom('2028', december).fromGrade)
  check('in December 2026 a senior graduates in 2027', year('Senior') === 2027 && year('12') === 2027 && year('12th grade') === 2027)
  check('a junior in 2028, a sophomore in 2029, a freshman in 2030', year('Junior') === 2028 && year('11') === 2028 && year('sophomore') === 2029 && year('Grade 10') === 2029 && year('9th') === 2030 && year('Freshman') === 2030)
  check('an eighth grader is five years out', year('8') === 2031)
  check('a grade is said to be a grade', gradYearFrom('11', december).fromGrade === true && gradYearFrom('Junior', december).fromGrade === true)
  check('in June 2027 the school year has not turned: a junior is still 2028', year('Junior', june) === 2028 && year('12', june) === 2027)
  check('from August 2027 a junior is 2029', year('Junior', august) === 2029 && year('12', august) === 2028)
  check('a rising senior in June is next year’s senior; in August the word changes nothing', year('Rising senior', june) === 2028 && year('rising senior', august) === 2028)
  check('what is not a year or a grade is not guessed', year('soon') === undefined && year('13') === undefined && year('0') === undefined && year('20288') === undefined && year('') === undefined && year('27') === undefined)
}

// ── Cells ───────────────────────────────────────────────────────────────────
{
  check('emails', isEmail('kit.lee@example.com') && isEmail(' a+b@mail.example.org ') && !isEmail('kit.lee') && !isEmail('kit@example') && !isEmail('kit @example.com') && !isEmail('a@example.com, c@example.com'))
  check('US phones need no country code', isPhone('(408) 555-0141') && isPhone('408.555.0141') && isPhone('4085550141') && isPhone('1 408 555 0141') && isPhone('+1 408-555-0141'))
  check('a phone with a country code', isPhone('+886 912 345 678') && isPhone('+86 138 0013 8000'))
  check('what cannot be read as a number is not a phone', !isPhone('555-0141') && !isPhone('call after 5') && !isPhone('408 555 0141 or 408 555 0142') && !isPhone('+12') && !isPhone('ext. 4'))
  check('languages', languageFrom('') === 'en' && languageFrom('English') === 'en' && languageFrom('Chinese') === 'zh-Hans' && languageFrom('中文') === 'zh-Hans' && languageFrom('Traditional Chinese') === 'zh-Hant' && languageFrom('zh-Hant') === 'zh-Hant' && languageFrom('Spanish') === undefined)
  check('relationships default to Guardian', relationshipFrom('') === 'Guardian' && relationshipFrom('Mom') === 'Mother' && relationshipFrom('father') === 'Father' && relationshipFrom('Aunt') === 'Guardian' && relationshipFrom('', 'Mother') === 'Mother')
  check('majors split on commas and semicolons', same(majorsFrom('Biology; Public Health, Economics ,'), ['Biology', 'Public Health', 'Economics']) && same(majorsFrom(''), []))
}

// ── Rows, problems and duplicates ───────────────────────────────────────────
const TODAY = new Date(2026, 11, 3)
function rowsOf(text: string): ReviewRow[] {
  const read = readSheet(text)
  if (!('sheet' in read)) throw new Error(read.error)
  return buildRows(read.sheet, matchHeaders(read.sheet.headers))
}
{
  const rows = rowsOf(
    [
      'Name,Grade,Email,Phone,SAT,GPA,Mom Name,Mom Email,Mom Language,Dad Phone',
      '"Lee, Kit",Junior,kit@example.com,(408) 555-0101,1400,3.8,Ana Lee,ana@example.com,Chinese,',
      'Sam,2028,,,,,,,,',
      'Rae Okoro,2035,rae.example.com,12345,2000,abc,,mom@example.com,Klingon,555',
      'Ivy Park,,,,,,,,,',
    ].join('\n'),
  )
  check('the name column is split in each row', rows[0].values.firstName === 'Kit' && rows[0].values.lastName === 'Lee' && rows[2].values.firstName === 'Rae')
  check('a clean row has no problems', same(rowProblems(rows[0].values, TODAY), {}))
  check('a missing last name is marked in its cell', same(rowProblems(rows[1].values, TODAY), { lastName: 'Missing' }))
  const bad = rowProblems(rows[2].values, TODAY)
  check('a year outside this year to six ahead', bad.gradYear === 'Outside 2026 to 2032', bad.gradYear)
  check('an email that is not one, a phone that cannot be read, a score and a GPA that are not numbers', bad.email === 'Not an email address' && bad.phone === 'Not a phone number' && bad.sat === 'Not 400 to 1600' && bad.gpa === 'Not a GPA')
  check('a parent with an address and no name, a short phone, an unknown language', bad['p1.name'] === 'Missing' && bad['p2.phone'] === 'Not a phone number' && bad['p1.language'] === 'Choose a language' && bad['p2.name'] === 'Missing')
  check('a missing graduation year', rowProblems(rows[3].values, TODAY).gradYear === 'Missing')
  check('the edges of the range', !rowProblems({ ...rows[0].values, gradYear: '2026' }, TODAY).gradYear && !rowProblems({ ...rows[0].values, gradYear: '2032' }, TODAY).gradYear && Boolean(rowProblems({ ...rows[0].values, gradYear: '2025' }, TODAY).gradYear) && Boolean(rowProblems({ ...rows[0].values, gradYear: '2033' }, TODAY).gradYear))

  const made = toImportStudent(rows[0].values, TODAY)
  check('a grade is saved as a year', made.student.gradYear === 2028 && made.student.firstName === 'Kit' && made.student.lastName === 'Lee')
  check('the profile fields', made.profile.gpa === 3.8 && made.profile.tests?.sat === 1400 && made.profile.tests.act === undefined && same(made.profile.tests.aps, []))
  check('the phone is kept as typed, as the forms keep it', made.student.phone === '(408) 555-0101')
  check('the parent: Mother from the header, Chinese, email because there is an address, the main contact', same(made.parents, [{ name: 'Ana Lee', relationship: 'Mother', language: 'zh-Hans', channel: 'email', email: 'ana@example.com', isPrimary: true }]), JSON.stringify(made.parents))
  check('the review shows the required columns and the matched ones, with a parent’s name, relationship and language', same(reviewColumns(matchHeaders(['Name', 'Grade', 'Dad Phone'])), ['firstName', 'lastName', 'gradYear', 'p2.name', 'p2.relationship', 'p2.phone', 'p2.language']), reviewColumns(matchHeaders(['Name', 'Grade', 'Dad Phone'])).join())

  const dadOnly = toImportStudent(rowsOf('First,Last,Class of,Dad Name,Dad Phone\nKit,Lee,2028,Bo Lee,408 555 0102')[0].values, TODAY)
  check('a father alone is the main contact, by text when there is no address', same(dadOnly.parents, [{ name: 'Bo Lee', relationship: 'Father', language: 'en', channel: 'text', phone: '408 555 0102', isPrimary: true }]), JSON.stringify(dadOnly.parents))
  const two = toImportStudent(rowsOf('First,Last,Class of,Parent 1 Name,Parent 2 Name\nKit,Lee,2028,Ana Lee,Bo Lee')[0].values, TODAY)
  check('two parents: Guardian by default, only the first is the main contact', two.parents.length === 2 && two.parents[0].relationship === 'Guardian' && two.parents[0].isPrimary && !two.parents[1].isPrimary && two.parents[1].channel === 'text')
}
{
  const existing = [{ firstName: 'Kevin', lastName: 'Zhang', gradYear: 2027 }]
  const rows = rowsOf(['First,Last,Class of', 'kevin , ZHANG,2027', 'Kevin,Zhang,2028', 'Mia,Cho,Senior', 'Mia,Cho,2027', 'Mia,,2027', 'Noor,Aziz,2029'].join('\n'))
  const checked = checkRows(rows, existing, TODAY)
  check('the same key whatever the capitals and spacing', sameStudentKey(' kevin', 'ZHANG ', 2027) === sameStudentKey('Kevin', 'Zhang', 2027) && sameStudentKey('Kevin', '', 2027) === undefined)
  check('a student already in the firm is marked and unticked', checked[0].alreadyHere && !checked[0].ticked)
  check('the same name in another year is someone else', !checked[1].alreadyHere && checked[1].ticked)
  check('an earlier row is found too, through a grade', !checked[2].alreadyHere && checked[2].ticked && checked[3].alreadyHere && !checked[3].ticked)
  check('a row with a problem is unticked and is not called a duplicate', !checked[4].ticked && !checked[4].alreadyHere && Object.keys(checked[4].problems).length === 1)
  check('the header counts them', reviewSummary(checked) === '3 to import, 1 needs a look, 2 already here', reviewSummary(checked))
  const forced = checkRows(rows.map((r) => ({ ...r, ticked: true })), existing, TODAY)
  check('a duplicate can be ticked by hand; a row with a problem cannot', forced[0].ticked && forced[3].ticked && !forced[4].ticked)
  const off = checkRows(rows.map((r) => ({ ...r, ticked: false })), existing, TODAY)
  check('a clean row can be unticked', !off[5].ticked && reviewSummary(off) === '0 to import, 1 needs a look, 2 already here', reviewSummary(off))
  check('batches of ten', same(inBatches(Array.from({ length: 24 }, (_, i) => i), 10).map((b) => b.length), [10, 10, 4]))
}

// ── The sample sheet ────────────────────────────────────────────────────────
{
  const text = readFileSync(new URL('../docs/first-hour/sample-caseload.csv', import.meta.url), 'utf8')
  const read = readSheet(text)
  if (!('sheet' in read)) throw new Error(read.error)
  const matching = matchHeaders(read.sheet.headers)
  check('the sample sheet has twelve students', read.sheet.rows.length === 12)
  check('every column of the sample sheet is matched', matching.columns.every(Boolean), matching.columns.join())
  const checked = checkRows(buildRows(read.sheet, matching), [], TODAY)
  check('all twelve import with nothing marked', checked.every((c) => c.ticked && Object.keys(c.problems).length === 0) && reviewSummary(checked) === '12 to import', reviewSummary(checked))
  const made = checked.map((c) => toImportStudent(c.row.values, TODAY))
  check('every address in the sample sheet is at example.com', [...text.matchAll(/[^\s,"]+@([^\s,"]+)/g)].every((m) => m[1] === 'example.com'))
  check('every phone in the sample sheet is a 555-01 number', [...text.matchAll(/\(\d{3}\) (\d{3}-\d{2})/g)].every((m) => m[1] === '555-01'))
  check('a note with a line break and one with quotes survive', made[2].profile.counselorNotes === 'Early decision is likely.\nParents prefer updates in Chinese.' && made[5].profile.counselorNotes === 'Portfolio review in the spring, "if ready".')
  check('majors with a comma or a semicolon are split', same(made[0].profile.majors, ['Biology', 'Public Health']) && same(made[2].profile.majors, ['Computer Science', 'Applied Math']))
  check('parents and their languages', made[2].parents.length === 2 && made[2].parents[0].language === 'zh-Hans' && made[2].parents[0].wechatId === 'lihua_shen88' && made[2].parents[1].relationship === 'Father' && made[5].parents[0].language === 'zh-Hant')
  check('a student with a father only', made[6].parents.length === 1 && made[6].parents[0].relationship === 'Father' && made[6].parents[0].isPrimary)
  check('a parent with a phone and no address is on text', made[8].parents[0].channel === 'text' && made[8].parents[0].email === undefined)
  check('importing the sample twice marks all twelve as already here', checkRows(buildRows(read.sheet, matching), made.map((m) => m.student), TODAY).every((c) => c.alreadyHere && !c.ticked))
}

// ── Nothing outbound ────────────────────────────────────────────────────────
{
  const screen = readFileSync(new URL('../src/screens/counselor/ImportStudents.tsx', import.meta.url), 'utf8')
  const lib = readFileSync(new URL('../src/lib/importStudents.ts', import.meta.url), 'utf8') + readFileSync(new URL('../src/lib/csv.ts', import.meta.url), 'utf8')
  check('the import screen and its code call no model, queue nothing and fetch nothing', !/services\/ai|callAi|queueMessage|queueOutbox|approve|fetch\(|supabase|XMLHttpRequest/i.test(screen + lib))
  const store = readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8')
  const action = store.slice(store.indexOf('addImportedStudents: async'), store.indexOf('removeImportedStudents: async'))
  check('the store saves an import with addStudent, updateStudent and addParent only', /get\(\)\.addStudent\(/.test(action) && /get\(\)\.addParent\(/.test(action) && !/outbox|queue|applyChanges|supabase/.test(action))
}

console.log(`\n${count - failed} of ${count} import checks passed.`)
if (failed > 0) process.exit(1)
