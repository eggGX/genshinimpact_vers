import { mkdir, readdir, stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))
const outDir = fileURLToPath(new URL('../dist/card-thumbs/', import.meta.url))
const widths = [384, 768] // Keep in sync with src/data/cardThumbnail.ts.

const artFiles = (await readdir(join(publicDir, 'card-art')))
  .filter(name => name.endsWith('.webp'))
  .map(name => join('card-art', name))
const frameFiles = (await readdir(join(publicDir, 'card-frames'), { recursive: true }))
  .filter(name => name.endsWith('.png'))
  .map(name => join('card-frames', name))

const jobs = [...artFiles, ...frameFiles].flatMap(path => widths.map(width => ({ path, width })))
let cursor = 0
let saved = 0
await Promise.all(Array.from({ length: 4 }, async () => {
  while (cursor < jobs.length) {
    const { path, width } = jobs[cursor++]
    const original = join(publicDir, path)
    const isFrame = path.endsWith('.png')
    const output = join(outDir, String(width), path.replace(/\.png$/, '.webp'))
    await mkdir(dirname(output), { recursive: true })
    // Preserve the existing art crop and the alpha of the decorative frames.
    const { size, width: actualWidth } = await sharp(original)
      .resize({ width })
      .webp(isFrame ? { lossless: true, effort: 4 } : { quality: 90, effort: 4 })
      .toFile(output)
    if (actualWidth !== width) throw new Error(`Unexpected thumbnail width: ${relative(outDir, output)}`)
    saved += (await stat(original)).size - size
  }
}))
console.log(`Generated ${jobs.length} responsive card thumbnails (${Math.round(saved / 1024)} KiB smaller than equivalent original requests in total).`)
