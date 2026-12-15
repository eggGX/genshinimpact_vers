import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const library = read('src/components/CardLibrary.tsx')
const art = read('src/components/CardArtwork.tsx')
const css = read('src/components/CardLibrary.css')
const face = read('src/components/CardFace.tsx')
const tile = read('src/components/CardTile.tsx')
const tileCss = read('src/components/CardTile.css')

test('catalogue initially mounts a limited number of cards and loads more near the viewport', () => {
  assert.match(library, /const INITIAL_CARDS = 32/)
  assert.match(library, /const MORE_CARDS = 24/)
  assert.match(library, /cards\.slice\(0, count\)\.map/)
  assert.match(library, /new IntersectionObserver\(/)
  assert.match(library, /rootMargin: '600px 0px'/)
  assert.match(library, /さらに表示/)
})

test('catalogue filters reset incremental grid but detail navigation remains over all matching cards', () => {
  assert.match(library, /useMemo\(\(\) => filterCards\(ALL_CARDS/)
  assert.match(library, /const selectedIndex = visible\.findIndex/)
  assert.match(library, /const neighbor = visible\[selectedIndex \+ offset\]/)
  assert.match(library, /<LibraryGrid key=\{/)
  assert.match(library, /cards=\{visible\} selectedId=\{selectedId\}/)
})

test('card images decode asynchronously and offscreen catalogue entries avoid rendering work', () => {
  assert.match(art, /loading=\{priority \? ["']eager["'] : ["']lazy["']\}/)
  assert.match(art, /decoding=["']async["']/)
  assert.match(css, /content-visibility:\s*auto/)
  assert.match(tileCss, /aspect-ratio:\s*3\s*\/\s*4/)
})


test('catalogue and detail share an unobstructed face with an accessible name', () => {
  const detail = read('src/components/CardDetail.tsx')
  assert.match(library, /<CardTile card=\{card\} \/>/)
  assert.match(tile, /<CardFace card=\{card\} \/>/)
  assert.match(detail, /<CardFace card=\{card\} fullSize \/>/)
  assert.match(face, /className="card-face-accessible-name">\{card.name\}/)
  assert.doesNotMatch(face, /className="card-face-name"/)
  assert.match(read('src/components/CardFace.css'), /\.card-face-accessible-name\s*\{[^}]*clip-path:\s*inset\(50%\)/)
})

test('catalogue, deck builder and mulligan share the external two-line name caption', () => {
  const builder = read('src/components/DeckBuilder.tsx')
  const app = read('src/App.tsx')
  assert.match(builder, /<CardTile card=\{card\} \/>/)
  assert.equal((app.match(/<CardTile card=\{card\} \/>/g) ?? []).length, 3)
  assert.match(tile, /<CardFace card=\{card\} \/>\s*<span className="card-tile-caption"[^>]*>\{card.name\}<\/span>/)
  assert.match(tileCss, /\.card-tile-caption\s*\{[^}]*-webkit-line-clamp:\s*2/)
  assert.doesNotMatch(face, /card-tile-caption/)
  assert.doesNotMatch(read('src/App.css'), /\.mulligan-card \.card-artwork/)
})

test('small artwork and frames use responsive thumbnails with an original-image fallback', () => {
  const frame = read('src/components/CardRarityFrame.tsx')
  const thumbnails = read('src/data/cardThumbnail.ts')
  assert.match(thumbnails, /THUMB_WIDTHS = \[384, 768\]/)
  assert.match(thumbnails, /CARD_THUMB_EAGER_SIZES = '192px'/)
  assert.match(thumbnails, /auto, \$\{CARD_THUMB_EAGER_SIZES\}/)
  for (const component of [art, frame]) {
    assert.match(component, /import\.meta\.env\.PROD && !fullSize/)
    assert.match(component, /srcSet=\{useThumbnail \? getCardThumbnailSrcSet/)
    assert.match(component, /onError=\{.*setFailedThumbnail/)
  }
  assert.match(face, /<CardArtwork fullSize=\{fullSize\}/)
  assert.match(face, /<CardRarityFrame fullSize=\{fullSize\}/)
  assert.match(read('package.json'), /node scripts\/build-card-thumbnails\.mjs/)
})
