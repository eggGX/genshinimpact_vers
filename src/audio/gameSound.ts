/** Small original synthesised cues, with no audio downloads or imported recordings. */
type Tone = readonly [at: number, length: number, hz: number, endHz: number, gain: number, wave?: OscillatorType]
type Texture = readonly [at: number, length: number, hz: number, gain: number]
type Sound = { tones?: readonly Tone[]; texture?: readonly Texture[] }
const sounds = {
  tap: { tones: [[0,.075,680,430,.067,'triangle']] },
  open: { tones: [[0,.16,440,520,.06,'triangle'],[.045,.19,660,750,.054]] },
  back: { tones: [[0,.13,680,490,.064],[.044,.12,430,350,.05]] },
  select: { tones: [[0,.10,800,970,.059,'triangle']] },
  cancel: { tones: [[0,.12,370,240,.073,'triangle']] },
  confirm: { tones: [[0,.14,525,550,.068,'triangle'],[.062,.21,785,785,.065]] },
  save: { tones: [[0,.21,523,523,.085],[.059,.26,659,659,.065],[.122,.33,784,784,.069]] },
  warn: { tones: [[0,.13,290,279,.068,'triangle'],[.093,.16,246,210,.057,'triangle']] },
  enter: { tones: [[0,.28,392,392,.090,'triangle'],[.066,.29,587,587,.056],[.132,.39,784,784,.074]] },
  shuffle: { texture: [[0,.14,1640,.13],[.052,.15,1930,.10],[.126,.15,1360,.09]],tones:[[.143,.10,420,259,.055]] },
  draw: { texture: [[0,.115,1960,.16]], tones: [[.057,.09,515,410,.066,'triangle']] },
  handAdd: { texture: [[0,.105,1880,.12]],tones:[[.025,.15,610,700,.068],[.075,.20,916,916,.06]] },
  place: { texture: [[0,.15,980,.18]],tones:[[.005,.15,174,107,.19,'triangle'],[.024,.10,447,323,.054]] },
  spell: { texture: [[0,.23,2000,.105]],tones:[[.01,.19,310,552,.09,'triangle'],[.082,.22,622,932,.061]] },
  ability: { tones: [[0,.19,482,524,.09,'triangle'],[.064,.26,720,720,.073],[.129,.24,960,960,.060]] },
  burst: { texture: [[0,.20,1840,.12]],tones:[[0,.27,260,392,.13,'triangle'],[.082,.31,587,587,.10],[.141,.37,784,784,.104]] },
  reaction: { texture: [[0,.16,2560,.14]],tones:[[.023,.18,488,780,.075,'triangle'],[.086,.24,987,1110,.056]] },
  attack: { texture: [[0,.19,1820,.20]],tones:[[0,.15,223,125,.10,'triangle']] },
  damage: { texture: [[0,.16,1040,.20]],tones:[[0,.16,174,75,.23,'triangle']] },
  shield: { texture: [[0,.12,2620,.14]],tones:[[.006,.20,660,475,.15,'triangle'],[.025,.19,955,940,.051]] },
  heal: { tones: [[0,.24,523,523,.067],[.062,.25,698,698,.067],[.124,.33,880,880,.071]] },
  break: { texture: [[0,.19,2350,.16],[.075,.18,1150,.105]],tones:[[.005,.24,147,64,.14,'triangle']] },
  turn: { tones: [[0,.25,392,392,.10,'triangle'],[.07,.31,587,587,.079],[.14,.38,784,784,.081]] },
  opponentTurn: { tones: [[0,.26,329,329,.072],[.09,.32,262,262,.078,'triangle']] },
  win: { tones: [[0,.31,523,523,.11,'triangle'],[.113,.28,659,659,.084],[.224,.40,784,784,.089],[.34,.58,1047,1047,.102],[.34,.50,659,659,.053]] },
  loss: { tones: [[0,.33,392,392,.086,'triangle'],[.13,.34,311,311,.072],[.26,.62,262,252,.086,'triangle']] },
} as const satisfies Record<string, Sound>

