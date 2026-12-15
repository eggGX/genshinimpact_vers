import { useEffect, useSyncExternalStore } from 'react'
import { musicIsEnabled, musicOff, startBattleMusic, subscribeMusic, toggleBattleMusic, unlockBattleMusic } from '../audio/battleMusic'
import './GameSoundControl.css'

export function useBattleMusic(active: boolean, preparing: boolean) {
  const enabled = useSyncExternalStore(subscribeMusic, musicIsEnabled, musicOff)
  useEffect(() => {
    if (active && enabled) return startBattleMusic()
  }, [active, enabled])
  useEffect(() => {
    if (!preparing || !enabled || active) return
    const listener = (event: Event) => { if (event.isTrusted) unlockBattleMusic() }
    window.addEventListener('click', listener, true)
    return () => window.removeEventListener('click', listener, true)
  }, [preparing, enabled, active])
}

export function BattleMusicControl() {
  const enabled = useSyncExternalStore(subscribeMusic, musicIsEnabled, musicOff)
  const label = enabled ? 'BGMをオフにする' : 'BGMをオンにする'
  return <button type="button" className="game-sound-control" data-sfx="silent" aria-label={label} title={label}
    aria-pressed={enabled} onClick={toggleBattleMusic}>BGM</button>
}
