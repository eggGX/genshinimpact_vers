const THUMB_WIDTHS = [384, 768]
export const CARD_THUMB_SIZES = 'auto, 192px'

/** Production builds keep the original and generate smaller WebP variants. */
export function getCardThumbnailSrcSet(src: string): string {
  const path = src.replace(/^\//, '').replace(/\.png$/, '.webp')
  return THUMB_WIDTHS.map(width => `/card-thumbs/${width}/${path} ${width}w`).join(', ')
}
