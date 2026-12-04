/** Types shared by the server and the watch page. */

export type Tile = { x: number; y: number }
export type MemoryKind = 'person' | 'work' | 'fact' | 'moment'
export type Urgency = 'satisfied' | 'mild' | 'strong' | 'urgent'

export type FeatureKind = 'berry_bush' | 'hollow_tree' | 'pond' | 'tree'
export type Feature = { id: string; kind: FeatureKind; name: string; at: Tile }

export type Colour = 'cream' | 'white' | 'sand' | 'brick' | 'red' | 'blue' | 'green' | 'yellow' | 'grey' | 'brown'
export type RoofShape = 'flat' | 'pitched' | 'pyramid' | 'dome'
export type Extra = 'chimney' | 'awning' | 'garden' | 'lantern'
export type Recipe = {
  footprint: 1 | 2 | 3
  floors: 1 | 2 | 3
  wall: Colour
  roof: RoofShape
  roofColour: Colour
  door: boolean
  windows: 0 | 1 | 2 | 3
  sign: string
  extras: Extra[]
}

export type Purpose = 'home' | 'food' | 'other'
export type Building = {
  id: string
  name: string
  purpose: Purpose
  about: string
  recipe: Recipe
  at: Tile
  workLeft: number
  workTotal: number
  startedDay: number
  /** the facility kind this building is, or null */
  facility: string | null
  /** 'nobody' for a building the owner placed */
  builtBy: 'origin' | 'nobody'
  closed: boolean
  /** spells of work still needed to mend it; 0 when sound */
  repairLeft: number
}

export type Mood = 'calm' | 'joyful' | 'lonely' | 'restless' | 'tender' | 'gloomy'
/** One mark in a picture, on a 100 × 100 canvas. kind is an abstract shape or a motif word. */
export type Shape = { kind: string; x: number; y: number; size: number; colour: string; turn: number }
export type Picture = {
  id: string
  /** the art place it hangs in */
  placeId: string
  by: string
  byName: string
  title: string
  mood: Mood
  description: string
  minute: number
  shapes: Shape[]
}
/** A note or poster on a notice board. A poster's heading is its title, its text the line on it. */
export type Notice = {
  id: string
  /** the board it is pinned to */
  boardId: string
  by: string
  byName: string
  kind: 'note' | 'poster'
  /** unique on its board, whatever its case */
  heading: string
  text: string
  /** posters only */
  mood: Mood | null
  shapes: Shape[]
  minute: number
  /** the id of the notice this answers, or null */
  answering: string | null
}

/** hunger and tiredness run 0..1, mood runs -1..1 */
export type Body = { hunger: number; tiredness: number; mood: number }

export type Act = { action: string; params: Record<string, string> }

/** A character sheet is the only part of a character anyone writes. Everything else is earned. */
export type Sheet = { name: string; you: string; core: string; traits: string[]; values: string[]; fears: string[] }
export type Mark = 'ears' | 'antennae' | 'tail' | 'hat' | 'scarf' | 'spots'
export type Look = { colour: Colour; mark: Mark }
/** One line of a conversation as one character has it: said by them, or heard. fresh: not yet seen on a turn. */
export type TalkLine = { from: string; mine: boolean; to: string | null; toYou: boolean; text: string; minute: number; fresh: boolean }
export type Note = { id: string; at: Tile; place: string; by: string; text: string; minute: number }

