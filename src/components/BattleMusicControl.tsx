import { useSyncExternalStore } from 'react'
import { musicIsEnabled, musicOff, subscribeMusic, toggleBattleMusic } from '../audio/battleMusic'
import './GameSoundControl.css'

export function BattleMusicControl() {
  const enabled = useSyncExternalStore(subscribeMusic, musicIsEnabled, musicOff)
  const label = enabled ? 'BGMをオフにする' : 'BGMをオンにする'
  return <button type="button" className="game-sound-control" data-sfx="silent" aria-label={label} title={label}
    aria-pressed={enabled} onClick={toggleBattleMusic}>BGM</button>
}
