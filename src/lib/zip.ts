// A .zip file made in the browser, with nothing added to the app for it. The
// files are stored as they are, not compressed: text for a firm's whole
// caseload is small, and a stored zip opens everywhere. Names are UTF-8.

export interface ZipEntry {
  /** The file's name inside the zip, with forward slashes. */
  name: string
  /** A text file, written as UTF-8. */
  text?: string
  /** A file kept as it is (a stored PDF or picture). Used instead of `text` when given. */
  bytes?: Uint8Array
}

let table: Uint32Array | undefined

/** CRC-32 of the bytes, as the zip format wants it. */
export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** The date and time as a zip stores them (local time, two-second steps, from 1980). */
function dosTime(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear())
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  }
}

/** The bytes of a .zip holding these files. `at` is the time written on each. */
export function zipFiles(entries: readonly ZipEntry[], at: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const { time, date } = dosTime(at)
  const files = entries.map((entry) => {
    const data = entry.bytes ?? encoder.encode(entry.text ?? '')
    return { name: encoder.encode(entry.name), data, crc: crc32(data) }
  })
  const localSize = files.reduce((sum, f) => sum + 30 + f.name.length + f.data.length, 0)
  const centralSize = files.reduce((sum, f) => sum + 46 + f.name.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let at0 = 0
  const offsets: number[] = []
  // Bit 11 of the flags says the name is UTF-8.
  const FLAGS = 0x0800
  for (const f of files) {
    offsets.push(at0)
    view.setUint32(at0, 0x04034b50, true)
    view.setUint16(at0 + 4, 20, true)
    view.setUint16(at0 + 6, FLAGS, true)
    view.setUint16(at0 + 8, 0, true)
    view.setUint16(at0 + 10, time, true)
    view.setUint16(at0 + 12, date, true)
    view.setUint32(at0 + 14, f.crc, true)
    view.setUint32(at0 + 18, f.data.length, true)
    view.setUint32(at0 + 22, f.data.length, true)
    view.setUint16(at0 + 26, f.name.length, true)
    view.setUint16(at0 + 28, 0, true)
    out.set(f.name, at0 + 30)
    out.set(f.data, at0 + 30 + f.name.length)
    at0 += 30 + f.name.length + f.data.length
  }
  const centralStart = at0
  files.forEach((f, index) => {
    view.setUint32(at0, 0x02014b50, true)
    view.setUint16(at0 + 4, 20, true)
    view.setUint16(at0 + 6, 20, true)
    view.setUint16(at0 + 8, FLAGS, true)
    view.setUint16(at0 + 10, 0, true)
    view.setUint16(at0 + 12, time, true)
    view.setUint16(at0 + 14, date, true)
    view.setUint32(at0 + 16, f.crc, true)
    view.setUint32(at0 + 20, f.data.length, true)
    view.setUint32(at0 + 24, f.data.length, true)
    view.setUint16(at0 + 28, f.name.length, true)
    // No extra field, no comment, disk 0, no attributes.
    view.setUint32(at0 + 42, offsets[index], true)
    out.set(f.name, at0 + 46)
    at0 += 46 + f.name.length
  })
  view.setUint32(at0, 0x06054b50, true)
  view.setUint16(at0 + 8, files.length, true)
  view.setUint16(at0 + 10, files.length, true)
  view.setUint32(at0 + 12, centralSize, true)
  view.setUint32(at0 + 16, centralStart, true)
  return out
}
