import { useState } from 'react'
import type { CSSProperties } from 'react'
import type { ElementType } from '../game/types'
import { getElementVisual } from '../data/elementIcons'
import './ElementIcon.css'

interface Props {
  element: ElementType
  size?: 'xs' | 'sm' | 'md' | 'lg'
  withLabel?: boolean
  className?: string
}

/** Common elemental UI asset. Missing/unregistered images have an accessible fallback. */
export function ElementIcon({ element, size = 'sm', withLabel = false, className = '' }: Props) {
  const visual = getElementVisual(element)
  const [failedImage, setFailedImage] = useState<string | null>(null)
  const showImage = failedImage !== visual.image
  return <span
    className={['element-icon', `element-icon--${size}`, `element-icon--${element}`, className]
      .filter(Boolean).join(' ')}
    style={{ '--element-color': visual.color } as CSSProperties}
    title={visual.label}
    aria-label={visual.label}
  >
    <span className={showImage ? 'element-icon-emblem element-icon-emblem--image' : 'element-icon-emblem'} aria-hidden="true">
      {showImage
        ? <img src={`${import.meta.env.BASE_URL}${visual.image.slice(1)}`} alt="" draggable={false}
            onError={() => setFailedImage(visual.image)} />
        : <span className="element-icon-symbol">{visual.symbol}</span>}
    </span>
    {withLabel && <span className="element-icon-label">{visual.label}</span>}
  </span>
}