export type GameSound = keyof typeof sounds
const storageKey = 'seven-ex-sound-effects'
let enabled = false
try { enabled = typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === 'on' } catch { /* storage may be blocked */ }

let context: AudioContext | null = null
let output: GainNode | null = null
let noise: AudioBuffer | null = null
const subscribers = new Set<() => void>()
const playedAt = new Map<GameSound, number>()
const MAX_LEVEL = .32

export const soundIsEnabled = () => enabled
export const soundOff = () => false
export const subscribeSound = (listener: () => void) => { subscribers.add(listener); return () => { subscribers.delete(listener) } }
export const isSoundCue = (value: unknown): value is GameSound =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(sounds,value)

function warmUpSound() {
  if (!enabled || typeof window === 'undefined' || !window.AudioContext) return
  if (!context) {
    context = new AudioContext()
    output = context.createGain()
    output.gain.value = MAX_LEVEL
    const compressor = context.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.knee.value = 16
    compressor.ratio.value = 6
    output.connect(compressor)
    compressor.connect(context.destination)
  }
  if (context.state !== 'running') void context.resume().catch(() => {})
}

export function toggleGameSound() {
  enabled = !enabled
  try { window.localStorage.setItem(storageKey, enabled ? 'on' : 'off') } catch { /* audio still works for this session */ }
  if (output && context) {
    // Mute active tails immediately; restore without a click on unmute.
    output.gain.cancelScheduledValues(context.currentTime)
    output.gain.setTargetAtTime(enabled ? MAX_LEVEL : 0, context.currentTime, .012)
  }
  subscribers.forEach(listener => listener())
  if (enabled) playGameSound('confirm', 0, true)
}

function envelope(ctx: AudioContext, bus: AudioNode, at: number, length: number, gain: number) {
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(.0001, at)
  amp.gain.exponentialRampToValueAtTime(gain, at + Math.min(.012, length * .2))
  amp.gain.exponentialRampToValueAtTime(.0001, at + length)
  amp.connect(bus)
  return amp
}

export function playGameSound(cue: GameSound, delay = 0, fromGesture = false) {
  if (!enabled || typeof document === 'undefined' || document.hidden) return
  try {
    // Browser autoplay policy: create/resume only from a real interaction.
    if (fromGesture) warmUpSound()
    const ctx = context
    const bus = output
    if (!ctx || !bus || (!fromGesture && ctx.state !== 'running')) return
    const now = performance.now()
    if (now - (playedAt.get(cue) ?? -Infinity) < (cue === 'tap' ? 80 : 105)) return
    playedAt.set(cue, now)
    const start = ctx.currentTime + .012 + delay
    const shape: Sound = sounds[cue]
    for (const [at,len,hz,endHz,gain,wave='sine'] of shape.tones ?? []) {
      const time = start + at
      const osc = ctx.createOscillator()
      osc.type = wave
      osc.frequency.setValueAtTime(hz,time)
      osc.frequency.exponentialRampToValueAtTime(endHz,time + len)
      const amp = envelope(ctx,bus,time,len,gain)
      osc.connect(amp)
      osc.onended = () => { osc.disconnect(); amp.disconnect() }
      osc.start(time)
      osc.stop(time+len+.008)
    }
    for (const [at,len,hz,gain] of shape.texture ?? []) {
      if (!noise) {
        noise = ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.5),ctx.sampleRate)
        const data = noise.getChannelData(0)
        for (let i=0;i<data.length;i++) data[i] = Math.random()*2 - 1
      }
      const time = start + at
      const player = ctx.createBufferSource()
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = hz
      filter.Q.value = .75
      player.buffer = noise
      const amp = envelope(ctx,bus,time,len,gain)
      player.connect(filter); filter.connect(amp)
      player.onended = () => { player.disconnect(); filter.disconnect(); amp.disconnect() }
      player.start(time, Math.random()*.22)
      player.stop(time+len+.006)
    }
  } catch {
    // Audio failure must never interrupt UI or match actions.
  }
}
