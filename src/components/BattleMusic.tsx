import { useEffect, useRef, useState } from 'react'
import './BattleMusic.css'

const SETTINGS_KEY = 'genshin-card-battle-music-v1'
const DEFAULT_TRACK = `${import.meta.env.BASE_URL}audio/wind-duel.mp3`
export type LocalBattleTrack = { name: string; url: string }
type MusicPreference = { enabled: boolean; volume: number }
const defaultPreference: MusicPreference = { enabled: false, volume: 35 }

function readMusicPreference(): MusicPreference {
  try {
    const value = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<MusicPreference> | null
    if (typeof value?.enabled === 'boolean' && typeof value.volume === 'number' && Number.isFinite(value.volume)) {
      return { enabled: value.enabled, volume: Math.max(0, Math.min(100, value.volume)) }
    }
  } catch { /* Browsers can disallow storage. */ }
  return defaultPreference
}

export function BattleMusic({ localTrack, onLocalTrack }: {
  localTrack: LocalBattleTrack | null
  onLocalTrack: (track: LocalBattleTrack | null) => void
}) {
  const [prefs, setPrefs] = useState(readMusicPreference)
  const [playing, setPlaying] = useState(false)
  const [message, setMessage] = useState('')
  const media = useRef<HTMLAudioElement>(null)
  const mixer = useRef<{ context: AudioContext; gain: GainNode } | null>(null)
  const track = localTrack?.url ?? DEFAULT_TRACK

  useEffect(() => {
    try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs)) } catch { /* optional */ }
  }, [prefs])

  const applyVolume = (element: HTMLAudioElement, volume: number) => {
    if (mixer.current) {
      mixer.current.gain.gain.value = volume / 100
      element.volume = 1
    } else {
      element.volume = volume / 100
    }
    element.muted = volume === 0
  }

  // Use Web Audio on browsers that clamp the media element volume (notably
  // some phones). Do not create a context until a real user gesture.
  const unlockMixer = (element: HTMLAudioElement, volume: number) => {
    if (!mixer.current && typeof AudioContext === 'function') {
      let context: AudioContext | undefined
      try {
        context = new AudioContext()
        const gain = context.createGain()
        gain.gain.value = volume / 100
        context.createMediaElementSource(element).connect(gain).connect(context.destination)
        mixer.current = { context, gain }
      } catch {
        if (context) void context.close().catch(() => {})
        // HTML audio remains the fallback.
      }
    }
    applyVolume(element, volume)
    if (mixer.current?.context.state === 'suspended') {
      void mixer.current.context.resume().catch(() => {})
    }
  }

  useEffect(() => {
    const element = media.current
    if (element) applyVolume(element, prefs.volume)
  }, [prefs.volume])

  useEffect(() => {
    const element = media.current
    if (!element || !prefs.enabled) return
    let active = true
    void element.play().catch(error => {
      if (active && error?.name !== 'AbortError') {
        setMessage(error?.name === 'NotAllowedError'
          ? '再生ボタンを押すとBGMが流れます。' : 'この音源は再生できません。')
      }
    })
    return () => {
      active = false
      element.pause()
    }
  }, [prefs.enabled, track])

  useEffect(() => {
    const element = media.current
    return () => {
      element?.pause()
      if (mixer.current) void mixer.current.context.close().catch(() => {})
      mixer.current = null
    }
  }, [])

  const toggleMusic = () => {
    const element = media.current
    if (!element) return
    setMessage('')
    if (playing) {
      element.pause()
      setPrefs(previous => ({ ...previous, enabled: false }))
      return
    }
    unlockMixer(element, prefs.volume)
    setPrefs(previous => ({ ...previous, enabled: true }))
    void element.play().catch(error => {
      if (error?.name !== 'AbortError') setMessage('この音源は再生できません。')
    })
  }

  return <details className="battle-music">
    <summary aria-label="BGM設定">♪ BGM</summary>
    <div className="battle-music-panel" role="group" aria-label="対戦BGM">
      <span className="battle-music-title">{localTrack ? localTrack.name : '風の決闘（オリジナル）'}</span>
      <div className="battle-music-controls">
        <button type="button" aria-pressed={playing} onClick={toggleMusic}>
          {playing ? 'BGMを停止' : 'BGMを再生'}
        </button>
        <button type="button" disabled={!localTrack} onClick={() => {
          setMessage('')
          onLocalTrack(null)
        }}>標準曲に戻す</button>
      </div>
      <label className="battle-music-volume">
        <span>音量：{prefs.volume}%</span>
        <input type="range" min="0" max="100" value={prefs.volume} aria-label="BGM音量"
          onChange={e => {
            const volume = Number(e.currentTarget.value)
            if (media.current && playing) unlockMixer(media.current, volume)
            setPrefs(previous => ({ ...previous, volume }))
          }} />
      </label>
      <label className="battle-music-file">
        <span>手元の音源を使う（アップロードなし）</span>
        <input type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav,.flac" aria-label="手元の音源を選ぶ"
          onChange={e => {
            const file = e.currentTarget.files?.[0]
            if (file) {
              // The browser object URL is local to this tab, never uploaded.
              setMessage('')
              onLocalTrack({ name: file.name, url: URL.createObjectURL(file) })
            }
            e.currentTarget.value = ''
          }} />
      </label>
      {message && <small role="status">{message}</small>}
    </div>
    <audio ref={media} src={track} preload="none" loop
      onPlaying={() => { setPlaying(true); setMessage('') }}
      onPause={() => setPlaying(false)}
      onEmptied={() => setPlaying(false)}
      onError={() => { setPlaying(false); setMessage('この音源は再生できません。') }} />
  </details>
}
