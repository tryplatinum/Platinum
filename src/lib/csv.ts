// Reads a spreadsheet saved as text: comma separated (.csv), tab separated
// (.tsv), or rows copied out of Google Sheets or Excel, which arrive tab
// separated. Written here so nothing is added to the app for it. It runs in
// the browser: the text never leaves the page.
//
// Handled: fields in double quotes, with commas, tabs and line breaks inside
// them; a doubled quote inside a quoted field; a byte order mark; CRLF, LF and
// CR line ends; and empty lines, which are dropped (a sheet often ends in one).

export type Delimiter = ',' | '\t'

/** A tab anywhere in the first line means tab separated: that is what a paste from a spreadsheet is. */
export function detectDelimiter(text: string): Delimiter {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0
  let quoted = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && c === '\t') return '\t'
    else if (!quoted && (c === '\n' || c === '\r')) break
  }
  return ','
}

/** The rows of the sheet, each a list of cells as text. Cells keep their inner spacing; the ends are trimmed. */
export function parseDelimited(text: string, delimiter: Delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  /** The cell being read opened with a quote. */
  let quoted = false
  /** Inside the quotes of a quoted cell. */
  let inside = false
  const endCell = () => {
    row.push(cell.trim())
    cell = ''
    quoted = false
  }
  const endRow = () => {
    endCell()
    if (row.some((value) => value !== '')) rows.push(row)
    row = []
  }
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  for (; i < text.length; i++) {
    const c = text[i]
    if (inside) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else inside = false
    } else if (c === '"' && cell.trim() === '' && !quoted) {
      // A quote opens a quoted cell only at the cell's start.
      cell = ''
      quoted = true
      inside = true
    } else if (c === delimiter) endCell()
    else if (c === '\n') endRow()
    else if (c === '\r') {
      if (text[i + 1] === '\n') i++
      endRow()
    } else if (!quoted || c.trim() !== '') cell += c
  }
  if (cell !== '' || quoted || row.length > 0) endRow()
  return rows.map((cells) => cells.map((value) => value.replace(/\r\n?/g, '\n').trim()))
}

/** One cell written back out for a .csv file. */
export function csvCell(value: string): string {
  return /[",\n\r]/.test(value) || value !== value.trim() ? `"${value.replaceAll('"', '""')}"` : value
}

/** Rows written as a .csv file: CRLF line ends, as spreadsheets write them. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
