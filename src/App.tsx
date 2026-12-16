
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import {
  attackFollower,
  attackLeader,
  canFollowerAttack,
  canPlayCard,
  canUseAbility,
  confirmMulligan,
  createInitialGameState,
  endTurn,
  getCard,
  needsPlayTarget,
  needsFriendlyPlayTarget,
  needsAbilityTarget,
  needsFriendlyAbilityTarget,
  activateAbility,
  playCard,
} from './game/engine'
import type { ElementType, Follower, GameState, Player } from './game/types'
import { beginPresentation, captureFrame, compactPresentationFrames, destroyedFollowerIds, isAbilityCue, withoutPresentation, type PresentationFrame } from './game/presentation'
import type { AbilityKind } from './game/engine'
import { nextCpuAction, type CpuAction } from './game/cpuOpponent'
import './App.css'
import { playGameSound } from './audio/gameSound'
import { useBattleMusic } from './audio/useBattleMusic'
import { RulesHelp } from './components/RulesHelp'
import { BattleMusicControl } from './components/BattleMusicControl'
import { GameSoundControl } from './components/GameSoundControl'
import { GameEntrance, type EntranceDestination } from './components/GameEntrance'
import { CardArtwork } from './components/CardArtwork'
import { CardPreviewArtwork } from './components/CardPreviewArtwork'
import { CardRarityFrame } from './components/CardRarityFrame'
import { CardFace } from './components/CardFace'
import { CardTile } from './components/CardTile'
import { BattleCardTooltip } from './components/BattleCardTooltip'
import { ElementIcon } from './components/ElementIcon'
import { CrestIcons } from './components/CrestIcons'
import { SavedDeckPicker } from './components/SavedDeckPicker'
import { getAbilityCostLabel } from './data/cardAbilityText'
import { loadSavedDecks, persistSavedDecks, type SavedDeck } from './data/savedDecks'
import { createStarterDeck, validateDeck, type DeckDefinition } from './data/deckRules'
import { isGuarded } from './game/neutralRules'
import { archonIgnoreGuard } from './game/archonRules'
import type { OnlineMatchView, OnlinePlayerView, OnlinePresentationEvent, OnlinePresentationSnapshot } from './online/matchClient'
import type { OnlineAction } from '../server/src/matchActions'

/** Heavy screens and PixiJS load only when actually displayed. */
const CardLibrary = lazy(() => import('./components/CardLibrary').then(module => ({ default: module.CardLibrary })))
const DeckBuilder = lazy(() => import('./components/DeckBuilder').then(module => ({ default: module.DeckBuilder })))
const DeckReviewDialog = lazy(() => import('./components/DeckReviewDialog').then(module => ({ default: module.DeckReviewDialog })))
const DeckManager = lazy(() => import('./components/DeckManager').then(module => ({ default: module.DeckManager })))
const FriendRoomLobby = lazy(() => import('./components/FriendRoomLobby').then(module => ({ default: module.FriendRoomLobby })))
const PixiBattleOverlay = lazy(() => import('./pixi/PixiBattleOverlay').then(module => ({ default: module.PixiBattleOverlay })))


type BattleHistoryEvent = {
  id: string
  turn: number
  actorId: string
  title: string
  playedCardId?: string
  before: GameState
  after: GameState
  frames: PresentationFrame[]
}

type HistoryCardEntry = { id: string; cardId: string; ownerId: string; turn: number }

function historyDestroyedCards(event: BattleHistoryEvent): HistoryCardEntry[] {
  const steps = [event.before, ...event.frames.map(frame => frame.state), event.after]
  const seen = new Set<string>()
  const result: HistoryCardEntry[] = []
  for (let i=1;i<steps.length;i++) {
    const before=steps[i-1], after=steps[i]
    for (const player of before.players) {
      const next = after.players.find(p=>p.id===player.id)
      if (!next) continue
      const destroyed = destroyedFollowerIds(player, next)
      const remainingAmulets = new Set((next.amulets ?? []).map(a => a.instanceId))
      const removed = [
        ...player.field.filter(f => destroyed.has(f.instanceId)),
        ...(player.amulets ?? []).filter(a => !remainingAmulets.has(a.instanceId)),
      ]
      for (const piece of removed) {
        if (seen.has(piece.instanceId)) continue
        seen.add(piece.instanceId)
        result.push({id:event.id+'-'+piece.instanceId,cardId:piece.cardId,ownerId:player.id,turn:event.turn})
      }
    }
  }
  return result
}

type DrawFlight = {
  beforeHand: string[]
  beforeDeckSize: number
  addedSlot?: number
  overflow?: boolean
  overflowLabelCount?: number
  id: number
  cardId?: string
  isSelf: boolean
  x: number
  y: number
  dx: number
  dy: number
  midX: number
  midY: number
  delay: number
}

/** Delay only hand presentation; engine state remains fully committed. */
function unrevealedDrawPositions(
  visibleHand: readonly string[], visibleDeckSize: number,
  beforeHand: readonly string[], beforeDeckSize: number, drawCount: number,
): Set<number> {
  const unrevealed = Math.min(drawCount,Math.max(0,beforeDeckSize-visibleDeckSize))
  if (!unrevealed) return new Set()
  const oldCounts = new Map<string,number>()
  beforeHand.forEach(id=>oldCounts.set(id,(oldCounts.get(id)??0)+1))
  const added: number[] = []
  visibleHand.forEach((id,index)=>{
    const count=oldCounts.get(id)??0
    if(count>0)oldCounts.set(id,count-1)
    else added.push(index)
  })
  // Drawing an identical replacement after consuming another copy can leave
  // the multiset unchanged; in this case the rules append the drawn card.
  if (!added.length && visibleHand.length >= beforeHand.length)
    return new Set(visibleHand.map((_,index)=>index).slice(-unrevealed))
  return new Set(added.slice(0,unrevealed))
}

type BattleNotice = {
  key: string
  cardId: string
  actorId: string
  abilityKind?: AbilityKind
}
type HitElement = Exclude<ElementType, 'none'>

/** Infer the visual source from public attack/ability metadata and captured board state.
 * This is presentation-only: an unknown/physical hit gets no elemental particles.
 */
function hitElementForPlayback(
  frames: PresentationFrame[], index: number, affectedPlayerId: string,
  attackerId?: string, abilityCardId?: string,
): HitElement | null {
  if (index <= 0) return null
  const start = frames[0].state
  const actor = start.players.find(p => p.id === start.currentPlayerId)
  const label = frames[index].label
  const elementNames: Array<[string, HitElement]> = [
    ['炎', 'pyro'], ['水', 'hydro'], ['氷', 'cryo'], ['雷', 'electro'],
    ['風', 'anemo'], ['岩', 'geo'], ['草', 'dendro'],
  ]
  // Explicit elemental hit labels (and burning ticks) take priority.
  const named = elementNames.find(([name]) =>
    label.includes(`${name}元素`) || label.includes(`${name}ダメージ`) ||
    (name === '炎' && label.includes('燃焼ダメージ')))
  if (named) return named[1]
  if (actor && /攻撃/.test(frames[0].label)) {
    const source = attackerId
      ? actor.field.find(f => f.instanceId === attackerId)
      : actor.field.find(f => frames[0].label.includes(`${getCard(f.cardId)?.name ?? f.cardId}が`))
    if (!source) return null
    const opponent = start.players.find(p => p.id !== actor.id)
    const other = opponent?.field.find(f => {
      const card = getCard(f.cardId)
      return frames[0].label.includes(`${card?.name ?? f.cardId}を攻撃`)
    })
    const hitter = affectedPlayerId === actor.id ? other : source
    if (!hitter) return null
    const infused = hitter.keywords.find(k => k.startsWith('normal_attack_'))?.slice(14) as ElementType | undefined
    const element = infused ?? getCard(hitter.cardId)?.normalAttackElement ?? 'none'
    return element !== 'none' ? element : null
  }
  if (actor && affectedPlayerId !== actor.id && abilityCardId) {
    const element = getCard(abilityCardId)?.element ?? 'none'
    return element !== 'none' ? element : null
  }
  return null
}

type BothDecks = [DeckDefinition, DeckDefinition]
const STORAGE_KEY = 'genshin-decks-v1'

function loadDecks(): BothDecks {
  const defaults: BothDecks = [
    createStarterDeck(['pyro', 'hydro', 'cryo']),
    createStarterDeck(['electro', 'anemo', 'dendro']),
  ]
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (!saved) return defaults
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed) || parsed.length !== 2) return defaults
    const normalize = (value: unknown, fallback: DeckDefinition): DeckDefinition => {
      if (!value || typeof value !== 'object') return fallback
      const input = value as Partial<DeckDefinition>
      if (!Array.isArray(input.cards) || !Array.isArray(input.elements) ||
          !input.cards.every(id => typeof id === 'string') ||
          !input.elements.every(id => typeof id === 'string')) return fallback
      // Preserve incomplete drafts for editing; rejected decks cannot start a game.
      return { cards: input.cards, elements: input.elements }
    }
    return [normalize(parsed[0], defaults[0]), normalize(parsed[1], defaults[1])]
  } catch {
    return defaults
  }
}

/** Convert one public server projection to the shared battle UI's player shape.
 * Placeholder IDs preserve counts only; private opponent cards are never exposed.
 */
function projectOnlinePlayer(p: OnlinePlayerView, isSelf: boolean): Player {
  return {
    ...p,
    deck: Array<string>(p.deckCount).fill('hidden'),
    hand: isSelf ? (p.hand ?? []) : Array<string>(p.handCount).fill('hidden'),
    field: p.field.map(f => ({
      ...f,
      aura: f.aura ?? [],
      shield: f.shield ?? { normal: 0, crystallize: 0 },
    })),
    amulets: p.amulets ?? [],
    crests: p.crests ?? [],
    leaderAura: p.leaderAura ?? [],
    leaderShield: p.leaderShield ?? { normal: 0, crystallize: 0 },
    graveyard: p.graveyard,
  }
}

function projectOnlineSnapshot(snapshot: OnlinePresentationSnapshot, seat: 0 | 1): GameState {
  return {
    turn: snapshot.turn,
    phase: snapshot.phase,
    currentPlayerId: snapshot.currentPlayerId,
    winnerId: snapshot.winnerId,
    players: [
      projectOnlinePlayer(snapshot.players[0], seat === 0),
      projectOnlinePlayer(snapshot.players[1], seat === 1),
    ],
  }
}


/** Older room servers can still send pre-announcement traces. Provide a cue
 * from the public play/ability metadata without exposing hidden information. */
function onlinePlaybackFrames(event: OnlinePresentationEvent, seat: 0 | 1): PresentationFrame[] {
  const frames: PresentationFrame[] = event.frames.map(frame => ({
    label: frame.label,
    state: projectOnlineSnapshot(frame.state, seat),
    ...(frame.triggerSourceId ? { triggerSourceId: frame.triggerSourceId } : {}),
    ...(frame.handAddition ? { handAddition: frame.handAddition } : {}),
  }))
  if (frames.length < 2 || frames.some(isAbilityCue)) return frames
  const before = frames[0].state
  const card = getCard(event.playedCardId ?? event.abilityCardId ?? '')
  if (card) {
    const fanfare = card.type === 'follower' && card.description?.includes('【ファンファーレ】')
    const kind = event.abilityKind === 'skill' ? '元素スキル'
      : event.abilityKind === 'burst' ? '元素爆発'
      : card.type === 'spell' ? 'スペル効果' : fanfare ? 'ファンファーレ' : null
    if (kind) {
      // A legacy trace can combine placement and the Fanfare. Show only the
      // public newly placed follower before the effect, not its result.
      const owner = before.players.find(p => p.id === event.actorId)
      const newFollower = fanfare && owner ? frames.slice(1).flatMap(frame =>
        frame.state.players.find(p => p.id === owner.id)?.field ?? [],
      ).find(f => f.cardId === card.id && !owner.field.some(old => old.instanceId === f.instanceId)) : undefined
      const presented = newFollower && owner ? {
        ...before,
        players: before.players.map(p => {
          if (p.id !== owner.id) return p
          const slot = p.hand.indexOf(card.id)
          return { ...p, pp: p.pp - card.cost,
            hand: slot >= 0 ? p.hand.filter((_, i) => i !== slot) : p.hand.slice(0, -1),
            field: [...p.field, { ...newFollower, attack: card.attack ?? 0,
              health: card.health ?? 1, maxHealth: card.health ?? 1 }] }
        }) as [Player, Player],
      } : before
      const abilitySource = event.abilityKind
        ? owner?.field.find(f => f.cardId === card.id)?.instanceId : undefined
      frames.splice(1, 0, { label: `【発動】${card.name}：${kind}`, state: presented,
        triggerSourceId: newFollower?.instanceId ?? abilitySource })
    }
  } else {
    return frames.flatMap((frame, index) => index > 0 &&
      /ラストワード|ターン終了時効果|ターン開始時効果|攻撃時能力/.test(frame.label)
      ? [{ label: `【発動】${frame.label.split('：')[0]}`,
          state: frames[index - 1].state, triggerSourceId: frame.triggerSourceId }, frame]
      : [frame])
  }
  return frames
}

function getDrawSnapshot(state: GameState) {
  return state.players.map(player => ({
    id: player.id, deckSize: player.deck.length, hand: [...player.hand], phase: state.phase,
    overflowDrawCount: player.overflowDrawCount ?? 0,
  }))
}

type MulliganReveal = {
  playerName: string
  originalHand: string[]
  hand: string[]
  replacedIndices: number[]
}

/** Keep the original four card positions during the exchange animation. */
function MulliganSwapCards({ reveal }: { reveal: MulliganReveal }) {
  const replaced = new Set(reveal.replacedIndices)
  const replacementCards = reveal.hand.slice(reveal.originalHand.length - replaced.size)
  let replacementIndex = 0
  const slots = reveal.originalHand.map((oldId, index) => ({
    index, oldId,
    swapped: replaced.has(index),
    newId: replaced.has(index) ? replacementCards[replacementIndex++] : oldId,
  }))
  return <div className="mulligan-cards mulligan-result-cards">
    {slots.map(({ index, oldId, newId, swapped }) => {
      const oldCard = getCard(oldId)
      const newCard = getCard(newId)
      if (!oldCard || !newCard) return null
      const renderCard = (card: NonNullable<typeof oldCard>, role: 'out' | 'in' | 'keep') =>
        <div className={['mulligan-card', 'mulligan-result-card',
          `card-element--${card.element}`, `card-rarity--${card.rarity}`,
          `mulligan-swap--${role}`].join(' ')}>
          <CardTile card={card} />
        </div>
      return <div key={index} className="mulligan-swap-slot">
        {swapped ? <>
          {renderCard(oldCard, 'out')}
          {renderCard(newCard, 'in')}
        </> : renderCard(oldCard, 'keep')}
      </div>
    })}
  </div>
}

