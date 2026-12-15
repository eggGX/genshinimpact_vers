import { useEffect, useSyncExternalStore } from 'react'
import { isSoundCue, playGameSound, soundIsEnabled, soundOff, subscribeSound, toggleGameSound } from '../audio/gameSound'
import './GameSoundControl.css'

/** Mount once. Most controls only need a light click; gestures that resolve
 * game actions can opt out and be sonified by the confirmed presentation. */
export function GameSoundEvents() {
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (!event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return
      const control = event.target.closest('button, a[href], [role="button"], summary')
      if (!control || control.matches(':disabled,[aria-disabled="true"]')) return
      const cue = control.getAttribute('data-sfx')
      if (cue === 'silent') return
      playGameSound(isSoundCue(cue) ? cue : control.hasAttribute('aria-pressed') ? 'select' : 'tap', 0, true)
    }
    const change = (event: Event) => {
      if (event.isTrusted && event.target instanceof Element &&
          event.target.matches('select, input[type="checkbox"], input[type="radio"]')) playGameSound('select', 0, true)
    }
    document.addEventListener('click',click,true)
    document.addEventListener('change',change,true)
    return () => { document.removeEventListener('click',click,true); document.removeEventListener('change',change,true) }
  }, [])
  return null
}

export function GameSoundControl({ dock = false }: { dock?: boolean }) {
  const enabled = useSyncExternalStore(subscribeSound,soundIsEnabled,soundOff)
  const label = enabled ? '効果音をオフにする' : '効果音をオンにする'
  return <button type="button" data-sfx="silent" className={dock ? 'game-sound-control game-sound-control--dock' : 'game-sound-control'}
    aria-label={label} title={label} aria-pressed={enabled} onClick={toggleGameSound}>
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9h4l5-4v14l-5-4H3z" />
      <path d={enabled ? 'M16 9a4 4 0 010 6m2-9a8 8 0 010 12' : 'm16 10 5 5m0-5-5 5'} />
    </svg>
    {!dock && <span>効果音</span>}
  </button>
}
