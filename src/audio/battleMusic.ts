type Player = { context: AudioContext; gain: GainNode }
const storageKey = 'seven-ex-battle-music'
const track = 'audio/prairie4-battle.m4a'
// Length of the edited 40-bar phrase, excluding AAC encoder padding.
const loopSeconds = 3067826 / 44100
const volume = .22
let player: Player | undefined
let decoded: Promise<AudioBuffer> | undefined
let enabled = false
try { enabled = typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === 'on' } catch { /* storage may be blocked */ }
const listeners = new Set<() => void>()

export const musicIsEnabled = () => enabled
export const musicOff = () => false
export const subscribeMusic = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Call only during a user gesture. No file loads until a battle needs music. */
export function unlockBattleMusic() {
  if (!enabled || !window.AudioContext) return
  try {
    if (!player) {
      const context = new AudioContext()
      const gain = context.createGain()
      gain.gain.value = 0
      gain.connect(context.destination)
      player = { context, gain }
    }
    if (player.context.state !== 'running') void player.context.resume().catch(() => {})
  } catch { /* audio unavailable; never block gameplay */ }
}

export function toggleBattleMusic() {
  enabled = !enabled
  try { window.localStorage.setItem(storageKey, enabled ? 'on' : 'off') } catch { /* session-only preference */ }
  if (enabled) unlockBattleMusic()
  listeners.forEach(listener => listener())
}

export function startBattleMusic() {
  let cancelled = false
  let loading = false
  let source: AudioBufferSourceNode | undefined
  let retryAfter = 0
  const update = async () => {
    if (cancelled || loading || !player || !enabled || document.hidden || Date.now() < retryAfter) return
    const { context, gain } = player
    if (context.state !== 'running') return
    const now = context.currentTime
    if (source) {
      gain.gain.setTargetAtTime(volume, now, .045)
      return
    }
    loading = true
    try {
      decoded ??= fetch(`${import.meta.env.BASE_URL}${track}`).then(response => {
        if (!response.ok) throw new Error('BGM could not be loaded')
        return response.arrayBuffer()
      }).then(data => context.decodeAudioData(data)).catch(error => {
        decoded = undefined
        throw error
      })
      const buffer = await decoded
      if (cancelled || !enabled || document.hidden) return
      source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopEnd = Math.min(buffer.duration, Math.round(loopSeconds * buffer.sampleRate) / buffer.sampleRate)
      source.connect(gain)
      source.start()
      gain.gain.setTargetAtTime(volume, context.currentTime, .045)
    } catch {
      retryAfter = Date.now() + 30000
    } finally {
      loading = false
    }
  }
  let watched: AudioContext | undefined
  const onState = () => { void update() }
  const watchState = () => {
    const context = player?.context
    if (context && context !== watched) {
      watched = context
      watched.addEventListener('statechange', onState)
    }
    void update()
  }
  const onGesture = (event: Event) => {
    if (!event.isTrusted) return
    unlockBattleMusic()
    watchState()
  }
  const onVisibility = () => {
    if (document.hidden && player) {
      player.gain.gain.cancelScheduledValues(player.context.currentTime)
      player.gain.gain.setValueAtTime(0, player.context.currentTime)
    } else {
      watchState()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('click', onGesture, true)
  watchState()
  return () => {
    cancelled = true
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('click', onGesture, true)
    watched?.removeEventListener('statechange', onState)
    if (source && player) {
      player.gain.gain.cancelScheduledValues(player.context.currentTime)
      player.gain.gain.setValueAtTime(0, player.context.currentTime)
      source.stop()
      source.disconnect()
    }
  }
}
