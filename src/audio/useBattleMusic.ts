import { useEffect, useSyncExternalStore } from 'react'
import { musicIsEnabled, musicOff, startBattleMusic, subscribeMusic, unlockBattleMusic } from './battleMusic'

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