export type Character = {
  id: string
  name: string
  tier: 'origin' | 'inhabitant'
  at: Tile
  body: Body
  asleep: boolean
  /** while asleep: the id of the home or hollow tree whose bed they took, or 'open'; null while awake, and for a sleeper from stage 3 */
  sleepsAt: string | null
  /** it has rained hard or stormed at some time in this sleep */
  wetSleep: boolean
  /** it has stormed at some time in this sleep */
  stormSleep: boolean
  /** nights in a row slept in the open */
  nightsOut: number
  /** the calendar day on which a night out was last counted, by waking; -1 when there is no run */
  outDay: number
  /** the in-world day whose morning Pip last took in, whether or not it weighed; -1 at first, and for anyone else */
  mindedDay: number
  /** world minutes until which the character is occupied */
  busyUntil: number
  doing: string
  said: string
  saidAt: number
  /** moves still to do from the last decision, and that turn's id */
  queue: Act[]
  queueTurn: number
  /** where they live */
  homeId: string | null
  /** inhabitants only: how they look, and the sheet Pip wrote */
  look: Look | null
  sheet: Sheet | null
  /** the thread this character is in; see world/talk.ts */
  talk: TalkLine[]
}

export type World = {
  size: number
  seed: number
  rng: number
  minutes: number
  rain: 0 | 1 | 2 | 3
  features: Feature[]
  buildings: Building[]
  characters: Character[]
  events: { minute: number; text: string; speech?: true; by?: string }[]
  notes: Note[]
  /** how many inhabitants the budget can support; set by the scheduler */
  populationLimit: number
  /** world minutes until which the owner's weather holds */
  weatherHeldUntil: number
  /** pictures hanging in art places */
  pictures: Picture[]
  /** notices up on boards, oldest first; those taken down are only in the store */
  notices: Notice[]
  /** the world minute a character last saw a board, keyed `${boardId}:${characterId}` */
  noticesSeen: Record<string, number>
  /** daily use counters for facility limits, keyed e.g. 'cafe' or 'art:<character id>' */
  uses: Record<string, { day: number; count: number }>
  /** nights out just ended, waiting for the scheduler to make memories of them */
  wokeOut: { characterId: string; nights: number; wet: boolean; storm: boolean }[]
  nextId: number
}

/** What the watch page is sent. */
export type StateView = {
  clock: string
  day: number
  night: boolean
  weather: string
  size: number
  features: Feature[]
  buildings: Building[]
  notes: Note[]
  /** Pip first, then the inhabitants in the order they arrived */
  characters: {
    id: string
    name: string
    tier: 'origin' | 'inhabitant'
    look: Look | null
    /** the name of their home, or empty */
    home: string
    at: Tile
    asleep: boolean
    /** 'asleep' while asleep */
    doing: string
    said: string
    mood: number
    thought: string
    onMind: string[]
  }[]
  /** newest first */
  events: { clock: string; text: string }[]
  /** what the event form offers: free sites, building names, facility kinds, the weathers */
  owner: { sites: string[]; buildings: string[]; facilities: { kind: string; name: string }[]; weathers: string[] }
  /** the café's lookups: today's count, totals, and the latest that found nothing */
  cafe: {
    today: number; total: number; missing: number; failed: number
    recentMisses: { who: string; words: string; clock: string }[]
    /** what was asked and what was read, so a false match can be seen */
    recentFinds: { who: string; words: string; title: string; clock: string }[]
  }
  /** the newest pictures, hanging or taken down, newest first */
  gallery: { id: string; title: string; byName: string; mood: Mood; description: string; clock: string; shapes: Shape[] }[]
  /** each notice board with what is up on it: newest first, answers under what they answer, oldest first */
  boards: {
    id: string
    name: string
    notices: {
      id: string; kind: 'note' | 'poster'; heading: string; byName: string; text: string; mood: Mood | null; shapes: Shape[]; clock: string
      answers: { id: string; byName: string; text: string; clock: string }[]
    }[]
  }[]
  population: { count: number; limit: number }
  /** trouble is why thinking or saving is failing right now, or empty */
  budget: { leftToday: number; canThink: boolean; reason: string; trouble: string }
}

export type DiaryView = { id: number; clock: string; text: string }

/** A diary entry and the turns it was written about. */
export type TraceView = {
  /** whose diary it is */
  name: string
  entry: DiaryView
  turns: {
    clock: string
    saw: string
    consider: string
    moves: Act[]
    because: string
    results: { success: boolean; message: string }[]
  }[]
}
