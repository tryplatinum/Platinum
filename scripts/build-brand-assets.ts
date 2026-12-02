// Builds the logo files the app serves from the one master image in
// design/brand/. Run with `npm run build:brand` after the master changes.
//
// The artwork is only cropped and resized, never redrawn or traced, and the
// porcelain background stays as supplied. The one exception is the light logo
// for the dark theme (`logo-light-*.webp`): the same crop with the background
// made transparent and the ink turned porcelain, so in the dark it does not sit
// on a light tile. It is made from the master's own pixels: how dark a pixel is
// becomes how opaque it is. The crop boxes below were
// measured from the 2048 × 682 master: the visible mark spans x 367–1678,
// y 245–491, and the symbol ends at x 762. Each crop keeps 25% of the symbol's
// height (62 px) as clear space, as the brand guide asks.

import { mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const MASTER = 'design/brand/platinum-master-logo.png'
const OUT = 'public/brand'
const MASTER_SIZE = { width: 2048, height: 682 }
const MAX_LOGO_BYTES = 40 * 1024

/** Symbol and wordmark with clear space. 1436 × 371, about 3.87:1. */
const FULL = { left: 305, top: 183, width: 1436, height: 371 }
/** The two-layer symbol alone, centred in a square. The wordmark starts 40 px to its right, so the margin is 36 px; the layout adds the rest of the clear space. */
const SYMBOL = { left: 331, top: 134, width: 468, height: 468 }
/** The four-point star inside the symbol's upper layer, on the navy around it. */
const SPARK = { left: 620, top: 267, width: 100, height: 100 }

async function write(name: string, crop: typeof FULL, width: number, limit?: number): Promise<void> {
  const file = path.join(OUT, name)
  const image = sharp(MASTER).extract(crop).resize({ width, kernel: 'lanczos3' })
  await (name.endsWith('.webp') ? image.webp({ quality: 92, smartSubsample: true }) : image.png({ compressionLevel: 9 })).toFile(file)
  const { size } = await stat(file)
  const height = Math.round((width * crop.height) / crop.width)
  console.log(`${file}  ${width} × ${height}  ${(size / 1024).toFixed(1)} KB`)
  if (limit && size > limit) throw new Error(`${file} is over ${limit / 1024} KB`)
}

/** Porcelain, the dark theme's heading colour. */
const LIGHT_INK = { r: 249, g: 248, b: 246 }

/** The logo for a dark surface: transparent where the master is porcelain, porcelain where it is navy, and in between for the silver layer. */
async function writeLight(name: string, crop: typeof FULL, width: number, limit: number): Promise<void> {
  const file = path.join(OUT, name)
  const { data, info } = await sharp(MASTER).extract(crop).resize({ width, kernel: 'lanczos3' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  let paper = 0
  let ink = 255
  for (const v of data) {
    if (v > paper) paper = v
    if (v < ink) ink = v
  }
  // The background is a little under pure white and has grain: anything within 6 levels of it is clear.
  const top = paper - 6
  const out = Buffer.alloc(info.width * info.height * 4)
  for (let i = 0; i < info.width * info.height; i++) {
    const alpha = Math.max(0, Math.min(1, (top - data[i]) / (top - ink)))
    out[i * 4] = LIGHT_INK.r
    out[i * 4 + 1] = LIGHT_INK.g
    out[i * 4 + 2] = LIGHT_INK.b
    out[i * 4 + 3] = Math.round(alpha * 255)
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 92, alphaQuality: 100 }).toFile(file)
  const { size } = await stat(file)
  console.log(`${file}  ${info.width} × ${info.height}  ${(size / 1024).toFixed(1)} KB`)
  if (size > limit) throw new Error(`${file} is over ${limit / 1024} KB`)
}

const meta = await sharp(MASTER).metadata()
if (meta.width !== MASTER_SIZE.width || meta.height !== MASTER_SIZE.height) {
  throw new Error(`The master is ${meta.width} × ${meta.height}, not ${MASTER_SIZE.width} × ${MASTER_SIZE.height}. Measure the crop boxes again before building.`)
}

await mkdir(OUT, { recursive: true })
await write('logo-480.webp', FULL, 480, MAX_LOGO_BYTES)
await write('logo-240.webp', FULL, 240, MAX_LOGO_BYTES)
await writeLight('logo-light-480.webp', FULL, 480, MAX_LOGO_BYTES)
await writeLight('logo-light-240.webp', FULL, 240, MAX_LOGO_BYTES)
await write('symbol-192.webp', SYMBOL, 192)
await write('spark-64.webp', SPARK, 64)
await write('favicon.png', SYMBOL, 64)