function App({ online }: { online?: {
  match: OnlineMatchView
  pending: boolean
  onAction: (action: OnlineAction) => void
  onMulligan: (indices: number[]) => void
  onLeave: () => void
} } = {}) {
  const [showCardLibrary, setShowCardLibrary] = useState(false)
  const battleScreenRef = useRef<HTMLDivElement>(null)
  const [battleFullscreen, setBattleFullscreen] = useState(false)
  useEffect(() => {
    const sync = () => {
      const active = document.fullscreenElement
      setBattleFullscreen(active !== null && (active === document.documentElement || document.fullscreenElement === battleScreenRef.current))
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggleBattleFullscreen = async () => {
    try {
      if (document.fullscreenElement === battleScreenRef.current || document.fullscreenElement === document.documentElement) {
        await document.exitFullscreen()
      } else if (battleScreenRef.current) {
        await battleScreenRef.current.requestFullscreen()
      }
    } catch {
      // Unsupported or denied by browser: keep the ordinary responsive layout.
    }
  }
  const [entrancePage, setEntrancePage] = useState<'title' | EntranceDestination>('title')
  const showFriendLobby = entrancePage === 'friend'
  const showDeckManager = entrancePage === 'decks' || entrancePage === 'register'
  const returnHome = () => setEntrancePage('home')
  const returnToBattleMenu = () => setEntrancePage('battle-menu')
  const returnToCardMenu = () => setEntrancePage('card-menu')
  const [savedDecks, setSavedDecks] = useState<SavedDeck[]>(loadSavedDecks)
  const [decks, setDecks] = useState<BothDecks>(loadDecks)
  const [editingPlayer, setEditingPlayer] = useState<0 | 1 | null>(null)
  const [reviewingPlayer, setReviewingPlayer] = useState<0 | 1 | null>(null)
  const [matchStarted, setMatchStarted] = useState(false)
  const [playback, setPlayback] = useState<{ frames: PresentationFrame[], index: number, playedCard?: BattleNotice, attackerId?: string, attackTargetId?: string } | null>(null)
  const [playedCardNotice, setPlayedCardNotice] = useState<BattleNotice | null>(null)
  const [drawFlights, setDrawFlights] = useState<DrawFlight[]>([])
  const [enteringPieces, setEnteringPieces] = useState<Set<string>>(new Set())
  const previousBoardPieces = useRef<Map<string, Set<string>> | null>(null)
  const animatedBoardPieces = useRef<Set<string>>(new Set())
  const boardEntranceTimers = useRef<ReturnType<typeof setTimeout>[]>([])

  const drawFlightSerial = useRef(0)
  const drawFlightTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  const previousDrawTurn = useRef<string | null>(null)
  const pendingTurnDrawFlights = useRef<Array<{ flights: DrawFlight[]; isSelf: boolean; turnKey: string }>>([])
  const previousDrawState = useRef<ReturnType<typeof getDrawSnapshot> | null>(null)
  const animatedDrawTransitions = useRef<Set<string>>(new Set())
  const presentedHandAdditions = useRef(new WeakSet<PresentationFrame>())
  const activeHandFrame = playback?.frames[playback.index]


  const [playbackDelay, setPlaybackDelay] = useState<450 | 900 | 1500>(900)
  const playbackLock = useRef(false)
  const cpuTurnActions = useRef(0)
  const cpuLastTurn = useRef<string | null>(null)
  const [turnAnnouncement, setTurnAnnouncement] = useState<{ id: string; own: boolean; playerName: string } | null>(null)
  const [mulliganReveal, setMulliganReveal] = useState<MulliganReveal | null>(null)
  const onlineMulliganDraft = useRef<{ originalHand: string[]; replacedIndices: number[] } | null>(null)
  const lastAnnouncedTurn = useRef<string | null>(null)
  const completedTurnAnnouncement = useRef<string | null>(null)
  const lastOnlineRevision = useRef<number | null>(null)
  const onlinePlaybackQueue = useRef<OnlinePresentationEvent[]>([])

  // Each successful play briefly reveals the public card to both seats.
  // The notice is independent of combat playback speed and does not block input.
  useEffect(() => {
    if (!playback?.playedCard) return
    setPlayedCardNotice(playback.playedCard)
    if (!showCardLibrary && !playback.playedCard.abilityKind && getCard(playback.playedCard.cardId)?.type === 'spell') {
      playGameSound('spell')
    }
  }, [playback?.playedCard?.key])
  useEffect(() => {
    if (!playedCardNotice) return
    const timer = window.setTimeout(() => setPlayedCardNotice(null), 2800)
    return () => window.clearTimeout(timer)
  }, [playedCardNotice?.key])

  useEffect(() => {
    if (!playback) return
    // Pause on the first frame of the next turn. All previous turn-end and
    // Last Word frames have already played; now finish the banner, then draw.
    const currentFrame = playback.frames[playback.index]
    if (drawFlights.length > 0) return
    const priorFrame = playback.frames[playback.index - 1]
    const atTurnBoundary = Boolean(priorFrame &&
      (currentFrame.state.turn !== priorFrame.state.turn ||
       currentFrame.state.currentPlayerId !== priorFrame.state.currentPlayerId))
    const shownTurnKey = `${currentFrame.state.turn}:${currentFrame.state.currentPlayerId}`
    if (atTurnBoundary && (
      turnAnnouncement?.id === shownTurnKey ||
      pendingTurnDrawFlights.current.some(entry => entry.turnKey === shownTurnKey) ||
      drawFlights.length > 0
    )) return
    const timer = window.setTimeout(() => {
      setPlayback(previous => {
        if (!previous) return null
        if (previous.index + 1 >= previous.frames.length) {
          const nextEvent = online ? onlinePlaybackQueue.current.shift() : undefined
          if (nextEvent && online) {
            return {
              frames: onlinePlaybackFrames(nextEvent, online.match.seat),
              index: 0,
              ...((nextEvent.playedCardId || nextEvent.abilityCardId) ? { playedCard: {
                key: `online-${nextEvent.revision}`,
                cardId: nextEvent.playedCardId ?? nextEvent.abilityCardId!,
                actorId: nextEvent.actorId,
                ...(nextEvent.abilityKind ? { abilityKind: nextEvent.abilityKind } : {}),
              } } : {}),
            }
          }
          playbackLock.current = false
          return null
        }
        return { ...previous, index: previous.index + 1 }
      })
    }, currentFrame.handAddition ? 0 : online ? Math.min(playbackDelay, isAbilityCue(currentFrame) ? 550 : 300) : playbackDelay)
    return () => window.clearTimeout(timer)
  }, [playback, playbackDelay, online?.match.seat, turnAnnouncement?.id, drawFlights.length])

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(decks)) } catch { /* storage may be disabled */ }
  }, [decks])

  useEffect(() => {
    persistSavedDecks(savedDecks)
  }, [savedDecks])

  const updateDeck = (index: 0 | 1, deck: DeckDefinition) => {
    setDecks(previous => index === 0 ? [deck, previous[1]] : [previous[0], deck])
  }
  const beginMatch = () => {
    if (decks.some(deck => validateDeck(deck).length > 0)) return
    playbackLock.current = false
    cpuTurnActions.current = 0
    cpuLastTurn.current = null
    setPlayback(null)
    setPlayedCardNotice(null)
    setMulliganReveal(null)
    setGame(createInitialGameState(decks))
    animatedDrawTransitions.current.clear()
    previousDrawState.current=null
    previousDrawTurn.current=null
    pendingTurnDrawFlights.current=[]
    completedTurnAnnouncement.current=null
    lastAnnouncedTurn.current=null
    setTurnAnnouncement(null)
    setDrawFlights([])
    setEnteringPieces(new Set())
    previousBoardPieces.current=null
    animatedBoardPieces.current.clear()
    setLocalBattleLog([])
    setAbilityFocusId(null)
    setBattleLogOpen(false)
    setBattleLogTab('log')
    setMatchStarted(true)
    setMulliganSelection([])
    resetSelection()
  }
  const [localGame, setGame] = useState(createInitialGameState)
  // Online and local games share exactly the same battle scene.
  // A hand hover or pointer drag must not recreate both online player
  // projections. They contain new hand/field arrays and are costly to rebuild.
  const game: GameState = useMemo(() => online ? {
    turn: online.match.turn,
    phase: online.match.phase,
    currentPlayerId: online.match.currentPlayerId,
    winnerId: online.match.winnerId,
    players: [
      projectOnlinePlayer(online.match.players[0], online.match.seat === 0),
      projectOnlinePlayer(online.match.players[1], online.match.seat === 1),
    ],
  } : localGame, [online?.match, online?.match.seat, localGame])
  // Show each seat's own confirmed mulligan as soon as the server accepts it.
  // The host may confirm first and remain in the mulligan phase while waiting
  // for the guest, so detecting only mulligan -> main skips the host's result.
  useEffect(() => {
    if (!online) return
    const draft = onlineMulliganDraft.current
    if (!draft || !online.match.mulliganReady[online.match.seat]) return
    const self = online.match.players[online.match.seat]
    setMulliganReveal({
      playerName: self.name,
      originalHand: draft.originalHand,
      hand: [...(self.hand ?? [])],
      replacedIndices: draft.replacedIndices,
    })
    onlineMulliganDraft.current = null
  }, [online?.match.revision, online?.match.seat])

  useEffect(() => {
    if (!mulliganReveal) return
    const timer = window.setTimeout(() => setMulliganReveal(null), 3200)
    return () => window.clearTimeout(timer)
  }, [mulliganReveal])

  // The human chooses their opening hand; CPU confirms its mulligan quietly.
  useEffect(() => {
    if (online || !matchStarted || localGame.phase !== 'mulligan' ||
        localGame.currentPlayerId !== 'player2') return
    const timer = window.setTimeout(() => {
      setGame(previous => {
        if (previous.phase !== 'mulligan' || previous.currentPlayerId !== 'player2') return previous
        const replace = previous.players[1].hand.flatMap((id,index) =>
          (getCard(id)?.cost ?? 0) >= 5 ? [index] : [])
        return confirmMulligan(previous,replace)
      })
    }, 450)
    return () => window.clearTimeout(timer)
  }, [online,matchStarted,localGame.phase,localGame.currentPlayerId])

  const onlineCanAct = !online ? (game.phase === 'main' && game.currentPlayerId === 'player1' &&
    game.winnerId === null && !playbackLock.current && !playback &&
    !turnAnnouncement && drawFlights.length === 0) : (online.match.phase === 'main' &&
    online.match.currentPlayerId === online.match.players[online.match.seat].id &&
    !online.pending && !online.match.winnerId && !playbackLock.current && !playback)
  const onlineSend = (action: OnlineAction) => {
    if (online && onlineCanAct) online.onAction(action)
  }
  // Before the intake effect queues a new room revision, show its first
  // snapshot rather than flashing the already-resolved board/hand.
  const unseenOnlineFrame = online && !playback && lastOnlineRevision.current !== null
    ? online.match.history?.find(event => event.revision > lastOnlineRevision.current!)?.frames[0]
    : undefined
  const shownGame = playback ? playback.frames[playback.index].state
    : online && unseenOnlineFrame ? projectOnlineSnapshot(unseenOnlineFrame.state, online.match.seat) : game
  const inMatch = Boolean(online || matchStarted)
  // Load the effects module while players look at their opening hand, not
  // during the first reveal or first turn banner. Its canvas is still lazy.
  useEffect(() => {
    if (inMatch && game.phase === 'mulligan') void import('./pixi/PixiBattleOverlay').catch(() => {})
  }, [inMatch, game.phase])
  useBattleMusic(inMatch && shownGame.phase === 'main' && shownGame.winnerId === null && !mulliganReveal, inMatch)
  // Announce only the turn visible in the presentation playback.
  // An authoritative endTurn action may have already finished the next turn's
  // draw, while the player is still watching the previous turn's Last Words.
  useEffect(() => {
    if (shownGame.phase !== 'main' || shownGame.winnerId !== null || mulliganReveal ||
        (online && onlineMulliganDraft.current !== null)) return
    const turnKey = `${shownGame.turn}:${shownGame.currentPlayerId}`
    if (lastAnnouncedTurn.current === turnKey) return
    lastAnnouncedTurn.current = turnKey
    const seatId = online ? online.match.players[online.match.seat].id : 'player1'
    const playerName = shownGame.players.find(p => p.id === shownGame.currentPlayerId)?.name ?? ''
    setTurnAnnouncement({ id: turnKey, own: shownGame.currentPlayerId === seatId, playerName })
    if (!showCardLibrary && (online || matchStarted)) {
      playGameSound(shownGame.currentPlayerId === seatId ? 'turn' : 'opponentTurn')
    }
  }, [shownGame.phase, shownGame.turn, shownGame.currentPlayerId,
      shownGame.winnerId, online?.match.seat, mulliganReveal])
  useEffect(() => {
    if (!turnAnnouncement) return
    const timer = window.setTimeout(() => {
      completedTurnAnnouncement.current = turnAnnouncement.id
      setTurnAnnouncement(null)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [turnAnnouncement])
  // Detect newly summoned followers and newly installed amulets from actual
  // board snapshots, not from the click handler. This covers effects and both
  // local and online play without changing game-state timing.
  useLayoutEffect(() => {
    const next = new Map(shownGame.players.map(player=>[
      player.id,
      new Set([...player.field.map(f=>f.instanceId),
        ...(player.amulets??[]).map(a=>a.instanceId)]),
    ] as const))
    const previous=previousBoardPieces.current
    previousBoardPieces.current=next
    if(!previous || shownGame.phase==='mulligan') return
    const fresh:string[]=[]
    for(const [ownerId,ids] of next) {
      const old=previous.get(ownerId)??new Set<string>()
      for(const id of ids) {
        const key=ownerId+':'+id
        if(!old.has(id)&&!animatedBoardPieces.current.has(key)) {
          fresh.push(key)
          animatedBoardPieces.current.add(key)
        }
      }
    }
    if(fresh.length===0)return
    if (!showCardLibrary && (online || matchStarted)) playGameSound('place')
    setEnteringPieces(current=>new Set([...current,...fresh]))
    const timer=window.setTimeout(()=>{
      const leaving=new Set(fresh)
      setEnteringPieces(current=>new Set([...current].filter(id=>!leaving.has(id))))
      boardEntranceTimers.current=boardEntranceTimers.current.filter(item=>item!==timer)
    },720)
    boardEntranceTimers.current.push(timer)
  },[localGame,online?.match.revision,playback?.frames,playback?.index])
  useEffect(()=>()=>boardEntranceTimers.current.forEach(clearTimeout),[])

  const startDrawFlights = (flights: DrawFlight[], isSelf: boolean) => {
    if (!flights.length) return
    if (!showCardLibrary) playGameSound(flights[0].addedSlot !== undefined ? 'handAdd' : 'draw')
    setDrawFlights(current => [...current, ...flights].slice(-18))
    const timer = window.setTimeout(() => {
      const ids = new Set(flights.map(flight => flight.id))
      setDrawFlights(current => current.filter(flight => !ids.has(flight.id)))
      drawFlightTimers.current = drawFlightTimers.current.filter(item => item !== timer)
    }, Math.max(...flights.map(flight => flight.delay + (flight.overflow ? 1080 :
      flight.addedSlot !== undefined ? (isSelf ? 1160 : 655) : (isSelf ? 1700 : 810)))))
    drawFlightTimers.current.push(timer)
  }

  // A generated card flies from its resolving effect, never from the deck.
  // Run at the actual playback frame (also for queued friend-room actions).
  useLayoutEffect(() => {
    const cue = activeHandFrame?.handAddition
    if (!cue || !activeHandFrame || presentedHandAdditions.current.has(activeHandFrame)) return
    presentedHandAdditions.current.add(activeHandFrame)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (!showCardLibrary) playGameSound('handAdd')
      return
    }
    const owner = activeHandFrame.state.players.find(player => player.id === cue.ownerId)
    if (!owner) return
    const isSelf = cue.ownerId === activeHandFrame.state.players[online?.match.seat ?? 0].id
    const board = battleScreenRef.current
    const hand = board?.querySelector<HTMLElement>(isSelf ? '.hand-cards' : '.battle-opponent-hand')
    if (!hand) return
    const from = cue.sourceId
      ? board?.querySelector<HTMLElement>(`[data-pixi-id="${CSS.escape(cue.sourceId)}"]`)?.getBoundingClientRect()
      : undefined
    const to = hand.getBoundingClientRect()
    const x = from ? from.left + from.width / 2 : window.innerWidth * .5
    const y = from ? from.top + from.height / 2 : window.innerHeight * .48
    startDrawFlights(Array.from({ length: cue.count }, (_, i) => {
      const addedSlot = cue.firstSlot + i
      const slot = hand.children[addedSlot]?.getBoundingClientRect()
      const spacing = (i - (cue.count - 1) / 2) * Math.min(158, window.innerWidth / 3)
      return {
        id: ++drawFlightSerial.current,
        beforeHand: [],
        beforeDeckSize: owner.deck.length,
        addedSlot,
        cardId: isSelf ? owner.hand[addedSlot] : undefined,
        isSelf, x, y,
        dx: (slot?.width ? slot.left + slot.width / 2 : to.left + to.width * .7) - x,
        dy: (slot?.height ? slot.top + slot.height / 2 : to.top + to.height * .42) - y,
        midX: window.innerWidth * .5 - x + spacing,
        midY: window.innerHeight * .47 - y,
        delay: i * (isSelf ? 135 : 90),
      }
    }), isSelf)
  }, [activeHandFrame, online?.match.seat])

  // A normal start-of-turn draw waits until the visible turn banner is gone.
  // Effect-driven draws start only when their result snapshot is shown.
  useEffect(() => {
    if (turnAnnouncement) return
    const turnKey = `${shownGame.turn}:${shownGame.currentPlayerId}`
    if (completedTurnAnnouncement.current !== turnKey) return
    const ready = pendingTurnDrawFlights.current.filter(entry => entry.turnKey === turnKey)
    if (!ready.length) return
    pendingTurnDrawFlights.current = pendingTurnDrawFlights.current.filter(entry => entry.turnKey !== turnKey)
    ready.forEach(entry => startDrawFlights(entry.flights, entry.isSelf))
  }, [turnAnnouncement, shownGame.turn, shownGame.currentPlayerId, playback?.index])

  // Draws are detected from actual deck/hand state transitions, so both normal
  // turn draws and card-effect draws are represented without touching the rules.
  useLayoutEffect(() => {
    // The engine resolves synchronously, but a draw belongs to the displayed
    // transition, never to a later result that is already in committed state.
    const next = getDrawSnapshot(shownGame)
    const previous = previousDrawState.current
    previousDrawState.current=next
    const newTurnKey = `${shownGame.turn}:${shownGame.currentPlayerId}`
    const isNewTurn = previousDrawTurn.current !== null &&
      previousDrawTurn.current !== newTurnKey
    previousDrawTurn.current = newTurnKey
    if (!previous || shownGame.phase==='mulligan' ||
      previous.some(player=>player.phase==='mulligan')) return
    const selfId=online ? shownGame.players[online.match.seat].id : shownGame.players[0].id
    for(const player of next) {
      const before=previous.find(item=>item.id===player.id)
      if(!before) continue
      const deckDecrease=before.deckSize-player.deckSize
      if(deckDecrease<=0)continue
      const overflow = Math.min(deckDecrease, Math.max(0, player.overflowDrawCount - before.overflowDrawCount))
      // A spell or crest can draw and consume another hand card in the same
      // resolution. A net hand-count change would miss that draw entirely.
      const remaining=new Map<string,number>()
      for(const cardId of before.hand)remaining.set(cardId,(remaining.get(cardId)??0)+1)
      const gained:string[]=[]
      for(const cardId of player.hand) {
        const count=remaining.get(cardId)??0
        if(count>0)remaining.set(cardId,count-1)
        else gained.push(cardId)
      }
      // Identical replacement cards are indistinguishable from the old copy.
      // When the deck decreased but the hand stayed the same size, still
      // animate the replacement without exposing any unseen opponent cards.
      const likelyReplacement=player.hand.length>0 &&
        player.hand.length>=before.hand.length && gained.length===0
      const drawn=Math.min(deckDecrease-overflow,Math.max(0,
        gained.length,player.hand.length-before.hand.length,
        likelyReplacement?1:0))
      if(drawn+overflow<=0)continue
      // Playback may temporarily rewind the visible board to an earlier frame,
      // then revisit the same draw. Never animate that same transition twice.
      // The destination of a draw uniquely identifies the animation in the
      // current turn. In particular, don't replay it when presentation swaps
      // between an intermediate snapshot and the final authoritative state.
      const transitionKey=[player.id,shownGame.turn,player.deckSize,player.overflowDrawCount,
        player.hand.join(',')].join('|')
      if(animatedDrawTransitions.current.has(transitionKey))continue
      animatedDrawTransitions.current.add(transitionKey)
      if(animatedDrawTransitions.current.size>400) {
        const oldest=animatedDrawTransitions.current.values().next().value
        if(oldest) animatedDrawTransitions.current.delete(oldest)
      }
      // CPU and online opponent draws stay face-down; only the human's own
      // drawn cards are revealed.
      const isSelf=player.id===selfId
      const source=battleScreenRef.current?.querySelector<HTMLElement>(
        isSelf?'[data-draw-source="self"]':'[data-draw-source="opponent"]')
      const target=battleScreenRef.current?.querySelector<HTMLElement>(
        isSelf?'.hand-cards':'.battle-opponent-hand')
      if(!source||!target)continue
      const from=source.getBoundingClientRect()
      const to=target.getBoundingClientRect()
      const grave = battleScreenRef.current?.querySelector<HTMLElement>(
        isSelf?'[data-draw-grave="self"]':'[data-draw-grave="opponent"]')?.getBoundingClientRect()
      const startX=from.left+from.width/2
      const startY=from.top+from.height/2
      const endX=to.left+to.width*(isSelf ? 0.7 : 0.72)
      const endY=to.top+to.height*.42
      const cards=gained.length>0?gained.slice(-drawn):player.hand.slice(-drawn)
      const normalFlights=Array.from({length:Math.min(drawn,9)},(_,index)=>({
        id:++drawFlightSerial.current,
        beforeHand:before.hand,
        beforeDeckSize:before.deckSize,
        cardId:isSelf&&getCard(cards[index])?cards[index]:undefined,
        isSelf,x:startX,y:startY,
        dx:endX-startX+(index-(drawn-1)/2)*16,
        dy:endY-startY,
        // Spacing is measured AFTER the center zoom: each 70px card becomes
        // roughly 153px wide. Keep multiple revealed cards side by side.
        midX:window.innerWidth*.50-startX+
          (index-(Math.min(drawn,9)-1)/2)*Math.min(174,(window.innerWidth-90)/Math.max(1,Math.min(drawn,9))),
        midY:window.innerHeight*.47-startY,
        delay:index*(isSelf?220:115),
      }))
      const overflowFlights: DrawFlight[] = grave?.width ? Array.from({length:Math.min(overflow,9)},(_,index)=>({
        id:++drawFlightSerial.current, beforeHand:before.hand, beforeDeckSize:before.deckSize,
        overflow:true, ...(index === 0 ? {overflowLabelCount:overflow}:{}),
        isSelf,x:startX,y:startY,
        dx:grave.left+grave.width/2-startX, dy:grave.top+grave.height/2-startY,
        midX:0, midY:0, delay:drawn*115+index*105,
      })) : []
      const flights = [...normalFlights,...overflowFlights]
      if (isNewTurn && completedTurnAnnouncement.current !== newTurnKey) {
        pendingTurnDrawFlights.current.push({ flights, isSelf, turnKey: newTurnKey })
      } else {
        startDrawFlights(flights, isSelf)
      }
    }
  },[shownGame,online?.match.seat])
  useEffect(()=>()=>{drawFlightTimers.current.forEach(clearTimeout)},[])

  // The opponent can complete several actions between polls. Queue every
  // retained server event by revision and replay it with the local animation UI.
  useEffect(() => {
    if (!online) return
    const revision = online.match.revision
    const previouslySeen = lastOnlineRevision.current
    if (previouslySeen === null || revision < previouslySeen) {
      lastOnlineRevision.current = revision
      return
    }
    if (revision === previouslySeen) return
    lastOnlineRevision.current = revision
    const newEvents = (online.match.history ?? [])
      .filter(event => event.revision > previouslySeen && event.revision <= revision)
      .sort((a,b) => a.revision - b.revision)
    if (newEvents.length === 0) return
    const [first, ...remaining] = newEvents
    onlinePlaybackQueue.current.push(...remaining)
    if (playbackLock.current) {
      onlinePlaybackQueue.current.unshift(first)
      return
    }
    playbackLock.current = true
    setPlayback({
      frames: onlinePlaybackFrames(first, online.match.seat),
      index: 0,
      ...((first.playedCardId || first.abilityCardId) ? { playedCard: {
        key: `online-${first.revision}`,
        cardId: first.playedCardId ?? first.abilityCardId!,
        actorId: first.actorId,
        ...(first.abilityKind ? { abilityKind: first.abilityKind } : {}),
      } } : {}),
    })
  }, [online?.match.revision, online?.match.history, online?.match.seat])
  // All cues are derived from recorded snapshots; animations never affect rules.
  // Highlight only the source whose resolved automatic effect is being replayed.
  // The engine marks the source on turn-trigger frames, not on every timer tick.
  const activeTriggerSourceId = playback && playback.index > 0
    ? playback.frames[playback.index].triggerSourceId
    : undefined
  const highlightedFollowers = new Set<string>()
  const highlightedLeaders = new Set<string>()
  const damagedFollowers = new Map<string, { amount: number; kind: 'damage' | 'heal' | 'shield' }>()
  const damagedLeaders = new Map<string, { amount: number; kind: 'damage' | 'heal' | 'shield' }>()
  let attackingFollowerId: string | null = null
  if (playback && playback.index === 0 && /攻撃/.test(playback.frames[0].label)) {
    const start = playback.frames[0].state
    const end = playback.frames[playback.frames.length - 1].state
    const actor = start.players.find(p => p.id === start.currentPlayerId)
    const actorEnd = end.players.find(p => p.id === start.currentPlayerId)
    if (actor && actorEnd) {
      // Use the attack counter first. The title fallback also handles an attacker
      // destroyed by simultaneous counter-damage during the resolution.
      const source = actor.field.find(f => {
        const after = actorEnd.field.find(g => g.instanceId === f.instanceId)
        return after && (after.attacksThisTurn ?? (after.hasAttacked ? 1 : 0)) >
          (f.attacksThisTurn ?? (f.hasAttacked ? 1 : 0))
      }) ?? actor.field.find(f => playback.frames[0].label.includes(
        `${getCard(f.cardId)?.name ?? f.cardId}が`))
      attackingFollowerId = playback.attackerId ?? source?.instanceId ?? null
    }
  }
  // Keep a visual copy of a follower only during the frame in which it dies.
  // The underlying game state and all targets already reflect the destruction.
  const deathPreviousFields = new Map<string, Follower[]>()
  const hitElements = new Map<string, HitElement>()
  if (playback && playback.index > 0) {
    const before = playback.frames[playback.index - 1].state
    const after = playback.frames[playback.index].state
    for (let i = 0; i < 2; i++) {
      const oldPlayer = before.players[i]
      const newPlayer = after.players[i]
      const oldFollowers = new Map(oldPlayer.field.map(f => [f.instanceId, f]))
      const destroyed = destroyedFollowerIds(oldPlayer, newPlayer)
      if (destroyed.size > 0) {
        const remaining = new Set(newPlayer.field.map(f => f.instanceId))
        deathPreviousFields.set(newPlayer.id,
          oldPlayer.field.filter(f => remaining.has(f.instanceId) || destroyed.has(f.instanceId)))
      }
      for (const follower of newPlayer.field) {
        const old = oldFollowers.get(follower.instanceId)
        if (old) {
          const shieldBefore = old.shield.normal + old.shield.crystallize
          const shieldAfter = follower.shield.normal + follower.shield.crystallize
          if (follower.health < old.health) {
            const element = hitElementForPlayback(playback.frames, playback.index, newPlayer.id, playback.attackerId, playback.playedCard?.cardId)
            if (element) hitElements.set(follower.instanceId, element)
            damagedFollowers.set(follower.instanceId, { amount: old.health - follower.health, kind: 'damage' })
          } else if (follower.health > old.health) {
            damagedFollowers.set(follower.instanceId, { amount: follower.health - old.health, kind: 'heal' })
          } else if (shieldAfter < shieldBefore) {
            const element = hitElementForPlayback(playback.frames, playback.index, newPlayer.id, playback.attackerId, playback.playedCard?.cardId)
            if (element) hitElements.set(follower.instanceId, element)
            damagedFollowers.set(follower.instanceId, { amount: shieldBefore - shieldAfter, kind: 'shield' })
          }
        }
        if (!old || old.health !== follower.health || old.attack !== follower.attack ||
            old.shield.normal !== follower.shield.normal ||
            old.shield.crystallize !== follower.shield.crystallize ||
            old.aura.map(a => a.element).join() !== follower.aura.map(a => a.element).join()) {
          highlightedFollowers.add(follower.instanceId)
        }
      }
      const shieldBefore = (oldPlayer.leaderShield?.normal ?? 0) + (oldPlayer.leaderShield?.crystallize ?? 0)
      const shieldAfter = (newPlayer.leaderShield?.normal ?? 0) + (newPlayer.leaderShield?.crystallize ?? 0)
      if (newPlayer.leaderHealth < oldPlayer.leaderHealth || shieldAfter < shieldBefore) {
        const element = hitElementForPlayback(playback.frames, playback.index, newPlayer.id, playback.attackerId, playback.playedCard?.cardId)
        if (element) hitElements.set(newPlayer.id, element)
      }
      if (newPlayer.leaderHealth !== oldPlayer.leaderHealth) {
        damagedLeaders.set(newPlayer.id, {
          amount: Math.abs(newPlayer.leaderHealth - oldPlayer.leaderHealth),
          kind: newPlayer.leaderHealth < oldPlayer.leaderHealth ? 'damage' : 'heal',
        })
      } else if (shieldAfter < shieldBefore) {
        damagedLeaders.set(newPlayer.id, { amount: shieldBefore - shieldAfter, kind: 'shield' })
      }
      if (oldPlayer.leaderHealth !== newPlayer.leaderHealth ||
          (oldPlayer.leaderAura ?? []).map(a=>a.element).join() !==
          (newPlayer.leaderAura ?? []).map(a=>a.element).join()) {
        highlightedLeaders.add(newPlayer.id)
      }
    }
  }

  // Match sounds follow presented transitions, not speculative clicks or networking.
  const damageKinds = [...damagedFollowers.values(), ...damagedLeaders.values()].map(change => change.kind)
  const heardFrame = useRef<PresentationFrame | null>(null)
  useEffect(() => {
    if (!activeHandFrame || heardFrame.current === activeHandFrame) return
    heardFrame.current = activeHandFrame
    if (showCardLibrary) return
    if (isAbilityCue(activeHandFrame)) {
      playGameSound(/元素爆発/.test(activeHandFrame.label) ? 'burst' : 'ability')
      return
    }
    if (attackingFollowerId || (playback?.index === 0 && /攻撃/.test(activeHandFrame.label))) {
      playGameSound('attack')
    }
    const elemental = /^(リーダーの)?元素反応/.test(activeHandFrame.label)
    if (elemental) playGameSound('reaction')
    if (damageKinds.includes('damage')) playGameSound('damage', elemental ? .04 : 0)
    else if (damageKinds.includes('shield')) playGameSound('shield')
    if (damageKinds.includes('heal')) playGameSound('heal', damageKinds.includes('damage') ? .05 : 0)
    if (deathPreviousFields.size > 0 || /アミュレット.*破壊/.test(activeHandFrame.label)) {
      playGameSound('break', damageKinds.length ? .08 : 0)
    }
  }, [activeHandFrame])
  useEffect(() => {
    if (mulliganReveal?.replacedIndices.length && !showCardLibrary) playGameSound('shuffle')
  }, [mulliganReveal])

  const animateAction = (action: (state: GameState) => GameState, label: string, playedCardId?: string, abilityKind?: AbilityKind, attackerId?: string, attackTargetId?: string) => {
    if (online || playbackLock.current) return
    const traced = beginPresentation(game)
    const next = action(traced)
    if (next === traced) return
    const last = captureFrame(next, label)
    const frames = compactPresentationFrames(game, last.presentationFrames ?? [])
    setGame(withoutPresentation(last))
    setLocalBattleLog(previous => [...previous, {
      id:`local-${Date.now()}-${Math.random()}`,
      turn:game.turn, actorId:game.currentPlayerId,
      title:label,
      ...(playedCardId && /プレイ/.test(label) ? {playedCardId} : {}),
      before:withoutPresentation(game),after:withoutPresentation(last),
      frames,
    }].slice(-150))
    if (frames.length > 0) {
      playbackLock.current = true
      setPlayback({
        frames: [
          { label: label + '：効果を解決中', state: withoutPresentation(game) },
          ...frames,
        ],
        index: 0,
        ...(attackerId ? { attackerId } : {}),
        ...(attackTargetId ? { attackTargetId } : {}),
        ...(playedCardId ? { playedCard: {
          key: `local-${Date.now()}-${Math.random()}`, cardId: playedCardId,
          actorId: game.currentPlayerId,
          ...(abilityKind ? { abilityKind } : {}),
        } } : {}),
      })
    }
  }

  // CPU acts only after the previous presentation and turn banner are finished.
  // Each action resolves once on a traced game state; engine rules stay authoritative.
  useEffect(() => {
    if (online || !matchStarted || localGame.phase !== 'main' ||
        localGame.currentPlayerId !== 'player2' || localGame.winnerId !== null ||
        playback || playbackLock.current || turnAnnouncement || mulliganReveal ||
        drawFlights.length > 0) return
    const turnKey = `${localGame.turn}:${localGame.currentPlayerId}`
    if (completedTurnAnnouncement.current !== turnKey) return
    const timer = window.setTimeout(() => {
      if (playbackLock.current) return
      const key = `${localGame.turn}:${localGame.currentPlayerId}`
      if (cpuLastTurn.current !== key) {
        cpuLastTurn.current = key
        cpuTurnActions.current = 0
      }
      const traced = beginPresentation(localGame)
      const picked = nextCpuAction(traced,cpuTurnActions.current)
      if (!picked) return
      const action: CpuAction = picked.action
      const label = action.type === 'play'
        ? `CPU：${getCard(action.cardId)?.name ?? 'カード'} をプレイ`
        : action.type === 'ability'
          ? `CPU：${getCard(action.cardId)?.name ?? 'フォロワー'} の${action.kind === 'skill' ? '元素スキル' : '元素爆発'}`
          : action.type === 'attackFollower' ? 'CPU：フォロワー攻撃'
          : action.type === 'attackLeader' ? 'CPU：リーダー攻撃'
          : 'CPU：ターン終了'
      const last = captureFrame(picked.result,label)
      const frames = compactPresentationFrames(localGame,last.presentationFrames ?? [])
      const finalState = withoutPresentation(last)
      cpuTurnActions.current += 1
      setGame(finalState)
      setLocalBattleLog(previous => [...previous,{
        id:`cpu-${Date.now()}-${cpuTurnActions.current}`,
        turn:localGame.turn,actorId:'player2',title:label,
        ...(action.type === 'play' ? {playedCardId:action.cardId} : {}),
        before:withoutPresentation(localGame),after:finalState,frames,
      }].slice(-150))
      if (frames.length) {
        playbackLock.current = true
        setPlayback({
          frames:[{label:label+'：効果を解決中',state:withoutPresentation(localGame)},...frames],
          index:0,
          ...(action.type === 'attackFollower' || action.type === 'attackLeader'
            ? {attackerId:action.attackerId} : {}),
          ...(action.type === 'attackFollower' ? {attackTargetId:action.targetId}
            : action.type === 'attackLeader' ? {attackTargetId:'leader'} : {}),
          ...(action.type === 'play' || action.type === 'ability'
            ? {playedCard:{
                key:`cpu-${Date.now()}-${cpuTurnActions.current}`,
                cardId:action.cardId,actorId:'player2',
                ...(action.type === 'ability' ? {abilityKind:action.kind} : {}),
              }} : {}),
        })
      }
    },650)
    return () => window.clearTimeout(timer)
  },[online,matchStarted,localGame,playback,turnAnnouncement,mulliganReveal,drawFlights.length])

  const skipPlayback = () => {
    playbackLock.current = false
    onlinePlaybackQueue.current = []
    pendingTurnDrawFlights.current = []
    drawFlightTimers.current.forEach(clearTimeout)
    drawFlightTimers.current = []
    setDrawFlights([])
    setPlayedCardNotice(null)
    previousDrawState.current = getDrawSnapshot(game)
    previousDrawTurn.current = `${game.turn}:${game.currentPlayerId}`
    setPlayback(null)
  }
  const [inspectedCard, setInspectedCard] = useState<
    { kind: 'follower' | 'amulet'; instanceId: string } | { kind: 'hand'; cardId: string } | null
  >(null)
  const [selectedAttackerId, setSelectedAttackerId] =
    useState<string | null>(null)
  const [abilityFocusId, setAbilityFocusId] = useState<string | null>(null)
  const [expandedHandIndex, setExpandedHandIndex] = useState<number | null>(null)
  const [handOpen, setHandOpen] = useState(false)
  const [battleMenuOpen, setBattleMenuOpen] = useState(false)
  const [battleLogOpen, setBattleLogOpen] = useState(false)
  const [localBattleLog, setLocalBattleLog] = useState<BattleHistoryEvent[]>([])
  const [battleLogTab, setBattleLogTab] = useState<'log' | 'play' | 'destroy' | 'details'>('log')
  const [battleLogSide, setBattleLogSide] = useState<'self' | 'opponent'>('self')
  const dragPointer = useRef<{
    pointerId: number; attackerId: string; startX: number; startY: number; moved: boolean
  } | null>(null)
  const suppressDraggedClick = useRef(false)
  const [attackDrag, setAttackDrag] = useState<{
    attackerId: string; x: number; y: number; target: string | null
  } | null>(null)
  const [selectedHandIndex, setSelectedHandIndex] =
    useState<number | null>(null)
  const handDragPointer = useRef<{
    pointerId: number; handIndex: number; startX: number; startY: number; moved: boolean
  } | null>(null)
  const suppressHandDragClick = useRef(false)
  const [handDrag, setHandDrag] = useState<{
    handIndex: number; x: number; y: number; overField: boolean
  } | null>(null)
  // Keep pointer movements outside React's render cycle. A single drag can
  // otherwise rerender the entire battle scene dozens of times per second.
  const handDragGhostRef = useRef<HTMLDivElement>(null)
  const attackDragGhostRef = useRef<HTMLDivElement>(null)
  const handDragLatest = useRef<{x:number;y:number;overField:boolean}|null>(null)
  const attackDragLatest = useRef<{x:number;y:number;target:string|null}|null>(null)
  const [selectedAbility, setSelectedAbility] = useState<{
    followerId: string
    kind: AbilityKind
    firstTargetId?: string
  } | null>(null)
  const [mulliganSelection, setMulliganSelection] =
    useState<number[]>([])
  const [onlineMulliganSelection, setOnlineMulliganSelection] = useState<number[]>([])

  useLayoutEffect(() => {
    const latest=handDragLatest.current
    const ghost=handDragGhostRef.current
    if(latest&&ghost){
      ghost.style.transform=`translate3d(${latest.x}px,${latest.y}px,0) translate(-50%,-75%)`
    }
    const attackLatest=attackDragLatest.current
    const attackGhost=attackDragGhostRef.current
    if(attackLatest&&attackGhost){
      attackGhost.style.transform=`translate3d(${attackLatest.x}px,${attackLatest.y}px,0) translate(-50%,-75%)`
    }
  },[handDrag?.overField,attackDrag?.target])

  const currentPlayer = online
    ? shownGame.players[online.match.seat]
    : shownGame.players[0]
  const opponent = online
    ? shownGame.players[1-online.match.seat]
    : shownGame.players[1]
  const winner = shownGame.players.find(
    p => p.id === shownGame.winnerId
  )
  const lastOutcomeSound = useRef<string | null>(null)
  useEffect(() => {
    if (!winner || (!online && !matchStarted)) {
      lastOutcomeSound.current = null
      return
    }
    if (showCardLibrary || lastOutcomeSound.current === winner.id) return
    lastOutcomeSound.current = winner.id
    playGameSound(winner.id === currentPlayer.id ? 'win' : 'loss', .12)
  }, [winner?.id, currentPlayer.id, matchStarted, online?.match.seat, showCardLibrary])

  // Hold incoming hand slots through the turn banner and draw animation.
  // The pre-effect snapshot also covers the render before useEffect detects
  // a new draw, preventing a one-frame flash of the next card.
  const heldDrawFlights = [
    ...pendingTurnDrawFlights.current.flatMap(entry => entry.flights),
    ...drawFlights,
  ]
  const hiddenDrawSlots = (player: Player): Set<number> => {
    const isSelf = player.id === (online ? game.players[online.match.seat].id : 'player1')
    const flights = heldDrawFlights.filter(flight=>flight.isSelf===isSelf && flight.addedSlot === undefined && !flight.overflow)
    const first = flights[0]
    if (first) return unrevealedDrawPositions(
      player.hand,player.deck.length,first.beforeHand,first.beforeDeckSize,flights.length)
    const before = previousDrawState.current?.find(entry=>entry.id===player.id)
    if (!before || shownGame.phase!=='main' || player.deck.length >= before.deckSize) return new Set()
    return unrevealedDrawPositions(
      player.hand,player.deck.length,before.hand,before.deckSize,
      Math.max(0,before.deckSize-player.deck.length - Math.max(0,(player.overflowDrawCount ?? 0)-before.overflowDrawCount)))
  }
  const heldHandSlots = (player: Player) => {
    const slots = hiddenDrawSlots(player)
    const isSelf = player.id === currentPlayer.id
    const incoming = activeHandFrame?.handAddition
    if (incoming?.ownerId === player.id && activeHandFrame &&
        !presentedHandAdditions.current.has(activeHandFrame) &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (let i = 0; i < incoming.count; i++) slots.add(incoming.firstSlot + i)
    }
    for (const flight of drawFlights) {
      if (flight.isSelf === isSelf && flight.addedSlot !== undefined) slots.add(flight.addedSlot)
    }
    return slots
  }
  const hiddenOwnDraws = heldHandSlots(currentPlayer)
  const hiddenOpponentDraws = heldHandSlots(opponent)

  const inspectFollower = inspectedCard?.kind === 'follower'
    ? shownGame.players.flatMap(p => p.field).find(f => f.instanceId === inspectedCard.instanceId)
    : undefined
  const inspectAmulet = inspectedCard?.kind === 'amulet'
    ? shownGame.players.flatMap(p => p.amulets ?? []).find(a => a.instanceId === inspectedCard.instanceId)
    : undefined
  const inspectCard = inspectedCard?.kind === 'hand'
    ? getCard(inspectedCard.cardId)
    : getCard(inspectFollower?.cardId ?? inspectAmulet?.cardId ?? '')
  const inspectOwner = inspectedCard?.kind === 'hand' ? '自分の手札'
    : inspectedCard?.kind === 'follower'
      ? shownGame.players.find(p => p.field.some(f => f.instanceId === inspectedCard.instanceId))?.name ?? '場'
      : inspectedCard?.kind === 'amulet'
        ? shownGame.players.find(p => p.amulets?.some(a => a.instanceId === inspectedCard.instanceId))?.name ?? '場'
        : '場'

  const selectedAttacker = currentPlayer.field.find(
    f => f.instanceId === selectedAttackerId
  )
  const abilityFocus = currentPlayer.field.find(f => f.instanceId === abilityFocusId && f.health > 0)
  const abilityFocusCard = abilityFocus ? getCard(abilityFocus.cardId) : undefined
  // Keep the card responsible for target selection visible while a fanfare,
  // spell, or activated skill is waiting for a board target.
  const targetingCardId = selectedHandIndex !== null
    ? currentPlayer.hand[selectedHandIndex]
    : selectedAbility ? currentPlayer.field.find(f => f.instanceId === selectedAbility.followerId)?.cardId
    : undefined
  const targetingCard = targetingCardId ? getCard(targetingCardId) : undefined

  const resetSelection = () => {
    setSelectedAttackerId(null)
    setSelectedHandIndex(null)
    setSelectedAbility(null)
    setExpandedHandIndex(null)
    setHandOpen(false)
  }

  const handleReset = () => {
    skipPlayback()
    cpuTurnActions.current = 0
    cpuLastTurn.current = null
    animatedDrawTransitions.current.clear()
    previousDrawState.current=null
    previousDrawTurn.current=null
    pendingTurnDrawFlights.current=[]
    completedTurnAnnouncement.current=null
    lastAnnouncedTurn.current=null
    setTurnAnnouncement(null)
    setDrawFlights([])
    setEnteringPieces(new Set())
    previousBoardPieces.current=null
    animatedBoardPieces.current.clear()
    setGame(createInitialGameState(decks))
    setLocalBattleLog([])
    setAbilityFocusId(null)
    setBattleLogOpen(false)
    setMulliganReveal(null)
    setPlayedCardNotice(null)
    resetSelection()
    setMulliganSelection([])
  }

  const handleToggleMulligan = (index: number) => {
    setMulliganSelection(previous =>
      previous.includes(index)
        ? previous.filter(i => i !== index)
        : [...previous, index]
    )
  }

  const handleConfirmMulligan = () => {
    if (localGame.phase !== 'mulligan' || localGame.currentPlayerId !== 'player1') return
    const player = localGame.players.find(p => p.id === localGame.currentPlayerId)
    if (!player) return
    const result = confirmMulligan(localGame, [...mulliganSelection])
    const confirmedPlayer = result.players.find(p => p.id === player.id)
    if (!confirmedPlayer) return
    setGame(result)
    setMulliganReveal({
      playerName: player.name,
      originalHand: [...player.hand],
      hand: [...confirmedPlayer.hand],
      replacedIndices: [...mulliganSelection],
    })
    setMulliganSelection([])
  }

  const handleEndTurn = () => {
    if (!onlineCanAct) return
    if (online) onlineSend({type:'endTurn'})
    else animateAction(previous => endTurn(previous), 'ターン終了')
    resetSelection()
  }

  // A hand drop uses exactly the same play/target selection workflow as a click.
  // In particular, fanfare targets are chosen by a subsequent click, not by
  // dropping the card onto a follower or leader.
  const handlePlayCard = (handIndex: number, fromDrag = false) => {
    setExpandedHandIndex(null)
    if (!onlineCanAct) return
    if (selectedHandIndex !== null && currentPlayer.hand[selectedHandIndex] === 'C123') {
      if (selectedHandIndex === handIndex) {
        resetSelection()
        return
      }
      const sourceIndex = selectedHandIndex
      if (online) onlineSend({type:'play',handIndex:sourceIndex,targetId:`hand:${handIndex}`})
      else animateAction(previous =>
        playCard(previous, previous.currentPlayerId, sourceIndex, `hand:${handIndex}`),
        '夢境の力：手札のカードを複製', 'C123')
      resetSelection()
      return
    }
    setHandOpen(false)
    const card = getCard(currentPlayer.hand[handIndex])
    if (!card) return

    const noBuffAlly = (['C044', 'C021'].includes(card.id) &&
      !currentPlayer.field.some(f => f.health > 0)) ||
      (['C066', 'C081'].includes(card.id) &&
      !currentPlayer.field.some(f => f.health > 0 &&
        getCard(f.cardId)?.element === (card.id === 'C066' ? 'electro' : 'anemo')))
    if (selectedAbility?.kind === 'skill' && currentPlayer.field.some(f =>
      f.instanceId === selectedAbility.followerId && f.cardId === 'C083')) {
      if (['pyro', 'hydro', 'cryo', 'electro'].includes(card.element)) {
        if (online) onlineSend({type:'ability',followerId:selectedAbility.followerId,kind:'skill',targetId:`hand:${handIndex}`})
        else animateAction(previous => activateAbility(previous, selectedAbility.followerId, 'skill', `hand:${handIndex}`), 'ファルカ：元素付与', 'C083', 'skill')
        resetSelection()
      }
      return
    }
    if (!canPlayCard(game, handIndex)) return
    if (card.id === 'C123') {
      setSelectedHandIndex(handIndex)
      setSelectedAttackerId(null)
      setSelectedAbility(null)
      setExpandedHandIndex(null)
      setHandOpen(true)
      setInspectedCard(null)
      return
    }
    const hasEnemyTarget = opponent.field.some(f => f.health > 0 &&
      !f.keywords.includes('aura') && !f.keywords.includes('stealth'))
    if (!noBuffAlly &&
        ((needsPlayTarget(card) && (card.type === 'spell' || hasEnemyTarget)) ||
          needsFriendlyPlayTarget(card))) {
      setSelectedHandIndex(previous =>
        fromDrag ? handIndex : previous === handIndex ? null : handIndex
      )
      setSelectedAttackerId(null)
      // A hovered card's detail must not cover the preparation preview.
      setInspectedCard(null)
      return
    }

    if (online) onlineSend({type:'play',handIndex})
    else animateAction(previous =>
      playCard(
        previous,
        previous.currentPlayerId,
        handIndex
      ), `${card.name} をプレイ`, card.id)
    resetSelection()
  }

  const handOverOwnField = (x: number, y: number): boolean =>
    Boolean(document.elementFromPoint(x, y)?.closest('[data-hand-play-zone="self"]'))

  const startHandDrag = (event: ReactPointerEvent<HTMLButtonElement>, handIndex: number) => {
    // Farka's hand-card selection is an ability cost, not a normal card play.
    if (!onlineCanAct || !canPlayCard(game, handIndex) ||
        (selectedHandIndex !== null && currentPlayer.hand[selectedHandIndex] === 'C123') ||
        (selectedAbility?.kind === 'skill' &&
          currentPlayer.field.some(f => f.instanceId === selectedAbility.followerId && f.cardId === 'C083')) ||
        (event.pointerType === 'mouse' && event.button !== 0)) return
    handDragPointer.current = {
      pointerId: event.pointerId, handIndex,
      startX: event.clientX, startY: event.clientY, moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveHandDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointer = handDragPointer.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    if (!pointer.moved &&
        Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 10) return
    pointer.moved = true
    const x=event.clientX, y=event.clientY
    const overField=handOverOwnField(x,y)
    handDragLatest.current={x,y,overField}
    const ghost=handDragGhostRef.current
    if(ghost) {
      ghost.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,-75%)`
      const label=ghost.querySelector<HTMLElement>('[data-drag-label]')
      if(label)label.textContent=overField?'離してプレイ':'自分の場へドラッグ'
    }
    // Only entering or leaving the valid field changes the React scene.
    setHandDrag(previous => previous && previous.overField===overField
      ? previous : {handIndex:pointer.handIndex,x,y,overField})
  }

  const finishHandDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
    const pointer = handDragPointer.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    handDragPointer.current = null
    handDragLatest.current=null
    setHandDrag(null)
    if (!pointer.moved) return
    suppressHandDragClick.current = true
    window.setTimeout(() => { suppressHandDragClick.current = false }, 0)
    if (!cancelled && onlineCanAct && canPlayCard(game, pointer.handIndex) &&
        handOverOwnField(event.clientX, event.clientY)) {
      handlePlayCard(pointer.handIndex, true)
    }
  }

  const handleUseAbility = (follower: Follower, kind: AbilityKind) => {
    if (!onlineCanAct || !canUseAbility(game, follower.instanceId, kind)) return
    const card = getCard(follower.cardId)
    if (!card) return
    if ((card.id === 'C083' && kind === 'skill') ||
        (card.id === 'C129' && kind === 'skill') ||
        needsAbilityTarget(card, kind) || needsFriendlyAbilityTarget(card, kind)) {
      setSelectedAbility({ followerId: follower.instanceId, kind })
      setSelectedAttackerId(null)
      setSelectedHandIndex(null)
      setInspectedCard(null)
      return
    }
    if (online) onlineSend({type:'ability',followerId:follower.instanceId,kind})
    else animateAction(previous => activateAbility(previous, follower.instanceId, kind), `${card.name}：${kind === 'skill' ? '元素スキル' : '元素爆発'}`, card.id, kind)
    resetSelection()
  }

  // Drag and click both use the same validated combat actions.
  const canDragAttackFollower = (attacker: Follower, target: Follower): boolean =>
    target.health > 0 && !target.keywords.includes('intimidate') &&
    !target.keywords.includes('stealth') &&
    ((!isGuarded(opponent) || archonIgnoreGuard(currentPlayer)) || target.keywords.includes('guard') ||
      attacker.keywords.includes('ignore_guard') ||
      attacker.keywords.includes('plunge_attack'))

  const canDragAttackLeader = (attacker: Follower): boolean =>
    !attacker.keywords.includes('rush_only') || attacker.keywords.includes('storm')
      ? (!isGuarded(opponent) || archonIgnoreGuard(currentPlayer)) || attacker.keywords.includes('plunge_attack') || attacker.keywords.includes('ignore_guard')
      : false

  const dragTargetAt = (x: number, y: number, attackerId: string): string | null => {
    const attacker = currentPlayer.field.find(f => f.instanceId === attackerId)
    if (!attacker) return null
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-attack-drop]')
    if (!target) return null
    const value = target.dataset.attackDrop
    if (value === 'leader') return canDragAttackLeader(attacker) ? value : null
    const defender = opponent.field.find(f => f.instanceId === value)
    return defender && canDragAttackFollower(attacker, defender) ? defender.instanceId : null
  }

  const startAttackDrag = (event: ReactPointerEvent<HTMLButtonElement>, follower: Follower) => {
    if (!onlineCanAct || game.winnerId !== null || !canFollowerAttack(follower) ||
        (event.pointerType === 'mouse' && event.button !== 0)) return
    dragPointer.current = {
      pointerId: event.pointerId, attackerId: follower.instanceId,
      startX: event.clientX, startY: event.clientY, moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveAttackDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointer = dragPointer.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    if (!pointer.moved &&
        Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 10) return
    pointer.moved = true
    const x=event.clientX,y=event.clientY
    const target=dragTargetAt(x,y,pointer.attackerId)
    attackDragLatest.current={x,y,target}
    const ghost=attackDragGhostRef.current
    if(ghost)ghost.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,-75%)`
    // Target highlighting changes only when the hovered target changes.
    setAttackDrag(previous => previous && previous.target===target
      ? previous : {attackerId:pointer.attackerId,x,y,target})
  }

  const finishAttackDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
    const pointer = dragPointer.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    dragPointer.current = null
    attackDragLatest.current=null
    setAttackDrag(null)
    if (!pointer.moved) return
    // Pointer release may synthesize a click; never also select the attacker.
    suppressDraggedClick.current = true
    window.setTimeout(() => { suppressDraggedClick.current = false }, 0)
    if (cancelled || !onlineCanAct || game.winnerId !== null) return
    const attacker = currentPlayer.field.find(f => f.instanceId === pointer.attackerId)
    if (!attacker || !canFollowerAttack(attacker)) return
    const target = dragTargetAt(event.clientX, event.clientY, pointer.attackerId)
    if (!target) return
    if (target === 'leader') {
      if (online) onlineSend({ type: 'attackLeader', attackerId: pointer.attackerId })
      else animateAction(previous => attackLeader(previous, pointer.attackerId), 'リーダー攻撃', undefined, undefined, pointer.attackerId, 'leader')
    } else {
      if (online) onlineSend({ type: 'attackFollower', attackerId: pointer.attackerId, targetId: target })
      else animateAction(previous => attackFollower(previous, pointer.attackerId, target), 'フォロワー攻撃', undefined, undefined, pointer.attackerId, target)
    }
    resetSelection()
  }

  const handleSelectAttacker = (follower: Follower) => {
    if (!onlineCanAct || game.winnerId !== null) return
    if (!canFollowerAttack(follower)) return

    setSelectedHandIndex(null)
    setSelectedAttackerId(previous =>
      previous === follower.instanceId
        ? null
        : follower.instanceId
    )
  }

  const handleEnemyFollowerClick = (targetId: string) => {
    if (suppressDraggedClick.current || !onlineCanAct) return
    if (selectedHandIndex !== null) {
      const index = selectedHandIndex

      if (online) onlineSend({type:'play',handIndex:index,targetId})
      else animateAction(previous =>
        playCard(
          previous,
          previous.currentPlayerId,
          index,
          targetId
        ), `${getCard(currentPlayer.hand[index])?.name ?? 'カード'} をプレイ`, currentPlayer.hand[index])
      resetSelection()
      return
    }

    if (selectedAbility) {
      const { followerId, kind, firstTargetId } = selectedAbility
      const cardId = currentPlayer.field.find(f => f.instanceId === followerId)?.cardId
      if (cardId === 'C049' && kind === 'skill') {
        const candidates = opponent.field.filter(f => f.health > 0 &&
          !f.keywords.includes('stealth') && !f.keywords.includes('aura'))
        if (candidates.length >= 2 && !firstTargetId) {
          setSelectedAbility({ followerId, kind, firstTargetId: targetId })
          return
        }
        if (firstTargetId === targetId) return
        if (online) onlineSend({type:'ability',followerId,kind,targetId:firstTargetId ? `${firstTargetId}|${targetId}` : targetId})
        else animateAction(previous => activateAbility(
          previous, followerId, kind,
          firstTargetId ? `${firstTargetId}|${targetId}` : targetId
        ), '元素スキル：指定した対象に発動', cardId, kind)
      } else {
        if (online) onlineSend({type:'ability',followerId,kind,targetId})
        else animateAction(previous => activateAbility(previous, followerId, kind, targetId), '元素スキル・爆発の対象効果', cardId, kind)
      }
      resetSelection()
      return
    }

    if (!selectedAttackerId) return

    const attackerId = selectedAttackerId
    if (online) onlineSend({type:'attackFollower',attackerId,targetId})
    else animateAction(previous =>
      attackFollower(previous, attackerId, targetId)
    , 'フォロワー攻撃', undefined, undefined, attackerId, targetId)
    resetSelection()
  }

  const handleAttackLeader = () => {
    if (suppressDraggedClick.current || !selectedAttackerId || !onlineCanAct) return

    const attackerId = selectedAttackerId

    if (online) onlineSend({type:'attackLeader',attackerId})
    else animateAction(previous =>
      attackLeader(previous, attackerId)
    , 'リーダー攻撃', undefined, undefined, attackerId, 'leader')
    resetSelection()
  }

  /** One rotating emblem slot for a follower's independent combat abilities. */
  const followerEmblems = (cardId: string, keywords: readonly string[] = [], triggerActive = false) => {
    const card = getCard(cardId)
    const description = card?.description ?? ''
    const lastWord = keywords.includes('revive_same_name_lastword') ||
      (!keywords.includes('no_last_word') && (
      keywords.includes('lastword') ||
      keywords.includes('last_word') ||
      keywords.some(keyword => /(?:^on_destroy(?:_|$)|_on_destroy(?:_|$))/.test(keyword)) ||
      card?.effects?.some(effect => effect.trigger === 'on_destroy') ||
      description.includes('【ラストワード】')
    ))
    const guard = keywords.includes('guard')
    const bane = keywords.includes('bane') ||
      keywords.includes('lethal') ||
      keywords.includes('必殺') ||
      description.includes('【必殺】')
    // Check live keywords as well as the printed card description: buffs granted
    // by other cards do not rewrite the original card's description.
    const grantedTriggers = keywords.some(keyword =>
      keyword === 'raincutter_on_attack' ||
      keyword === 'attack_heal_2' ||
      keyword === 'nilou_engage_hydro' ||
      /(?:^on_attack(?:_|$)|_on_attack(?:_|$)|^on_turn_(?:start|end)(?:_|$)|_on_turn_(?:start|end)(?:_|$))/.test(keyword)
    )
    const triggered = grantedTriggers ||
      Boolean(card?.effects?.some(effect =>
        effect.trigger === 'turn_start' || effect.trigger === 'turn_end')) ||
      (cardId !== 'C124' &&
      /(?:ターン開始時|ターン終了時|攻撃時|交戦時|自分のターン開始時|自分のターン終了時|相手のターン開始時|相手のターン終了時|攻撃するたび|攻撃したとき|攻撃されるたび|反応を起こすたび|元素反応を起こすたび|シールドを獲得するたび)/.test(description))
    const emblems: Array<{key:string; label:string; content: ReactNode}> = []
    if (lastWord) emblems.push({key:'lastword',label:'ラストワード',content:
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 14a8 8 0 1 1 14 0l-2 2v4H7v-4l-2-2Z" />
        <circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/>
        <circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/>
        <path d="m12 14-1 2h2l-1-2ZM10 20v-2m4 2v-2"/>
      </svg>})
    if (guard) emblems.push({key:'guard',label:'守護',content:
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2 20 5v6c0 5-3 8-8 11-5-3-8-6-8-11V5l8-3Z"/>
        <path d="M12 6v12M8 11h8"/>
      </svg>})
    if (bane) emblems.push({key:'bane',label:'必殺',content:
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4c4 0 7 2 8 6-3-1-6-.5-8 2-1-3-1-5 0-8Z" fill="currentColor" fillOpacity=".28"/>
        <path d="M15 11 7 21M9 18l-4-2M14 4c4 0 7 2 8 6-3-1-6-.5-8 2"/>
      </svg>})
    if (triggered) emblems.push({key:'triggered',label:'自動発動能力',content:
      <span className="follower-emblem-flag" aria-hidden="true">🏳</span>})
    if (emblems.length === 0) return null
    return <span className="follower-emblems" aria-label={emblems.map(emblem => emblem.label).join('、')}>
      {emblems.map((emblem, index) => <span key={emblem.key}
        className={`follower-emblem follower-emblem--${emblem.key} ${emblem.key === 'triggered' && triggerActive ? 'follower-emblem--trigger-active' : ''} ${emblems.length > 1 ? 'follower-emblem--rotating follower-emblem--count-' + emblems.length : ''}`}
        style={emblems.length > 1 ? {
          animationDelay: `${index * 2}s`,
          animationDuration: `${emblems.length * 2}s`,
        } : undefined}
        title={emblem.label}>{emblem.content}</span>)}
    </span>
  }

  const renderFollower = (
    follower: Follower,
    isOpponent: boolean
  ) => {
    const card = getCard(follower.cardId)

    const canAttack =
      !isOpponent && onlineCanAct &&
      game.winnerId === null &&
      canFollowerAttack(follower)

    // Visual attack readiness follows the same target restrictions as actual combat.
    // Normal followers can attack leaders too after summoning sickness has ended.
    const canAttackLeaderNow = canAttack &&
      (!follower.keywords.includes('rush_only') || follower.keywords.includes('storm')) &&
      ((!isGuarded(opponent) || archonIgnoreGuard(currentPlayer)) || follower.keywords.includes('plunge_attack') || follower.keywords.includes('ignore_guard'))
    const canAttackFollowerNow = canAttack && opponent.field.some(target =>
      target.health > 0 &&
      !target.keywords.includes('intimidate') &&
      !target.keywords.includes('stealth') &&
      ((!isGuarded(opponent) || archonIgnoreGuard(currentPlayer)) || target.keywords.includes('guard') ||
        follower.keywords.includes('ignore_guard') ||
        follower.keywords.includes('plunge_attack'))
    )
    const attackReadyClass = canAttackLeaderNow ? 'attack-ready--leader'
      : canAttackFollowerNow ? 'attack-ready--follower' : ''

    const friendlyPlayId = selectedHandIndex === null
      ? undefined : currentPlayer.hand[selectedHandIndex]
    const friendlySkillId = selectedAbility
      ? currentPlayer.field.find(f => f.instanceId === selectedAbility.followerId)?.cardId
      : undefined
    const isFriendlyTarget = !isOpponent &&
      ((selectedHandIndex !== null &&
        ['C021', 'C044', 'C066', 'C081', 'C030', 'C116', 'C117', 'C121'].includes(friendlyPlayId ?? '') &&
        (friendlyPlayId !== 'C066' || card?.element === 'electro') &&
        (friendlyPlayId !== 'C081' || card?.element === 'anemo')) ||
       (selectedAbility?.kind === 'skill' && friendlySkillId === 'C066' &&
        card?.element === 'electro'))

    const isSelected =
      follower.instanceId === selectedAttackerId
    const canPinAbilitySource = !isOpponent && follower.health > 0
    const isPinnedAbilitySource = canPinAbilitySource && abilityFocus?.instanceId === follower.instanceId

    const dragAttacker = attackDrag
      ? currentPlayer.field.find(f => f.instanceId === attackDrag.attackerId)
      : undefined
    const isDragTarget = isOpponent && dragAttacker !== undefined &&
      canDragAttackFollower(dragAttacker, follower)
    const isTarget =
      isOpponent && onlineCanAct &&
      game.winnerId === null &&
      (selectedAttacker === undefined || (!isGuarded(opponent) || archonIgnoreGuard(currentPlayer)) ||
        follower.keywords.includes('guard') ||
        selectedAttacker.keywords.includes('plunge_attack') ||
        selectedAttacker.keywords.includes('ignore_guard')) &&
      (selectedAttacker !== undefined
        ? !follower.keywords.includes('intimidate') && !follower.keywords.includes('stealth')
        : selectedHandIndex !== null || selectedAbility !== null
          ? !follower.keywords.includes('aura') && !follower.keywords.includes('stealth')
          : false)

    return (
      <div key={follower.instanceId}
        data-pixi-id={follower.instanceId}
        data-pixi-summon-key={(isOpponent ? opponent.id : currentPlayer.id)+':'+follower.instanceId}
        className={['follower-wrapper',
          highlightedFollowers.has(follower.instanceId) ? 'battle-hit' : '',
          damagedFollowers.get(follower.instanceId)?.kind === 'damage' ? 'battle-damaged' : '',
          attackingFollowerId === follower.instanceId ? 'battle-attacker' : '',
          follower.aura.length ? 'follower-has-aura' : '',
          enteringPieces.has((isOpponent?opponent.id:currentPlayer.id)+':'+follower.instanceId)
            ? (isOpponent?'field-entering field-entering--opponent':'field-entering field-entering--self') : '',
          ].filter(Boolean).join(' ')}
        onMouseEnter={() => setInspectedCard({ kind: 'follower', instanceId: follower.instanceId })}
        onMouseLeave={() => setInspectedCard(null)}>
      {hitElements.has(follower.instanceId) && <span className={`elemental-hit elemental-hit--${hitElements.get(follower.instanceId)}`} aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => <i key={i} className="elemental-hit-particle" />)}
        <i className="elemental-hit-ring" />
      </span>}
      {damagedFollowers.has(follower.instanceId) && <span className={`battle-float-number battle-float-number--${damagedFollowers.get(follower.instanceId)!.kind}`} aria-label={`ダメージ・回復表示 ${damagedFollowers.get(follower.instanceId)!.amount}`}>
        {damagedFollowers.get(follower.instanceId)!.kind === 'heal' ? '+' : '−'}{damagedFollowers.get(follower.instanceId)!.amount}
      </span>}
      {follower.aura.length > 0 && <div className="follower-aura-icons"
        aria-label={`元素付着：${follower.aura.map(a=>a.element).join('、')}`}>
        {follower.aura.map((a,i)=><span key={i} className="aura-icon-holder">
          <ElementIcon element={a.element} size="md" />
        </span>)}
      </div>}
      <button
        type="button"
        data-attack-drop={isOpponent ? follower.instanceId : undefined}
        title={card?.name ?? '不明なカード'}
        className={[
          'field-card',
          `card-element--${card?.element ?? 'none'}`,
          `card-rarity--${card?.rarity ?? 'bronze'}`,
          canAttack ? 'can-attack' : '',
          attackReadyClass,
          follower.keywords.includes('stealth') ? 'field-card--stealth' : '',
          isSelected ? 'selected-card' : '',
          isTarget ? 'attack-target' : '',
          isDragTarget ? 'drag-attack-target' : '',
          attackDrag?.target === follower.instanceId ? 'drag-attack-hover' : '',
        ].filter(Boolean).join(' ')}
        aria-pressed={canPinAbilitySource ? isPinnedAbilitySource : undefined}
        data-ability-source={isPinnedAbilitySource ? 'selected' : undefined}
        disabled={!canPinAbilitySource && !canAttack && !isTarget && !isFriendlyTarget && !isDragTarget}
        onPointerDown={!isOpponent ? event => startAttackDrag(event, follower) : undefined}
        onPointerMove={!isOpponent ? moveAttackDrag : undefined}
        onPointerUp={!isOpponent ? event => finishAttackDrag(event) : undefined}
        onPointerCancel={!isOpponent ? event => finishAttackDrag(event, true) : undefined}
        draggable={false}
        onFocus={() => setInspectedCard({ kind: 'follower', instanceId: follower.instanceId })}
        onBlur={() => setInspectedCard(null)}
        onClick={() => {
          if (suppressDraggedClick.current) return
          if (isOpponent) {
            handleEnemyFollowerClick(follower.instanceId)
          } else if (isFriendlyTarget && selectedHandIndex !== null) {
            if (online) onlineSend({type:'play',handIndex:selectedHandIndex,targetId:follower.instanceId})
            else animateAction(previous => playCard(
              previous, previous.currentPlayerId,
              selectedHandIndex, follower.instanceId
            ), '味方フォロワーを指定してプレイ', currentPlayer.hand[selectedHandIndex])
            resetSelection()
          } else if (isFriendlyTarget && selectedAbility) {
            const { followerId, kind } = selectedAbility
            if (online) onlineSend({type:'ability',followerId,kind,targetId:follower.instanceId})
            else animateAction(previous => activateAbility(previous, followerId, kind, follower.instanceId), '味方フォロワーへの元素能力', currentPlayer.field.find(f => f.instanceId === followerId)?.cardId, kind)
            resetSelection()
          } else if (canPinAbilitySource && !selectedAbility) {
            // Click/tap pins the ability source; moving the pointer only previews cards.
            setAbilityFocusId(follower.instanceId)
            handleSelectAttacker(follower)
          }
        }}
      >
        {card && <>
          <CardArtwork cardId={card.id} name={card.name} className="card-artwork--field" />
          <CardRarityFrame rarity={card.rarity} element={card.element} />
        </>}
        {follower.keywords.includes('stealth') && <span className="stealth-mist" aria-hidden="true">
          <span className="stealth-mist-cloud stealth-mist-cloud--one" />
          <span className="stealth-mist-cloud stealth-mist-cloud--two" />
          <span className="stealth-mist-cloud stealth-mist-cloud--three" />
        </span>}
        <span className="field-keywords" aria-label="カード状態">
          {follower.keywords.includes('storm') && <span title="疾走" className="keyword-pill">疾</span>}
          {follower.keywords.includes('rush_only') && <span title="突進" className="keyword-pill">突</span>}
          {follower.keywords.includes('aura') && <span title="オーラ" className="keyword-pill">護</span>}
          {follower.keywords.includes('frozen') && <span title="凍結" className="keyword-pill keyword-pill--cryo">氷</span>}
          {follower.shield.normal > 0 && <span title={`通常シールド ${follower.shield.normal}`} className="keyword-pill">盾{follower.shield.normal}</span>}
          {follower.shield.crystallize > 0 && <span title={`結晶シールド ${follower.shield.crystallize}`} className="keyword-pill">晶{follower.shield.crystallize}</span>}

        </span>

        <span className="follower-stats"><b className="stat-attack">{follower.attack}</b><b className="stat-health">{follower.health}</b></span>
        {followerEmblems(follower.cardId, follower.keywords, activeTriggerSourceId === follower.instanceId)}

      </button>
      </div>
    )
  }

  const renderField = (
    player: typeof currentPlayer,
    isOpponent: boolean
  ) => {
    const followers = player.field
    const beforeDeaths = deathPreviousFields.get(player.id)
    const currentById = new Map(followers.map(f => [f.instanceId, f]))
    const previousIds = new Set(beforeDeaths?.map(f => f.instanceId) ?? [])
    const visibleFollowers = beforeDeaths
      ? [
          ...beforeDeaths.map(before => ({
            follower: currentById.get(before.instanceId) ?? before,
            dying: !currentById.has(before.instanceId),
          })),
          ...followers.filter(f => !previousIds.has(f.instanceId)).map(f => ({ follower: f, dying: false })),
        ]
      : followers.map(f => ({ follower: f, dying: false }))
    const amulets = player.amulets ?? []
    return <div className={['card-slot', !isOpponent && handDrag ? 'hand-play-drop-zone' : '',
        !isOpponent && handDrag?.overField ? 'hand-play-drop-hover' : ''].filter(Boolean).join(' ')}
      data-hand-play-zone={!isOpponent ? 'self' : undefined}
      aria-label={`場：フォロワー${followers.length}体・アミュレット${amulets.length}枚`}>
      {visibleFollowers.length + amulets.length === 0
        ? 'カード配置エリア'
        : <>
          {visibleFollowers.map(({ follower, dying }) => {
            if (!dying) return renderFollower(follower, isOpponent)
            const card = getCard(follower.cardId)
            const element = playback
              ? hitElementForPlayback(playback.frames, playback.index, player.id,
                  playback.attackerId, playback.playedCard?.cardId)
              : null
            return <div key={`${follower.instanceId}-destroy-${playback?.index}`}
              className="follower-wrapper battle-destroying" data-pixi-id={follower.instanceId} aria-hidden="true"
              style={{ animationDuration: `${playbackDelay}ms` }}>
              {element && <span className={`elemental-hit elemental-hit--${element}`}>
                {Array.from({ length: 7 }, (_, i) => <i key={i} className="elemental-hit-particle" />)}
                <i className="elemental-hit-ring" />
              </span>}
              <span className="battle-destruction-flash" />
              <div className={['field-card', `card-element--${card?.element ?? 'none'}`,
                `card-rarity--${card?.rarity ?? 'bronze'}`].join(' ')}>
                {card && <>
                  <CardArtwork cardId={card.id} name={card.name} className="card-artwork--field" />
                  <CardRarityFrame rarity={card.rarity} element={card.element} />
                </>}
                <span className="follower-stats">
                  <b className="stat-attack">{follower.attack}</b>
                  <b className="stat-health">{follower.health}</b>
                </span>
              </div>
            </div>
          })}
          {amulets.map(amulet => {
            const card = getCard(amulet.cardId)
            return <div className={[
              'follower-wrapper',
              enteringPieces.has(player.id+':'+amulet.instanceId)
                ? (isOpponent?'field-entering field-entering--opponent':'field-entering field-entering--self') : '',
            ].filter(Boolean).join(' ')} key={amulet.instanceId}
              onMouseEnter={() => setInspectedCard({ kind: 'amulet', instanceId: amulet.instanceId })}
              onMouseLeave={() => setInspectedCard(null)}>
              <div className={['field-card','amulet-card',
                `card-element--${card?.element ?? 'none'}`,
                `card-rarity--${card?.rarity ?? 'bronze'}`].join(' ')}>
                <CardRarityFrame rarity={card?.rarity ?? 'bronze'} element={card?.element} variant="amulet" />
                <span className="amulet-card-portrait amulet-art-mask">
                  <CardArtwork cardId={amulet.cardId} name={card?.name ?? amulet.cardId} className="card-artwork--field" />
                </span>
                {followerEmblems(amulet.cardId)}
                <span className="amulet-countdown" title={`残り${amulet.turnsRemaining}ターン`}>{amulet.turnsRemaining >= 1 && amulet.turnsRemaining <= 20 ? String.fromCharCode(0x2460 + amulet.turnsRemaining - 1) : String(amulet.turnsRemaining)}</span>
              </div>
            </div>
          })}
        </>}
    </div>
  }

  const libraryFromCardMenu = !online && !matchStarted && entrancePage === 'cards'
  if (showCardLibrary || libraryFromCardMenu) {
    return <Suspense fallback={<div role="status">カード一覧を読み込み中…</div>}><CardLibrary
      onBack={libraryFromCardMenu ? returnToCardMenu : () => setShowCardLibrary(false)}
      backLabel={libraryFromCardMenu ? 'カード管理へ戻る' : '対戦画面へ戻る'} /></Suspense>
  }

  if (!online && showDeckManager && !matchStarted) {
    return <Suspense fallback={<div role="status">デッキを読み込み中…</div>}><DeckManager key={entrancePage} mode={entrancePage === 'register' ? 'register' : 'review'}
      savedDecks={savedDecks} onChange={setSavedDecks} onBack={returnToCardMenu} /></Suspense>
  }

  // Keep the online lobby mounted while the deck editor is open.
  // Its room code, Firebase polling and participant role must survive navigation.
  if (!online && showFriendLobby && !matchStarted) {
    return <>
      <div style={{ display: editingPlayer !== null ? 'none' : undefined }}>
        <Suspense fallback={<div role="status">フレンド対戦を読み込み中…</div>}>
        <FriendRoomLobby onBack={returnToBattleMenu}
          deck={decks[0]} onEditDeck={() => setEditingPlayer(0)} onReviewDeck={() => setReviewingPlayer(0)}
          savedDecks={savedDecks} onSelectSavedDeck={deck => updateDeck(0, deck)}
          renderOnlineBattle={(match, pending, onAction, onMulligan, onLeave) => <App online={{match,pending,onAction,onMulligan,onLeave}} />} />
        </Suspense>
      </div>
      {reviewingPlayer !== null && <Suspense fallback={null}><DeckReviewDialog
        name="フレンド対戦：自分のデッキ" deck={decks[reviewingPlayer]} onClose={() => setReviewingPlayer(null)}
      /></Suspense>}
      {editingPlayer !== null && <Suspense fallback={<div role="status">デッキ編集を読み込み中…</div>}><DeckBuilder
        title="フレンド対戦：自分のデッキ"
        deck={decks[editingPlayer]}
        onChange={deck => updateDeck(editingPlayer, deck)}
        onBack={() => setEditingPlayer(null)}
      /></Suspense>}
    </>
  }

  if (!online && editingPlayer !== null) {
    return <Suspense fallback={<div role="status">デッキ編集を読み込み中…</div>}><DeckBuilder title={editingPlayer === 0 ? '空（自分）' : '蛍（CPU）'}
      deck={decks[editingPlayer]} onChange={deck => updateDeck(editingPlayer, deck)}
      onBack={() => setEditingPlayer(null)} /></Suspense>
  }

  if (!online && !matchStarted && (entrancePage === 'title' || entrancePage === 'home' || entrancePage === 'battle-menu' || entrancePage === 'card-menu')) {
    return <GameEntrance screen={entrancePage} onStart={returnHome}
      onTitle={() => setEntrancePage('title')} onNavigate={setEntrancePage} />
  }

  if (!online && !matchStarted) {
    const errors = decks.map(validateDeck)
    return <div className="game">
      <header className="game-header">
        <h1>七聖召喚EX</h1><span>CPU対戦</span>
        <div className="deck-setup-header-actions">
          <button type="button" data-sfx="back" onClick={returnToBattleMenu}>対戦メニューへ戻る</button>
        </div>
      </header>
      <main className="deck-setup">
        <h2>デッキを選択</h2>
        <p>各プレイヤーの40枚デッキを編集できます。使用元素は最大3種類、無元素は自由に採用可能、同じカードは3枚までです。</p>
        <div className="deck-setup-grid">
          {decks.map((deck, index) => <section key={index} className="deck-setup-card">
            <h3 className="deck-setup-player">
              <span className="deck-setup-avatar" aria-label={index === 0 ? '空' : '蛍'}>
                <img
                  src={`${import.meta.env.BASE_URL}images/travelers/${index === 0 ? 'aether-icon.webp' : 'lumine-icon.webp'}`}
                  alt={index === 0 ? '空' : '蛍'}
                  onError={event => { event.currentTarget.style.display = 'none' }}
                />
                <span aria-hidden="true">{index === 0 ? '空' : '蛍'}</span>
              </span>
              <span>{index === 0 ? '空' : '蛍'}（{index === 0 ? '自分' : '相手'}）</span>
            </h3>
            <strong>{deck.cards.length} / 40枚</strong>
            <div className="deck-setup-elements">
              <span>元素：</span>
              {deck.elements.length
                ? <span className="deck-setup-element-icons">
                    {deck.elements.map(element =>
                      <ElementIcon key={element} element={element} size="md" />
                    )}
                  </span>
                : <span>未選択</span>}
            </div>
            {errors[index].length === 0
              ? <p className="deck-setup-valid">構築完了</p>
              : <p className="deck-setup-warning">{errors[index][0]}</p>}
            <div className="deck-setup-choices">
              <SavedDeckPicker savedDecks={savedDecks} onSelect={chosen => updateDeck(index as 0 | 1, chosen)} />
              <button type="button" onClick={() => setReviewingPlayer(index as 0 | 1)}>今のデッキを確認</button>
              <button type="button" onClick={() => setEditingPlayer(index as 0 | 1)}>
                その場で作成・編集
              </button>
            </div>
          </section>)}
        </div>
        <button type="button" className="end-turn deck-start" data-sfx="enter"
          disabled={errors.some(items => items.length > 0)} onClick={beginMatch}>
          この2つのデッキでCPU対戦開始
        </button>
        <p className="deck-setup-note">対戦用デッキの編集内容と登録済みデッキは、このブラウザ内にそれぞれ保存されます。対戦開始後は再度デッキ選択画面に戻れます。</p>
        {reviewingPlayer !== null && <Suspense fallback={null}><DeckReviewDialog
          name={reviewingPlayer === 0 ? '空（自分）のデッキ' : '蛍（CPU）のデッキ'}
          deck={decks[reviewingPlayer]} onClose={() => setReviewingPlayer(null)}
          onEdit={() => { setEditingPlayer(reviewingPlayer); setReviewingPlayer(null) }}
        /></Suspense>}
      </main>
    </div>
  }

  // In local play, show the newly dealt hand before the next player's
  // mulligan (or the first turn). The opponent's hand is never revealed online.
  if (!online && mulliganReveal) {
    return <div className="game">
      <main className="mulligan-result-scene" role="status" aria-live="polite">
        <h2>{mulliganReveal.playerName} のマリガン結果</h2>
        <p>確定した手札</p>
        <MulliganSwapCards reveal={mulliganReveal} />
        <p className="mulligan-result-note">まもなく次の画面へ進みます</p>
      </main>
    </div>
  }

  if (!online && game.phase === 'mulligan') {
    return (
      <div className="game">
        <header className="game-header">
          <h1>七聖召喚EX</h1>
          <span>ゲーム準備</span>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" data-sfx="open" onClick={() => setShowCardLibrary(true)}>
              カード一覧
            </button>
            <button type="button" onClick={() => { setMatchStarted(false); resetSelection() }}>
              デッキ選択へ戻る
            </button>
            <button type="button" data-ui-tone="danger" onClick={handleReset}>
              ゲームリセット
            </button>
          </div>
        </header>

        <main className="mulligan-scene">
          <h2>{currentPlayer.name} のマリガン</h2>

          <p>交換したいカードを選択してください。</p>
          <p>
            選択枚数：{mulliganSelection.length} / 4
          </p>

          <div className="mulligan-cards">
            {currentPlayer.hand.map((cardId, index) => {
              const card = getCard(cardId)
              if (!card) return null

              const selected =
                mulliganSelection.includes(index)

              return (
                <button
                  type="button"
                  key={index}
                  aria-pressed={selected}
                  onClick={() =>
                    handleToggleMulligan(index)
                  }
                  className={[
                    'mulligan-card', `card-element--${card.element}`,
                    `card-rarity--${card.rarity}`, selected ? 'selected' : '',
                  ].filter(Boolean).join(' ')}
                >
                  <CardTile card={card} />
                  <span className="mulligan-choice">
                    {selected ? '交換する ✓' : 'キープ'}
                  </span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="end-turn mulligan-confirm" data-sfx="confirm"
            onClick={handleConfirmMulligan}
          >
            {mulliganSelection.length === 0
              ? 'すべてキープして確定'
              : `${mulliganSelection.length}枚交換して確定`}
          </button>

          <p style={{ marginTop: 25 }}>
            デッキ残数：{currentPlayer.deck.length}枚
          </p>
        </main>
      </div>
    )
  }

  const battleHistorySelfId=online?game.players[online.match.seat].id:game.players[0].id
  const battleHistoryEvents: BattleHistoryEvent[]=!battleLogOpen ? [] : online
    ? (online.match.history??[]).map(event=>{
      const frames=event.frames.map(frame=>({
        label:frame.label,
        state:projectOnlineSnapshot(frame.state,online.match.seat),
        ...(frame.triggerSourceId ? {triggerSourceId:frame.triggerSourceId} : {}),
        ...(frame.handAddition ? {handAddition:frame.handAddition} : {}),
      }))
      const first=frames[0]?.state??game
      const last=frames[frames.length-1]?.state??first
      return {
        id:`online-${event.revision}`,
        turn:first.turn,actorId:event.actorId,title:event.title,
        playedCardId:event.playedCardId,
        before:first,after:last,frames,
      }
    })
    : localBattleLog
  const battlePlayedCards:HistoryCardEntry[]=battleHistoryEvents.flatMap(event=>
    event.playedCardId && getCard(event.playedCardId)
      ? [{id:event.id,cardId:event.playedCardId,ownerId:event.actorId,turn:event.turn}]
      : [])
  const battleDestroyedCards:HistoryCardEntry[]=battleHistoryEvents.flatMap(historyDestroyedCards)

  return (
    <div ref={battleScreenRef}
      className={['game','game--battle','game--battle-fit',handOpen ? 'game--hand-open' : '',playback ? 'game--animating' : ''].filter(Boolean).join(' ')}
      onClick={event => {
        const target = event.target
        if (!(target instanceof Element)) return
        // Blank-space clicks cancel a pending fanfare/spell/ability target.
        // Interactive controls, followers and leader targets must still work.
        const isBlank = !target.closest(
          'button, a, input, select, textarea, [role="button"], [role="dialog"], ' +
          '.follower-wrapper, [data-attack-drop], .battle-targeting-card'
        )
        if (isBlank && (selectedHandIndex !== null || selectedAbility !== null || selectedAttackerId !== null)) {
          // Clicking an empty board area also cancels a click-selected attack.
          // Actual follower/leader targets and drag attacks are handled elsewhere.
          playGameSound('cancel', 0, true)
          setSelectedAttackerId(null)
          setSelectedHandIndex(null)
          setSelectedAbility(null)
          setExpandedHandIndex(null)
          setInspectedCard(null)
        }
        // Preserve the existing blank-field click behaviour for the hand.
        if (handOpen && isBlank && target.closest('.field')) {
          setHandOpen(false)
          setExpandedHandIndex(null)
          setInspectedCard(null)
        }
      }}>
      <Suspense fallback={null}>
        <PixiBattleOverlay cue={playback && playback.index > 0 ? playback.frames[playback.index] : null} frameDuration={online ? Math.min(playbackDelay, 300) : playbackDelay} summoningKeys={enteringPieces} />
      </Suspense>
      {turnAnnouncement && <div key={turnAnnouncement.id} className={`turn-announcement turn-announcement--${turnAnnouncement.own ? 'own' : 'opponent'}`}
        role="status" aria-live="polite" aria-atomic="true">
        <div className="turn-announcement-panel">
          <span className="turn-announcement-label">TURN START · {turnAnnouncement.playerName}</span>
          <strong>{turnAnnouncement.own ? 'あなたのターンです' : '相手のターンです'}</strong>
          <span className="turn-announcement-ornament">✦ ───────── ✦</span>
        </div>
      </div>}
      {activeHandFrame && isAbilityCue(activeHandFrame) && !turnAnnouncement &&
        <div key={playback?.index} className="battle-ability-announcement" role="status">
          {activeHandFrame.label.slice('【発動】'.length)}
        </div>}
      {handDrag && getCard(currentPlayer.hand[handDrag.handIndex] ?? '') &&
        <div ref={handDragGhostRef} className="hand-drag-ghost" aria-hidden="true"
          style={{ transform:`translate3d(${handDrag.x}px,${handDrag.y}px,0) translate(-50%,-75%)` }}>
          <CardPreviewArtwork card={getCard(currentPlayer.hand[handDrag.handIndex])!} />
          <span data-drag-label>{handDrag.overField ? '離してプレイ' : '自分の場へドラッグ'}</span>
        </div>}
      {attackDrag && getCard(currentPlayer.field.find(f => f.instanceId === attackDrag.attackerId)?.cardId ?? '') &&
        <div ref={attackDragGhostRef} className="attack-drag-ghost" aria-hidden="true"
          style={{ transform:`translate3d(${attackDrag.x}px,${attackDrag.y}px,0) translate(-50%,-75%)` }}>
          <CardArtwork
            cardId={currentPlayer.field.find(f => f.instanceId === attackDrag.attackerId)!.cardId}
            name={getCard(currentPlayer.field.find(f => f.instanceId === attackDrag.attackerId)!.cardId)?.name ?? ''} />
          <span>攻撃対象へドラッグ</span>
        </div>}
      {playedCardNotice &&
        // The online opponent's played card is public; local play shows either side.
        (!online || playedCardNotice.actorId !== online.match.players[online.match.seat].id) &&
        getCard(playedCardNotice.cardId) && <aside key={playedCardNotice.key}
          className={['opponent-card-reveal', playedCardNotice.abilityKind
            ? `opponent-ability-reveal opponent-ability-reveal--${playedCardNotice.abilityKind}` : ''].join(' ')}
          role="status"
          aria-label={playedCardNotice.abilityKind ? '元素能力の発動' : 'プレイしたカード'}>
          <span className="opponent-card-reveal-caption">
            {playedCardNotice.abilityKind === 'skill' ? 'ELEMENTAL SKILL'
              : playedCardNotice.abilityKind === 'burst' ? 'ELEMENTAL BURST' : 'PLAYED CARD'}
          </span>
          <div className={`opponent-card-reveal-art card-element--${getCard(playedCardNotice.cardId)?.element ?? 'none'}`}>
            <CardPreviewArtwork card={getCard(playedCardNotice.cardId)!} framed />
          </div>
          <strong>{getCard(playedCardNotice.cardId)?.name}</strong>
          {playedCardNotice.abilityKind ? <span className="opponent-card-reveal-detail opponent-ability-name">
            {playedCardNotice.abilityKind === 'skill' ? '元素スキル' : '元素爆発'}：
            {playedCardNotice.abilityKind === 'skill'
              ? getCard(playedCardNotice.cardId)?.elementalSkill?.name ?? '元素スキル'
              : getCard(playedCardNotice.cardId)?.elementalBurst?.name ?? '元素爆発'}
          </span> : <span className="opponent-card-reveal-detail">
            {getCard(playedCardNotice.cardId)?.cost} PP · {
              getCard(playedCardNotice.cardId)?.type === 'follower' ? 'フォロワー'
                : getCard(playedCardNotice.cardId)?.type === 'spell' ? 'スペル' : 'アミュレット'}
          </span>}
        </aside>}
      {online && mulliganReveal && <div className="online-mulligan-overlay mulligan-result-overlay"
        role="status" aria-live="polite">
        <div className="online-mulligan-dialog mulligan-result-dialog">
          <h2>マリガン結果</h2>
          <p>あなたの確定した手札</p>
          <MulliganSwapCards reveal={mulliganReveal} />
          <p className="mulligan-result-note">
            {online.match.phase === 'mulligan' ? '相手のマリガン確定を待っています' : 'まもなく対戦が始まります'}
          </p>
        </div>
      </div>}
      {online?.match.phase === 'mulligan' && !mulliganReveal && <div className="online-mulligan-overlay" role="dialog" aria-modal="true" aria-label="マリガン">
        <div className="online-mulligan-dialog">
          <h2>{currentPlayer.name} のマリガン</h2>
          <p>両プレイヤーが対戦画面で同時にマリガンします。</p>
          <p>空：{online.match.mulliganReady?.[0] ? '確定済み' : '選択中'}　蛍：{online.match.mulliganReady?.[1] ? '確定済み' : '選択中'}</p>
          {!online.match.mulliganReady?.[online.match.seat] ? <>
            <p>交換したいカードを選択してください。（{onlineMulliganSelection.length} / 4枚）</p>
            <div className="mulligan-cards">
              {currentPlayer.hand.map((cardId, index) => {
                const card = getCard(cardId)
                if (!card) return null
                const selected = onlineMulliganSelection.includes(index)
                return <button type="button" key={index} disabled={online.pending}
                  aria-pressed={selected}
                  className={['mulligan-card', `card-element--${card.element}`,
                    `card-rarity--${card.rarity}`, selected ? 'selected' : ''].join(' ')}
                  onClick={() => setOnlineMulliganSelection(previous => previous.includes(index)
                    ? previous.filter(i => i !== index) : [...previous, index])}>
                  <CardTile card={card} />
                  <span className="mulligan-choice">{selected ? '交換する ✓' : 'キープ'}</span>
                </button>
              })}
            </div>
            <button type="button" className="end-turn mulligan-confirm" data-sfx="confirm" disabled={online.pending}
              onClick={() => {
                onlineMulliganDraft.current = {
                  originalHand: [...currentPlayer.hand],
                  replacedIndices: [...onlineMulliganSelection],
                }
                online.onMulligan([...onlineMulliganSelection])
              }}>
              {onlineMulliganSelection.length ? `${onlineMulliganSelection.length}枚交換して確定` : 'すべてキープして確定'}
            </button>
          </> : <div className="online-mulligan-waiting" role="status">
            マリガン確定済み。相手のマリガン完了を待っています。
          </div>}
        </div>
      </div>}
      {drawFlights.length>0&&<div className="battle-draw-layer" aria-hidden="true">
        {drawFlights.map(flight=><div key={flight.id}
          className={['battle-draw-flight', !flight.isSelf && 'battle-draw-flight--opponent',
            flight.addedSlot !== undefined && 'battle-draw-flight--addition',
            flight.overflow && 'battle-draw-flight--overflow'].filter(Boolean).join(' ')}
          style={{
            left:flight.x,top:flight.y,
            '--draw-dx':`${flight.dx}px`,
            '--draw-dy':`${flight.dy}px`,
            '--draw-mid-x':`${flight.midX}px`,
            '--draw-mid-y':`${flight.midY}px`,
            animationDelay:`${flight.delay}ms`,
          } as CSSProperties}>
          <div className={flight.isSelf && flight.cardId ? 'battle-draw-card battle-draw-card--revealed' : 'battle-draw-card'}>
            {!(flight.isSelf && flight.cardId) && <div className="battle-draw-card-back" />}
            {flight.isSelf && flight.cardId && <div className="battle-draw-card-front">
              {getCard(flight.cardId)
                ? <CardPreviewArtwork card={getCard(flight.cardId)!} framed priority />
                : <CardArtwork cardId={flight.cardId} name="" priority />}
              <div className="battle-draw-card-name">{getCard(flight.cardId)?.name}</div>
            </div>}
          </div>
          {flight.isSelf && flight.addedSlot !== undefined && <span className="battle-hand-add-label">手札に追加</span>}
          {flight.overflowLabelCount && <span className="battle-overflow-label">
            手札上限：{flight.overflowLabelCount}枚を墓場へ
          </span>}
        </div>)}
      </div>}
      <div className="battle-opponent-hand" aria-label={`相手の手札 ${opponent.hand.length}枚`}>
        {opponent.hand.map((_, index) => <span key={index}
          className={['battle-opponent-card-back',
            hiddenOpponentDraws.has(index) ? 'draw-pending' : '',
          ].filter(Boolean).join(' ')} aria-hidden="true" />)}
      </div>
      <header className="game-header game-header--battle">
        <div className="game-brand"><span className="brand-crest">✦</span><span><strong>七聖召喚EX</strong><small>ELEMENTAL DUEL</small></span></div>
        <span className="turn-counter" data-turn-side={shownGame.currentPlayerId === currentPlayer.id ? 'self' : 'opponent'}>
          <small>ターン</small><strong>{shownGame.turn}</strong>
          <span className="battle-turn-owner">{shownGame.winnerId !== null ? '対戦終了' : shownGame.currentPlayerId === currentPlayer.id ? '自分の番' : '相手の番'}</span>
        </span>
        <button type="button" className="battle-log-quick" data-sfx="open"
          aria-label="対戦ログを表示" aria-expanded={battleLogOpen} aria-controls="battle-log-panel"
          onClick={() => setBattleLogOpen(previous => !previous)}>ログ</button>
        <button type="button" className="battle-menu-toggle" aria-expanded={battleMenuOpen}
          aria-controls="battle-options" onClick={() => setBattleMenuOpen(open => !open)}>
          {battleMenuOpen ? '閉じる' : 'メニュー'}
        </button>
        <div id="battle-options" className="battle-header-actions" data-open={battleMenuOpen}>
          <GameSoundControl />
          <BattleMusicControl />
          <RulesHelp inline />
          <button type="button" className="battle-fullscreen-toggle"
            onClick={toggleBattleFullscreen}
            aria-pressed={battleFullscreen}
            title={battleFullscreen ? 'フルスクリーンを解除（Escでも解除可）' : 'フルスクリーンで対戦する'}>
            {battleFullscreen ? '⤢ 通常表示' : '⛶ フルスクリーン'}
          </button>
          <button type="button" data-sfx="open" onClick={() => setShowCardLibrary(true)}>
            カード一覧
          </button>
          <button type="button" onClick={() => {
            if (online) online.onLeave()
            else { setMatchStarted(false); resetSelection() }
          }}>
            {online ? 'ロビーへ戻る' : 'デッキ選択へ戻る'}
          </button>
          {!online && <button type="button" data-ui-tone="danger" onClick={handleReset}>
            ゲームリセット
          </button>}
        </div>
      </header>

      <div className="battle-log-dock">
        <button type="button" className="battle-log-toggle" data-sfx="open"
          aria-label="対戦ログを表示" aria-expanded={battleLogOpen}
          aria-controls="battle-log-panel"
          onClick={() => setBattleLogOpen(previous => !previous)}>
          <span aria-hidden="true">☷</span><small>ログ</small>
        </button>
      </div>
      {battleLogOpen && <div className="battle-log-backdrop"
        onMouseDown={event=>{if(event.target===event.currentTarget)setBattleLogOpen(false)}}>
        <section id="battle-log-panel" className="battle-log-dialog" role="dialog"
          aria-modal="true" aria-label="バトルログ">
          <div className="battle-log-dialog-head">
            <h2>バトルログ</h2>
            <button type="button" className="battle-log-close" data-sfx="back"
              aria-label="ログを閉じる" onClick={()=>setBattleLogOpen(false)}>×</button>
          </div>
          <nav className="battle-log-tabs" aria-label="ログの種類">
            {([['log','ログ'],['play','プレイ'],['destroy','破壊'],['details','詳細情報']] as const).map(([key,label])=>
              <button key={key} type="button" aria-pressed={battleLogTab===key}
                className={battleLogTab===key?'active':''}
                onClick={()=>setBattleLogTab(key)}>{label}</button>)}
          </nav>
          {(battleLogTab==='play'||battleLogTab==='destroy')&&
            <nav className="battle-log-side-tabs" aria-label="プレイヤーの切り替え">
              <button type="button" aria-pressed={battleLogSide==='self'}
                className={battleLogSide==='self'?'active':''}
                onClick={()=>setBattleLogSide('self')}>
                自分の{battleLogTab==='play'?'プレイした':'破壊された'}カード
              </button>
              <button type="button" aria-pressed={battleLogSide==='opponent'}
                className={battleLogSide==='opponent'?'active':''}
                onClick={()=>setBattleLogSide('opponent')}>
                相手の{battleLogTab==='play'?'プレイした':'破壊された'}カード
              </button>
            </nav>}
          <div className="battle-log-dialog-scroll">
            {battleLogTab==='log' && <div className="battle-log-timeline">
              {battleHistoryEvents.length===0&&<p className="battle-log-empty">まだ行動履歴はありません。</p>}
              {[...battleHistoryEvents].reverse().map(event=><div key={event.id}
                className={`battle-log-event ${event.actorId===battleHistorySelfId?'battle-log-event--self':'battle-log-event--enemy'}`}>
                <div className="battle-log-event-meta">
                  <span>ROUND {event.turn}</span>
                  <span>{event.actorId===battleHistorySelfId?'自分':'相手'}</span>
                </div>
                <div className="battle-log-event-text">
                  <span>{event.title}</span>
                  {event.playedCardId&&getCard(event.playedCardId)&&
                    <CardPreviewArtwork card={getCard(event.playedCardId)!} />}
                </div>
                {event.frames.length>0&&<div className="battle-log-event-details">
                  {event.frames.map((frame,i)=><div key={i}>{frame.label}</div>)}
                  {event.after.players.map(player => {
                    const before = event.before.players.find(old => old.id === player.id)
                    const overflow = (player.overflowDrawCount ?? 0) - (before?.overflowDrawCount ?? 0)
                    const summary = `${player.name}：手札上限のため${overflow}枚を墓場へ`
                    return overflow > 0 && !event.frames.some(frame => frame.label.includes(summary))
                      ? <div key={player.id}>{summary}</div> : null
                  })}
                </div>}
              </div>)}
            </div>}
            {(battleLogTab==='play'||battleLogTab==='destroy')&&
              <div className="battle-log-card-groups">
                {(() => {
                  const ownId=battleHistorySelfId
                  const wanted=battleLogSide==='self'?ownId:game.players.find(p=>p.id!==ownId)?.id
                  const list=(battleLogTab==='play'?battlePlayedCards:battleDestroyedCards)
                    .filter(entry=>entry.ownerId===wanted&&getCard(entry.cardId))
                  const costs=[...new Set(list.map(entry=>getCard(entry.cardId)!.cost))].sort((a,b)=>a-b)
                  if(list.length===0)return <p className="battle-log-empty">該当するカードはありません。</p>
                  return costs.map(cost=><section key={cost} className="battle-log-cost-group">
                    <h3>COST {cost}</h3>
                    {[...new Set(list.filter(entry=>getCard(entry.cardId)?.cost===cost).map(entry=>entry.cardId))]
                      .map(cardId=>{
                        const card=getCard(cardId)!
                        const count=list.filter(entry=>entry.cardId===cardId).length
                        return <div className={`battle-log-card-row ${battleLogSide==='self'?'battle-log-card-row--self':'battle-log-card-row--enemy'}`}
                          key={cardId}>
                          <span>{card.name}</span>
                          <CardPreviewArtwork card={card} />
                          <b>×{count}</b>
                        </div>
                      })}
                  </section>)
                })()}
              </div>}
            {battleLogTab==='details'&&<div className="battle-log-details">
              {online && <small className="online-build-marker" title="オンライン対戦画面のビルド識別子">ONLINE UI 20261116-B</small>}
              {game.players.map(player=><section key={player.id}>
                <h3>{player.id===battleHistorySelfId?'自分':'相手'} — {player.name}</h3>
                <div><span>リーダー体力</span><strong>{player.leaderHealth} / {player.leaderMaxHealth}</strong></div>
                <div><span>残りデッキ</span><strong>{player.deck.length}枚</strong></div>
                <div><span>手札</span><strong>{player.hand.length}枚</strong></div>
                <div><span>墓場</span><strong>{player.graveyard.length}枚</strong></div>
                <div><span>場のフォロワー</span><strong>{player.field.length}体</strong></div>
                <div><span>アミュレット</span><strong>{player.amulets?.length??0}枚</strong></div>
                <div><span>PP</span><strong>{player.pp} / {player.maxPp}</strong></div>
                <div><span>元素エネルギー</span><strong>{player.energy} / 5</strong></div>
              </section>)}
            </div>}
          </div>
          {playback&&<div className="battle-log-playback">
            <span>演出 {playback.index+1}/{playback.frames.length}</span>
            <label>再生速度
              <select value={playbackDelay} onChange={e=>setPlaybackDelay(Number(e.target.value) as 450|900|1500)}>
                <option value={1500}>ゆっくり</option>
                <option value={900}>標準</option>
                <option value={450}>速い</option>
              </select>
            </label>
            <button type="button" onClick={skipPlayback}>スキップ</button>
          </div>}
        </section>
      </div>}
      {winner && (
        <div className="winner-banner">
          {winner.name} の勝利！
        </div>
      )}

      <section className="player opponent">
        <div className="player-side-label">
          <span className="side-label-dot" /> 相手 <strong>{opponent.name}</strong>{!online && <small> CPU</small>}

        </div>
        <button
          type="button"
          key={highlightedLeaders.has(opponent.id) ? `opponent-hit-${playback?.index}` : 'opponent-leader'}
          className={[
            'leader',
            'leader-button',
            highlightedLeaders.has(opponent.id) ? 'leader-hit' : '',
            damagedLeaders.get(opponent.id)?.kind === 'damage' ? 'leader-damaged' : '',
            selectedAttacker ? 'attack-target' : '',
            attackDrag && currentPlayer.field.some(f => f.instanceId === attackDrag.attackerId &&
              canDragAttackLeader(f)) ? 'drag-attack-target' : '',
            attackDrag?.target === 'leader' ? 'drag-attack-hover' : '',
          ].filter(Boolean).join(' ')}
          data-pixi-id={opponent.id}
          data-attack-drop="leader"
          disabled={
            (!selectedAttacker && !attackDrag) || !onlineCanAct ||
            game.winnerId !== null ||
            (selectedAttacker ? !canDragAttackLeader(selectedAttacker) :
              !currentPlayer.field.some(f => f.instanceId === attackDrag?.attackerId &&
                canFollowerAttack(f) && canDragAttackLeader(f)))
          }
          onClick={handleAttackLeader}
        >
          {(opponent.leaderAura?.length ?? 0) > 0 && <span className="leader-aura-status" aria-label={`リーダー元素付着：${opponent.leaderAura?.map(a => a.element).join('、')}`}>
            {opponent.leaderAura?.map((a, i) =>
              <span key={i} className="aura-icon-holder">
                <ElementIcon element={a.element} size="sm" />
              </span>)}
          </span>}
          {hitElements.has(opponent.id) && <span className={`elemental-hit elemental-hit--${hitElements.get(opponent.id)}`} aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => <i key={i} className="elemental-hit-particle" />)}
            <i className="elemental-hit-ring" />
          </span>}
          {damagedLeaders.has(opponent.id) && <span className={`battle-float-number battle-float-number--${damagedLeaders.get(opponent.id)!.kind}`}>
            {damagedLeaders.get(opponent.id)!.kind === 'heal' ? '+' : '−'}{damagedLeaders.get(opponent.id)!.amount}
          </span>}
          <span className="leader-avatar" aria-hidden="true">
            <img src={`${import.meta.env.BASE_URL}images/travelers/${opponent.id === 'player1' ? 'aether-icon.webp' : 'lumine-icon.webp'}`} alt="" draggable={false} />
          </span>
          <span className="leader-caption">{opponent.name}</span>
          {(((opponent.leaderShield?.normal ?? 0)+(opponent.leaderShield?.crystallize ?? 0))>0) && <span className="leader-shield-badge" aria-label={`リーダーシールド：通常 ${opponent.leaderShield?.normal ?? 0}、結晶 ${opponent.leaderShield?.crystallize ?? 0}`} title={`通常 ${opponent.leaderShield?.normal ?? 0} / 結晶 ${opponent.leaderShield?.crystallize ?? 0}`}>
            <span className="leader-shield-icon" aria-hidden="true">⬡</span>
            <strong>{(opponent.leaderShield?.normal ?? 0)+(opponent.leaderShield?.crystallize ?? 0)}</strong>
            <small>{(opponent.leaderShield?.crystallize ?? 0)>0 ? `通${opponent.leaderShield?.normal ?? 0}・結${opponent.leaderShield?.crystallize ?? 0}` : 'SHIELD'}</small>
          </span>}
          <span className="leader-health"><span className="leader-health-icon">♥</span><strong>{opponent.leaderHealth}</strong><small>/{opponent.leaderMaxHealth}</small></span>
        </button>

        <div className="player-resources">
          <div className="resource-head pp-resource-head">
            <span className="resource-caption">PP</span>
            <span className="pp-values" aria-label={`現在PP ${opponent.pp}、最大PP ${opponent.maxPp}`}>
              <span className="pp-current"><small>現在</small><strong>{opponent.pp}</strong></span>
              <span className="pp-max"><small>最大</small><strong>{opponent.maxPp}</strong></span>
            </span>
          </div>
          <div className="pp-gems" aria-label={`現在PP ${opponent.pp}、最大PP ${opponent.maxPp}`}>
            {Array.from({length:10},(_,i)=><span key={i}
              className={`pp-gem ${i < opponent.pp ? 'active' : i < opponent.maxPp ? 'spent' : 'locked'}`}
              title={i < opponent.pp ? '使用可能PP' : i < opponent.maxPp ? '消費済みPP' : '未解放PP'}
            />)}
          </div>
          <div className="resource-head energy-head"><span className="resource-caption">元素エネルギー</span><strong>{opponent.energy}<small> / 5</small></strong></div>
          <div className="energy-gems">{Array.from({length:5},(_,i)=><span key={i} className={i<opponent.energy?'energy-gem active':'energy-gem'}/>)}</div>
        </div>
        <div className="player-counts"><span data-draw-source="opponent">山札 <strong>{opponent.deck.length}</strong></span><span>手札 <strong>{opponent.hand.length}</strong></span><span data-draw-grave="opponent">墓場 <strong>{opponent.graveyard.length}</strong></span></div>
        <div className="player-effects">
        <CrestIcons crests={opponent.crests} ownerName={opponent.name} placement="below" />
        {(opponent.bondOfLife ?? 0) > 0 && <div>命の契約：{opponent.bondOfLife}</div>}
        {opponent.leaderShield && (opponent.leaderShield.normal + opponent.leaderShield.crystallize > 0) && (
          <div>リーダーシールド：通常 {opponent.leaderShield.normal} ／ 結晶 {opponent.leaderShield.crystallize}</div>
        )}
        {(opponent.leaderBurningTurns ?? 0) > 0 && (
          <div>リーダー燃焼：残り{opponent.leaderBurningTurns}ターン</div>
        )}
        {opponent.leaderFrozenNextTurn && <div>❄ リーダー凍結：次の自分のターンの使用可能PP－1（重複不可）</div>}
        {opponent.leaderSuperconduct && <div>⚡ リーダー超電導：次の物理ダメージ＋1</div>}
        {(opponent.leaderQuickenCharges ?? 0) > 0 && <div>🌿 リーダー原激化：残り{opponent.leaderQuickenCharges}回</div>}
        </div>
      </section>

      <section className="field">
        <div className="field-row">
          <p className="zone-label"><span>相手の場</span><small>{opponent.field.length + (opponent.amulets?.length ?? 0)} / 5</small></p>
          {renderField(opponent, true)}
        </div>

        <div className="field-divider" aria-hidden="true" />

        <div className="field-row">
          <p className="zone-label"><span>自分の場</span><small>{currentPlayer.field.length + (currentPlayer.amulets?.length ?? 0)} / 5</small></p>
          {renderField(currentPlayer, false)}
        </div>
      </section>

      <section className="player self">
        <div className="player-side-label">
          <span className="side-label-dot" /> 自分 <strong>{currentPlayer.name}</strong>

        </div>
        <div data-pixi-id={currentPlayer.id} key={highlightedLeaders.has(currentPlayer.id) ? `self-hit-${playback?.index}` : 'self-leader'}
          className={['leader', highlightedLeaders.has(currentPlayer.id) ? 'leader-hit' : '', damagedLeaders.get(currentPlayer.id)?.kind === 'damage' ? 'leader-damaged' : ''].filter(Boolean).join(' ')}>
          {(currentPlayer.leaderAura?.length ?? 0) > 0 && <span className="leader-aura-status" aria-label={`リーダー元素付着：${currentPlayer.leaderAura?.map(a => a.element).join('、')}`}>
            {currentPlayer.leaderAura?.map((a, i) =>
              <span key={i} className="aura-icon-holder">
                <ElementIcon element={a.element} size="sm" />
              </span>)}
          </span>}
          {hitElements.has(currentPlayer.id) && <span className={`elemental-hit elemental-hit--${hitElements.get(currentPlayer.id)}`} aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => <i key={i} className="elemental-hit-particle" />)}
            <i className="elemental-hit-ring" />
          </span>}
          {damagedLeaders.has(currentPlayer.id) && <span className={`battle-float-number battle-float-number--${damagedLeaders.get(currentPlayer.id)!.kind}`}>
            {damagedLeaders.get(currentPlayer.id)!.kind === 'heal' ? '+' : '−'}{damagedLeaders.get(currentPlayer.id)!.amount}
          </span>}
          <span className="leader-avatar" aria-hidden="true">
            <img src={`${import.meta.env.BASE_URL}images/travelers/${currentPlayer.id === 'player1' ? 'aether-icon.webp' : 'lumine-icon.webp'}`} alt="" draggable={false} />
          </span>
          <span className="leader-caption">{currentPlayer.name}</span>
          {(((currentPlayer.leaderShield?.normal ?? 0)+(currentPlayer.leaderShield?.crystallize ?? 0))>0) && <span className="leader-shield-badge" aria-label={`リーダーシールド：通常 ${currentPlayer.leaderShield?.normal ?? 0}、結晶 ${currentPlayer.leaderShield?.crystallize ?? 0}`} title={`通常 ${currentPlayer.leaderShield?.normal ?? 0} / 結晶 ${currentPlayer.leaderShield?.crystallize ?? 0}`}>
            <span className="leader-shield-icon" aria-hidden="true">⬡</span>
            <strong>{(currentPlayer.leaderShield?.normal ?? 0)+(currentPlayer.leaderShield?.crystallize ?? 0)}</strong>
            <small>{(currentPlayer.leaderShield?.crystallize ?? 0)>0 ? `通${currentPlayer.leaderShield?.normal ?? 0}・結${currentPlayer.leaderShield?.crystallize ?? 0}` : 'SHIELD'}</small>
          </span>}
          <span className="leader-health"><span className="leader-health-icon">♥</span><strong>{currentPlayer.leaderHealth}</strong><small>/{currentPlayer.leaderMaxHealth}</small></span>
        </div>

        <div className="player-resources">
          <div className="resource-head pp-resource-head">
            <span className="resource-caption">PP</span>
            <span className="pp-values" aria-label={`現在PP ${currentPlayer.pp}、最大PP ${currentPlayer.maxPp}`}>
              <span className="pp-current"><small>現在</small><strong>{currentPlayer.pp}</strong></span>
              <span className="pp-max"><small>最大</small><strong>{currentPlayer.maxPp}</strong></span>
            </span>
          </div>
          <div className="pp-gems" aria-label={`現在PP ${currentPlayer.pp}、最大PP ${currentPlayer.maxPp}`}>
            {Array.from({length:10},(_,i)=><span key={i}
              className={`pp-gem ${i < currentPlayer.pp ? 'active' : i < currentPlayer.maxPp ? 'spent' : 'locked'}`}
              title={i < currentPlayer.pp ? '使用可能PP' : i < currentPlayer.maxPp ? '消費済みPP' : '未解放PP'}
            />)}
          </div>
          <div className="resource-head energy-head"><span className="resource-caption">元素エネルギー</span><strong>{currentPlayer.energy}<small> / 5</small></strong></div>
          <div className="energy-gems">{Array.from({length:5},(_,i)=><span key={i} className={i<currentPlayer.energy?'energy-gem active':'energy-gem'}/>)}</div>
        </div>
        <div className="player-counts"><span data-draw-source="self">山札 <strong>{currentPlayer.deck.length}</strong></span><span>手札 <strong>{currentPlayer.hand.length}</strong></span><span data-draw-grave="self">墓場 <strong>{currentPlayer.graveyard.length}</strong></span></div>
        <div className="player-effects">
        <CrestIcons crests={currentPlayer.crests} ownerName={currentPlayer.name} placement="above" />
        {(currentPlayer.bondOfLife ?? 0) > 0 && <div>命の契約：{currentPlayer.bondOfLife}</div>}
        {currentPlayer.leaderShield && (currentPlayer.leaderShield.normal + currentPlayer.leaderShield.crystallize > 0) && (
          <div>リーダーシールド：通常 {currentPlayer.leaderShield.normal} ／ 結晶 {currentPlayer.leaderShield.crystallize}</div>
        )}
        {(currentPlayer.leaderBurningTurns ?? 0) > 0 && (
          <div>リーダー燃焼：残り{currentPlayer.leaderBurningTurns}ターン</div>
        )}
        {currentPlayer.leaderFrozenNextTurn && <div>❄ リーダー凍結：次の自分のターンの使用可能PP－1（重複不可）</div>}
        {currentPlayer.leaderSuperconduct && <div>⚡ リーダー超電導：次の物理ダメージ＋1</div>}
        {(currentPlayer.leaderQuickenCharges ?? 0) > 0 && <div>🌿 リーダー原激化：残り{currentPlayer.leaderQuickenCharges}回</div>}
        </div>

        <button
          type="button"
          className="end-turn"
          disabled={!onlineCanAct || shownGame.winnerId !== null || Boolean(playback)}
          data-sfx="confirm" onClick={handleEndTurn}
        >
          <strong>ターン終了</strong>
        </button>
      </section>

      <aside className="battle-ability-rail" aria-label="元素能力の操作">
        <div className="battle-ability-rail-title">元素能力</div>
        <div className="battle-ability-rail-source" aria-live="polite" data-pinned={Boolean(abilityFocusCard)}
          title={abilityFocusCard ? `対象：${abilityFocusCard.name}` : undefined}>
          {abilityFocusCard ? `対象：${abilityFocusCard.name}` : '自分のカードを選択'}
        </div>
        <button type="button" className="battle-ability-rail-button"
          disabled={!abilityFocus || !abilityFocusCard?.elementalSkill || !onlineCanAct ||
            !canUseAbility(game, abilityFocus.instanceId, 'skill')}
          title={abilityFocusCard?.elementalSkill?.name ?? '元素スキル'}
          onClick={() => { if (abilityFocus) handleUseAbility(abilityFocus, 'skill') }}>
          <span>元素スキル</span>
          <small>{abilityFocusCard ? getAbilityCostLabel(abilityFocusCard, 'skill') : '—'}</small>
        </button>
        {selectedAbility?.kind === 'skill' &&
          currentPlayer.field.some(f => f.instanceId === selectedAbility.followerId && f.cardId === 'C129') && (
          <div className="furina-mode-choices" aria-label="フリーナの元素スキルモード選択">
            {(['ousia', 'pneuma'] as const).map(mode => (
              <button type="button" key={mode}
                disabled={!onlineCanAct || !canUseAbility(game, selectedAbility.followerId, 'skill')}
                onClick={() => {
                  const followerId = selectedAbility.followerId
                  if (online) onlineSend({ type: 'ability', followerId, kind: 'skill', targetId: `mode:${mode}` })
                  else animateAction(previous => activateAbility(previous, followerId, 'skill', `mode:${mode}`),
                    `フリーナ：${mode === 'ousia' ? 'ウーシア' : 'プネウマ'}`, 'C129', 'skill')
                  resetSelection()
                }}>
                {mode === 'ousia' ? 'ウーシア：召喚' : 'プネウマ：回復'}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="battle-ability-rail-button battle-ability-rail-button--burst"
          disabled={!abilityFocus || !abilityFocusCard?.elementalBurst || !onlineCanAct ||
            !canUseAbility(game, abilityFocus.instanceId, 'burst')}
          title={abilityFocusCard?.elementalBurst?.name ?? '元素爆発'}
          onClick={() => { if (abilityFocus) handleUseAbility(abilityFocus, 'burst') }}>
          <span>元素爆発</span>
          <small>{abilityFocusCard ? getAbilityCostLabel(abilityFocusCard, 'burst') : '—'}</small>
        </button>
      </aside>

      {targetingCard && <aside className="battle-targeting-card" aria-label={`対象選択中：${targetingCard.name}`}>
        <span className="battle-targeting-card-label">対象選択中</span>
        <div className="battle-targeting-card-art">
          <CardPreviewArtwork card={targetingCard} framed />
        </div>
        <strong>{targetingCard.name}</strong>
        <small>{selectedAbility ? '元素スキル・爆発' : targetingCard.type === 'spell' ? 'スペル' : 'ファンファーレ'}</small>
      </aside>}

      <div className="battle-message" role="status" aria-live="polite"><span className="battle-message-icon">✧</span>
        {winner
          ? 'ゲーム終了'
          : selectedAbility !== null
            ? currentPlayer.field.find(f => f.instanceId === selectedAbility.followerId)?.cardId === 'C083'
              ? 'ファルカ：捨てる炎・水・氷・雷の手札カードを選択してください'
              : currentPlayer.field.find(f => f.instanceId === selectedAbility.followerId)?.cardId === 'C066'
              ? '九条裟羅：強化する味方雷元素フォロワーを選択してください'
              : selectedAbility.firstTargetId
              ? 'ディオナのスキル：2体目の相手フォロワーを選択してください'
              : '元素スキル・元素爆発の対象となる相手フォロワーを選択してください'
          : selectedHandIndex !== null
            ? currentPlayer.hand[selectedHandIndex] === 'C123'
              ? '夢境の力：複製したい手札のカードを選択してください'
              : ['C021', 'C044', 'C066', 'C081', 'C030'].includes(currentPlayer.hand[selectedHandIndex])
              ? currentPlayer.hand[selectedHandIndex] === 'C081'
                ? 'ファルザン：他の味方風元素フォロワーを選択してください'
                : currentPlayer.hand[selectedHandIndex] === 'C066'
                ? '九条裟羅：他の味方雷元素フォロワーを選択してください'
                : currentPlayer.hand[selectedHandIndex] === 'C030'
                ? '古華剣・裁雨留虹：効果を付与する味方フォロワーを選択してください'
                : currentPlayer.hand[selectedHandIndex] === 'C044'
                ? '霜の精：自身以外の味方フォロワーを選択してください'
                : '味方強化のファンファーレ：他の味方フォロワーを選択してください'
              : 'ファンファーレの対象となる相手フォロワーを選択してください'
            : selectedAttacker
              ? '攻撃対象を選択してください'
              : 'カードをプレイするか、攻撃可能なフォロワーを選択してください'}
      </div>



      <footer className="hand" onClick={() => { if (!handOpen) setHandOpen(true) }}>
        <div className="hand-label"><span>手札</span><strong>{currentPlayer.hand.length} / 9</strong></div>
        <div className="hand-cards"
          onMouseMove={event => {
            const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.hand-card')
            const index = button ? Number(button.dataset.handIndex) : -1
            const cardId = currentPlayer.hand[index]
            if (cardId) setInspectedCard(previous =>
              previous?.kind === 'hand' && previous.cardId === cardId
                ? previous : { kind: 'hand', cardId })
          }}
          onMouseLeave={() => setInspectedCard(null)}>
        {currentPlayer.hand.map((cardId, index) => {
          const card = getCard(cardId)
          if (!card) return null

          const varkaChoice = selectedAbility?.kind === 'skill' &&
            currentPlayer.field.some(f => f.instanceId === selectedAbility.followerId && f.cardId === 'C083')
          const copyChoice = selectedHandIndex !== null &&
            currentPlayer.hand[selectedHandIndex] === 'C123'
          const playable = copyChoice
            ? onlineCanAct
            : varkaChoice
            ? ['pyro','hydro','cryo','electro'].includes(card.element)
            : onlineCanAct && canPlayCard(game, index)
          const selected = selectedHandIndex === index

          return (
            <button
              type="button"
              data-sfx="select"
              className={[
                'hand-card', 'hand-card--framed',
                `card-element--${card.element}`,
                `card-rarity--${card.rarity}`,
                selected ? 'selected-card' : '',
                expandedHandIndex === index ? 'hand-card--expanded' : '',
                !playable ? 'hand-card--unplayable' : '',
                hiddenOwnDraws.has(index) ? 'draw-pending' : '',
              ].filter(Boolean).join(' ')}
              key={`${cardId}-${index}`}
              aria-disabled={!playable}
              data-hand-index={index}
              draggable={false}
              onPointerDown={event => startHandDrag(event, index)}
              onPointerMove={moveHandDrag}
              onPointerUp={event => finishHandDrag(event)}
              onPointerCancel={event => finishHandDrag(event, true)}
              onMouseEnter={() => setInspectedCard({ kind: 'hand', cardId })}
              onFocus={() => setInspectedCard({ kind: 'hand', cardId })}
              onBlur={() => setInspectedCard(null)}
              onClick={() => {
                if (suppressHandDragClick.current) return
                if (copyChoice) {
                  handlePlayCard(index)
                  return
                }
                if (!handOpen) {
                  setHandOpen(true)
                  setExpandedHandIndex(null)
                  return
                }
                if (expandedHandIndex !== index) {
                  setExpandedHandIndex(index)
                  setInspectedCard({ kind: 'hand', cardId })
                } else {
                  handlePlayCard(index)
                }
              }}
            >
              <CardFace card={card} />
            </button>
          )
        })}
        </div>
      </footer>
      {!targetingCard && inspectCard && <BattleCardTooltip card={inspectCard} follower={inspectFollower}
        amulet={inspectAmulet} ownerLabel={inspectOwner} />}
    </div>
  )
}

export default App
