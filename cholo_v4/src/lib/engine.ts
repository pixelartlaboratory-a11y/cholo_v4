import {
  BG_OPACITY,
  BG_SCALE,
  CARD_COLORS,
  CARD_H,
  CARD_W,
  COLORS,
  DEFAULT_FONT,
  MAX_FONT,
  MAX_H,
  MIN_FONT,
  MIN_H,
} from "./theme";
import { classify, computeFeatures, updateExt, THUMB_OUT, type Gesture, type HandFeatures, type RawHand } from "./hand";
import { caretAt, caretXY, cpLen, type CaretLayout } from "./caret";
import { buildKeyboard, keyAt, type KeyboardGeom, type Lang } from "./keyboard";
import type { VoiceCtl, VoiceState } from "./voice";
import type { Sfx } from "./sound";
import { boardKey, boardMetaName, DEFAULT_NAME, listBoards, lastBoardId, migrateLegacy, newBoardId, readBoardRaw, removeBoardData, renameBoardMeta, saveMeta, setLastBoard, type BoardMeta } from "./boards";
import { boardToMarkdown, type BoardData } from "./markdown";
import { t } from "./i18n";

export type Layer = "fg" | "bg";
/** The main hand pans, selects and creates; the second hand frame-selects and multi-selects. */
export type Role = "main" | "second";
export type MainHand = "right" | "left";

export interface Card {
  id: string;
  /** animated centre (world) */
  x: number;
  y: number;
  /** target centre (world) */
  tx: number;
  ty: number;
  w: number;
  h: number;
  text: string;
  fontSize: number;
  layer: Layer;
  /** layer previewed while dragging */
  preview: Layer | null;
  color: string;
  groupId: string | null;
  /** position inside its stack (0 = front) */
  stack: number;
  /** animated stack position (drives the diagonal offset) */
  st: number;
  /** animated scale / opacity */
  s: number;
  o: number;
  z: number;
  dragging: boolean;
  /** highlighter marks: [from, to) ranges of characters */
  marks: [number, number][];
  /** animated offset (unscaled card px) from the deck while its group is expanded: where the card sits in the frame */
  ox: number;
  oy: number;
}

/** an expanded group: where each card sits relative to the deck (its centre x, its top edge) and the frame around them (unscaled card px) */
export interface ExpLayout {
  pos: Record<string, { dx: number; dy: number }>;
  fx: number;
  fy: number;
  fw: number;
  fh: number;
}

/** The round buttons under the selected card / group / multi-selection (screen pixels): the bin, the colour button, the two layer arrows, the group button (or a group's take-the-top-card-out button), the swatches when open; while the delete question is open: ✓ and ✕. */
export interface Bubble {
  kind: "trash" | "color" | "swatch" | "yes" | "no" | "up" | "down" | "group" | "out" | "link" | "ungroup" | "expand" | "highlight";
  x: number;
  y: number;
  r: number;
  color?: string;
  /** a button that has nothing to do right now (a layer arrow when everything is on that layer already, the group button with fewer than two cards): drawn dim */
  off?: boolean;
}

/** All cards put away in a tiny pile at the left of the screen (palms together for seven seconds). */
interface Stash {
  homes: Record<string, Home>;
  /** 0 = the card that was on top */
  rank: Record<string, number>;
  since: number;
  /** where the cards first gather (world) */
  gx: number;
  gy: number;
}

/** A deck opening up while thumb and index spread (pinch the selected deck, let go, move the fingers apart). */
interface Spread {
  gid: string;
  track: Track;
  start: number;
  /** 0 = still a deck, 1 = ungrouped */
  p: number;
  /** smoothed thumb-index distance */
  d: number;
  lowSince: number;
  layout: Record<string, { tx: number; top: number }>;
  /** other cards that were in the way of the opened deck: where they are now, and where they will be moved to */
  moves: Record<string, { fx: number; fy: number; tx: number; ty: number }>;
  deckX: number;
  deckTop: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The delete question: nothing is deleted without it. */
export interface Confirm {
  ids: string[];
  since: number;
}

export interface Toast {
  id: number;
  text: string;
  until: number;
}

export interface Placement {
  cx: number;
  cy: number;
  rot: number;
  s: number;
}

export interface Hit {
  card: Card;
}

/** Selection frame, in screen coordinates. */
export interface Marquee {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type MouseDownResult =
  | { type: "card"; card: Card; wasActive: boolean }
  | { type: "void" }
  | null;

export type MenuId = "hl" | "copy" | "cut" | "paste";
export interface MenuItem {
  id: MenuId;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MenuGeom {
  x: number;
  y: number;
  w: number;
  h: number;
  items: MenuItem[];
}
/** the system clipboard (set by the app): writing is best effort, reading may need the user's permission */
export interface ClipboardLike {
  write(text: string): void;
  read(prompt: boolean): Promise<string | null>;
}
/** Rolling FPS / latency numbers shown by the diagnostic overlay. */
export interface Diag {
  on: boolean;
  /** camera frames read per second */
  camFps: number;
  /** display frames per second */
  appFps: number;
  /** ms inside the hand model (smoothed) */
  detMs: number;
  /** worst recent detection time */
  detMax: number;
  /** most recent detection time */
  detLast: number;
  /** ms in the engine for this frame */
  stepMs: number;
  /** ms between a camera frame reaching the screen and us reading it */
  ageMs: number;
  /** current cursor filter time constant */
  smoothMs: number;
  hands: number;
  /** camera frames we could not use (superseded or unreadable) */
  skipped: number;
  /** frames driven by requestVideoFrameCallback */
  rvfc: boolean;
  /** inference delegate currently in use */
  delegate: string;
  /** a camera is running */
  live: boolean;
}

interface XY {
  x: number;
  y: number;
}

/**
 * Cursor follower. A plain low-pass either jitters (short time constant) or lags (long one), so this one
 * does three things instead: it filters the raw target lightly, it *holds* the output while the hand rests
 * (no jitter at all), and while the hand moves it follows fast and looks a little ahead to pay back its own
 * filter lag. `lag` reports the time constant it is currently running at, for the diagnostics overlay.
 */
interface Filt {
  x: number;
  y: number;
  /** filtered raw target */
  fx: number;
  fy: number;
  /** filtered target velocity, px/ms */
  vx: number;
  vy: number;
  still: number;
  frozen: boolean;
  lag: number;
}

/** px/ms below this the hand counts as resting (heavily smoothed velocity, so noise reads as rest) */
const STILL_V = 0.05;
/** px/ms that wakes a frozen follower up again */
const UNFREEZE_V = 0.09;
/** px the output may sit from the target before "settled" */
const STILL_D = 4;
/** ms of stillness needed before the follower holds */
const FREEZE_MS = 110;
/** px of real movement that ends a hold */
const RELEASE = 6;
/** ms of look-ahead used to cancel the filter + camera lag */
const PREDICT_MS = 16;
/** palm centres closer than this multiple of the hand's own size count as palms pressed together */
const PALM_TOUCH = 1.35;
/** how far the thumb and index may part from the tightest point of a pinch before it counts as an unpinch */
const SEP_RATIO = 0.12;
/** thumb-index distance, as a fraction of this hand's own open distance, that counts as pinching */
const PINCH_ON = 0.45;
/** a pinch may start from here — i.e. the fingers have been apart since the last one */
const ARM_RATIO = 0.45;
/** palm lengths per ms of closing that counts as a closing motion (1.5 per second: a relaxed pinch) */
const CLOSE_VEL = 0.0015;

function newFilt(): Filt {
  return { x: 0, y: 0, fx: 0, fy: 0, vx: 0, vy: 0, still: 0, frozen: false, lag: 0 };
}

function follow(f: Filt, tx: number, ty: number, dt: number, init: boolean) {
  if (init) {
    f.x = f.fx = tx;
    f.y = f.fy = ty;
    f.vx = f.vy = 0;
    f.still = 0;
    f.frozen = false;
    f.lag = 0;
    return;
  }
  // 1. filter on the raw target: this is what keeps a moving hand from looking shaky, so it is fairly strong
  const aF = 1 - Math.exp(-dt / 52);
  const px = f.fx;
  const py = f.fy;
  f.fx += (tx - f.fx) * aF;
  f.fy += (ty - f.fy) * aF;
  // 2. velocity, smoothed over a long window so jitter averages out to "resting"
  const aV = 1 - Math.exp(-dt / 150);
  f.vx += ((f.fx - px) / dt - f.vx) * aV;
  f.vy += ((f.fy - py) / dt - f.vy) * aV;
  const speed = Math.hypot(f.vx, f.vy);
  const dist = Math.hypot(f.fx - f.x, f.fy - f.y);

  // 3. jitter gate: hold the output while the hand is essentially still
  if (f.frozen) {
    if (dist > RELEASE || speed > UNFREEZE_V) {
      f.frozen = false;
      f.still = 0;
    } else {
      f.lag = 0;
      return;
    }
  } else if (speed < STILL_V && dist < STILL_D) {
    f.still += dt;
    if (f.still > FREEZE_MS) {
      f.frozen = true;
      f.still = 0;
      return;
    }
  } else {
    f.still = 0;
  }

  // 4. follow the predicted target with a speed-dependent time constant
  const tau = clamp(80 / (1 + speed * 18), 20, 80);
  const a = 1 - Math.exp(-dt / tau);
  f.x += (f.fx + f.vx * PREDICT_MS - f.x) * a;
  f.y += (f.fy + f.vy * PREDICT_MS - f.y) * a;
  f.lag = tau;
}

interface Grab {
  kind: "move" | "pan" | "marquee" | "select";
  ids: string[];
  anchorId: string;
  offX: number;
  offY: number;
  /** per-card offsets when several selected cards are moved together */
  offs: Record<string, XY> | null;
  /** moving a multi-selection (no stacking on drop) */
  multi: boolean;
  startLayer: Layer;
  pending: Layer;
  baseDepth: number;
  startedAt: number;
  /** pan / marquee: screen position where the pinch started */
  sx0: number;
  sy0: number;
  /** pan: view offset when the pinch started */
  px0: number;
  py0: number;
  /** move: where the cards were picked up, so that a "keep" at the delete question can put them back */
  home: Record<string, Home> | null;
}

interface Home {
  tx: number;
  ty: number;
  layer: Layer;
}

export interface Pointer {
  id: string;
  sx: number;
  sy: number;
  depth: number;
  role: Role;
  grab: Grab | null;
}

interface Victory {
  mode: "zoom" | "font";
  x: number;
  y: number;
  z0: number;
  px: number;
  py: number;
  size0: number;
  id: string;
}

export interface Track extends Pointer {
  hint: string;
  lastSeen: number;
  /** mirrored, normalised wrist position */
  wx: number;
  wy: number;
  f: HandFeatures | null;
  /** smoothed palm centre (rigid part of the hand) */
  palm: Filt;
  /** smoothed index fingertip */
  tip: Filt;
  /** fingertip offset from the palm in units of hand size, frozen while the fingers close */
  offN: XY;
  /** stabilised pinch cursor (= palm + off) */
  pinch: XY;
  cur: XY;
  /** thumb + index closed */
  pinching: boolean;
  flip: number;
  cand: Gesture;
  candN: number;
  stable: Gesture;
  stableSince: number;
  prevG: Gesture;
  /** index-finger dwell (new card): where the fingertip settled, and since when */
  pointAnchor: XY | null;
  pointSince: number;
  pointHandled: boolean;
  progress: number;
  /** when the hand last turned into a fist, and no new fist "click" before fistLock */
  fistAt: number;
  fistLock: number;
  /** this fist was already handled as half of a "both fists" pair */
  fistPaired: boolean;
  /** one-shot flags for hold gestures (rock sign, pinky alone) and when the rock sign last ended */
  rockDone: boolean;
  dotDone: boolean;
  lastRockAt: number;
  /** 2D cross product of the hand (palm vs back of the hand) */
  cross: number;
  /** palm length in screen px — how big this hand looks, for comparing two hands */
  size: number;
  /** learned "wide open" thumb-index distance of this hand, and the value on the previous frame */
  pinchBase: number;
  pinchPrev: number;
  /** when the thumb-index distance last closed sharply (a closing motion makes the trigger sticky) */
  closeAt: number;
  /** tightest thumb-index distance reached during the current pinch */
  pinchMin: number;
  /** the fingers have been apart since the last pinch, so another one may start */
  pinchArmed: boolean;
  /** a fist is waiting to see whether the other hand joins it (= dark mode) */
  fistPending: boolean;
  fistPos: XY;
  /** this fist's click is held back while it might turn out to be "put this card below the other hand's card" */
  heldClick: XY | null;
  vic: Victory | null;
  /** per-finger "extended" state with hysteresis (index, middle, ring, pinky) */
  ext: boolean[];
  /** smoothed finger curl ratios */
  sr: number[];
  /** the phone sign already toggled voice capture during this hold */
  phoneDone: boolean;
}

const MAIN_KEY = "airboard:main";
const DARK_KEY = "airboard:dark";
/** The part of the camera frame that maps onto the whole screen. */
const REGION = { x0: 0.1, x1: 0.9, y0: 0.08, y1: 0.86 };
/** hold the index finger still on empty canvas this long to create a card */
const DWELL_CREATE = 700;
/** the fingertip may wander this many px during that dwell */
const POINT_MOVE = 55;
/** two hands must be this far apart (fraction of the camera frame) before the roles may swap */
const ROLE_MARGIN = 0.1;
/** a frame smaller than this (screen px) counts as a click on empty canvas */
const MIN_FRAME = 8;
/** cards that were pinched together count as related while they are still within this distance (world px) of each other */
const RELATED_NEAR = 90;
/** the second pinched card is put this far below the first one */
const BELOW_GAP = 30;
/**
 * The round buttons around cards sit in ONE line under the card / group / (imaginary frame around the) multi-selection. They are
 * sized so that the line fits inside the width of that frame — never bigger than BUB_MAX_D, never smaller than BUB_MIN_D — with
 * BUB_GAP between them. The small colour circles are a second line under it, sized the same way.
 */
const BUB_MAX_D = 46;
const BUB_MIN_D = 24;
const BUB_GAP = 8;
/** the button bar sits this far below the card / group it belongs to */
const BAR_ABOVE = 16;
const SW_MAX_D = 28;
const SW_MIN_D = 18;
const SW_GAP = 6;
/** the group-name field is not put higher than this (under the menu buttons at the top of the screen) */
const BUB_TOP = 64;
/** touch / mouse mode: the multi-selection's button bar sits this far above the bottom edge of the page */
const BAR_BOTTOM = 18;
/** touch / mouse mode: hold a press this long (ms) without moving and it becomes a "pick" (on a card) or a frame (on empty canvas) */
export const HOLD_MS = 380;
/** hands are ignored for this long after the question opens (the gesture that opened it is still ending) */
const CONFIRM_GRACE = 450;
/** the group-name field above the selected deck (screen px): as wide as the group, between NAME_MIN_W and NAME_W */
const NAME_MIN_W = 96;
const NAME_W = 150;
const NAME_H = 28;
const NAME_MAX = 40;
/** a fist held this long on a second card (while the other hand hovers over a first card) puts it below the first one */
const RELATE_HOLD = 2000;
/** the pose may flicker for this long (ms) without the hold starting over */
const RELATE_GAP = 320;
/** ungrouping by pinch + spread: the pinch must not have dragged the deck more than this (screen px) */
const SPREAD_STAY = 28;
/** thumb-to-index distance (in palm lengths): the deck starts to open here … and is ungrouped from here on */
const SPREAD_D0 = 0.35;
const SPREAD_D1 = 1.05;
/** the spread is given this long (ms) to get going before closing the fingers again puts the deck back */
const SPREAD_GRACE = 1200;
/** hold the rock sign this long to open / close the keyboard */
const ROCK_HOLD = 600;
/** hold the phone sign (thumb + pinky) this long to start / stop voice capture */
const PHONE_HOLD = 600;
/** the top edge of a card (px) that moves a selected card instead of selecting its text (with the hands) */
const CARD_HEADER = 14;

/** keep both palms together this long (ms, counted from the start) and every card is put away as well; at PALM_HOLD they tidy up */
const PALM_STACK_HOLD = 7000;
/** the cards gather for this long before they fly to the pile */
const GATHER_MS = 520;
/** the pile on the left of the screen: on-screen scale of a card, and where it sits (px from the left edge) */
const PILE_SCALE = 0.17;
const PILE_X = 54;
/** a pile card is fanned out this much further than a card in a group */
const PILE_FAN = 2.2;
/** show both palms this long to tidy the board */
const PALM_HOLD = 2000;
/** two fists within this time (ms) count as "both hands" = dark mode */
const FIST_PAIR = 350;
const PUSH = 1.25;
const PUSH_BACK = 1.12;
const PULL = 0.8;
const PULL_BACK = 0.9;
const MAX_CARDS = 60;
/**
 * A deck: the front card is at the TOP, and every card behind it hangs below the card in front of it, tucked under it by DECK_TUCK px
 * (the top padding of a card, so that the first line of its text starts right where the card in front ends: its text is where it always is).
 */
const DECK_TUCK = 16;
/** only this many cards behind the front one are laid out one below the other (any others are hidden behind the last) */
const DECK_SHOWN = 5;
/** a card behind the front card of a deck is drawn at this strength (the front card's is full) */
export const BEHIND_OPACITY = 0.5;
/** snapping: a dragged card's edge (or middle) sticks to another card's when it is this close (screen px) */
const SNAP_PX = 7;
const SNAP_KEY = "cholo:snap";
/** the pile of put-away cards is fanned out by this much per card (before its tiny scale) */
const PILE_DY = 10;
/** an expanded group: the space between its cards, the room between them and the frame, and the room above for the title */
const EXP_GAP = 14;
const EXP_PAD = 16;
const EXP_PAD_TOP = 16;

/** the texts of the cards the board used to start with (every version of them) */
const DEFAULT_TEXTS = new Set<string>([
  "Make a fist over me to select me. Show the rock sign to open the keyboard and type.\n\nHold your index finger up on empty canvas to create a new card.",
  "Pinch to move me. Pinch my bottom line to change my height.\n\nPinch empty canvas to pan.",
  "Make a fist over me to select me. Then pinch my text and drag to highlight, copy or paste it. Show the rock sign to open the keyboard and type.\n\nHold your index finger up on empty canvas to create a new card.",
  "Pinch to move me (while I'm not selected). Pinch my bottom line to change my height.\n\nPinch empty canvas to pan. Drop me on the bin to delete me — I'll ask first.",
  "Pinch to move me (while I'm not selected). Pinch me with one hand and another card with your other hand to link us.\n\nPinch empty canvas to pan. Drop me on the bin to delete me — I'll ask first.",
]);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** the places a card that landed on another one is tried at, nearest first (world px, a grid of 30) */
let settleGrid: { dx: number; dy: number }[] | null = null;
function settleOffsets() {
  if (settleGrid) return settleGrid;
  const R = 36;
  const a: { dx: number; dy: number }[] = [];
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (i || j) a.push({ dx: i * 30, dy: j * 30 });
  // (a little preference for going down rather than up)
  const d = (o: { dx: number; dy: number }) => o.dx * o.dx + o.dy * o.dy + (o.dy < 0 ? 1 : 0);
  a.sort((p, q) => d(p) - d(q));
  settleGrid = a;
  return a;
}

/** a text edit replaced characters [p, p+removed) by `inserted` new ones: where does a highlight go? */
function shiftMark(m: [number, number], p: number, removed: number, inserted: number): [number, number] | null {
  const delta = inserted - removed;
  const nx = m[0] < p ? m[0] : m[0] >= p + removed ? m[0] + delta : p + inserted;
  const ny = m[1] <= p ? m[1] : m[1] >= p + removed ? m[1] + delta : p;
  return ny > nx ? [nx, ny] : null;
}

function mergeMarks(ms: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const m of ms.slice().sort((a, b) => a[0] - b[0])) {
    const l = out[out.length - 1];
    if (l && m[0] <= l[1]) l[1] = Math.max(l[1], m[1]);
    else out.push([m[0], m[1]]);
  }
  return out;
}


export class Engine {
  cards: Card[] = [];
  /** the board that is open (the boards are kept in this browser: see boards.ts) */
  boardId = "";
  /** its title: shown in a small text box at the top of the screen, and the name of its .md file */
  boardName = DEFAULT_NAME;
  /** called after the board has been saved in the browser (the app writes the .md file then, when there is one) */
  onFlush: (() => void) | null = null;
  /**
   * Cards that were pinched together (the second was put below the first). Never drawn and never a group: it only makes
   * them move together when something else has to push them out of the way.
   */
  private relations: [string, string][] = [];
  /** names of groups, by group id (shown above the deck; typed in the field under the ✕ circle) */
  groupNames: Record<string, string> = {};
  /**
   * A group's title has to become a text box: `"new"` = the group has just been made (its own text box, with its text selected),
   * `"point"` = a hand pointed at the title (or it was tapped): the title itself becomes editable where it is.
   */
  nameWant: "new" | "point" | null = null;
  /** the delete question that is open right now (null = none) */
  confirm: Confirm | null = null;
  /** cards put away in a pile at the left of the screen */
  private stash: Stash | null = null;
  /** the colour swatches above the selected card are open */
  paletteOpen = false;
  /** the buttons around the selected card are shown (a fist on an already selected card = "double selection") */
  controlsOn = false;
  /** the touch / mouse mode: a tap selects a card and shows its buttons at once (there is no second fist) */
  touchUi = false;
  /** snapping: dragged cards stick to the edges and middles of the other cards (a switch above the zoom buttons) */
  snapOn = true;
  /** the thin guide lines that show what a dragged card has snapped to (world px) */
  guides: { v: { x: number; y0: number; y1: number }[]; h: { y: number; x0: number; x1: number }[] } | null = null;
  /** a phone / tablet: the device's own text selection is used (no Copy / Cut / Paste menu of ours — a Highlight button shows instead) */
  nativeText = false;
  /** groups that are expanded (their cards laid out in a frame), with the number of columns each was opened with */
  expanded = new Map<string, number>();
  /** the columns of a group that is closing (its frame is still gliding shut) */
  private expCols = new Map<string, number>();
  /** how far each group is open: 0 = a closed deck, 1 = fully open (see `expAmt`) */
  private expP: Record<string, number> = {};
  private expMemo = new Map<string, { key: string; lay: ExpLayout }>();
  private deckMemo = new Map<string, { key: string; offs: number[] }>();
  /** mouse: whether the buttons were showing on the card that has just been pressed */
  private downControls = false;
  /** touch / mouse: the link button was pressed — these cards (a card or a whole deck) go under the next card that is picked */
  linkFrom: string[] | null = null;
  /** the text size of the card that a pinch is resizing, as a fraction (see pinchFont) */
  private fontAcc = 0;
  private fontFor: string | null = null;
  /** touch: the card that was just made for typing — it takes the device keyboard (a phone does not open it for a plain selection) */
  kbWant: string | null = null;
  private stackDone = false;
  /** the "put below" gesture (see updateRelate) */
  private relKey = "";
  private relSince = 0;
  private relLastOk = 0;
  private relDone = false;
  private relFirst = new Set<string>();
  private relSecond = new Set<string>();
  /** the deck is being opened with the fingers (see updateSpread) */
  private spread: Spread | null = null;
  view = { zoom: 1, panX: 0, panY: 0 };
  W: number;
  H: number;
  activeId: string | null = null;
  selectedGroup: string | null = null;
  tracks: Track[] = [];
  toasts: Toast[] = [];
  /** which physical hand is the main hand (the one on that side of the camera view) */
  mainHand: MainHand = "right";
  /** cards in the multi-selection (frame / second-hand fist) */
  multi = new Set<string>();
  /** the selection frame being drawn right now (screen coordinates) */
  marquee: Marquee | null = null;
  /** cards the frame would select if released now */
  marqueeHits = new Set<string>();
  /** the view is gliding towards this target (after "tidy up") */
  viewAnim: { zoom: number; panX: number; panY: number } | null = null;
  /** how quickly the view glides to `viewAnim` (ms of the easing): the board slides up softly for a phone's keyboard */
  private viewTau = 140;
  /** dark mode (both hands fisted, keyboard closed) */
  dark = false;
  /** rolling FPS / latency figures for the diagnostic overlay */
  diag: Diag = {
    on: false,
    camFps: 0,
    appFps: 0,
    detMs: 0,
    detMax: 0,
    detLast: 0,
    stepMs: 0,
    ageMs: 0,
    smoothMs: 0,
    hands: 0,
    skipped: 0,
    rvfc: false,
    delegate: "—",
    live: false,
  };
  private appTs: number[] = [];
  private camTs: number[] = [];
  private camSeen = -1;
  /* virtual keyboard */
  kbOpen = false;
  kbLang: Lang = "en";
  kbShift = false;
  /** where the active (last) line of the typed card is, in card pixels – the card is fed up like typewriter paper */
  private lineY: { id: string; y: number } | null = null;
  private kbUndo: { t: number; by: string; before: string; after: string; caret: number } | null = null;
  kbHover = new Set<string>();
  kbFlash: { id: string; until: number } | null = null;
  /** typing sounds (set by the app) */
  sound: ((k: Sfx) => void) | null = null;
  private kbGeom: KeyboardGeom | null = null;
  private kbGeomKey = "";
  /** the view as it was before a typing mode (keyboard / voice) zoomed in on a card */
  private savedView: { zoom: number; panX: number; panY: number } | null = null;
  /* voice capture */
  voiceOn = false;
  voiceState: VoiceState = "off";
  voiceNote = "";
  voiceInterim = "";
  voiceHearing = false;
  /** the speech recogniser (set by the app) */
  voiceCtl: VoiceCtl | null = null;
  /* text caret of the card being typed in (a character boundary, 0..length) */
  caret = 0;
  private caretFor: string | null = null;
  private caretLayout: CaretLayout | null = null;
  private caretPend = -1;
  private caretPendN = 0;
  /* text selection: the other end of the selection (the caret is the moving end) */
  selAnchor: number | null = null;
  /** the Highlight / Copy / Cut / Paste menu that appears when a text selection is let go */
  menu: { kind: "sel" | "caret"; until: number } | null = null;
  menuHover: MenuId | null = null;
  /** the last option a fingertip was over (the fingertip swings away while a fist closes) */
  private menuMemo: { id: MenuId; at: number } | null = null;
  private menuAway = 0;
  private clipText = "";
  clipboard: ClipboardLike | null = null;
  private palmSince = 0;
  private palmLastOk = 0;
  private palmDone = false;
  dirty = true;

  private mouse: Pointer = { id: "mouse", sx: 0, sy: 0, depth: 1, role: "main", grab: null };
  private zc = 1;
  private idc = 1;
  private toastId = 1;
  private lastNow = 0;
  private saveDirty = false;
  private spawnCooldown = 0;

  constructor(W: number, H: number) {
    this.W = W;
    this.H = H;
    try {
      this.mainHand = localStorage.getItem(MAIN_KEY) === "left" ? "left" : "right";
      this.dark = localStorage.getItem(DARK_KEY) === "1";
      this.snapOn = localStorage.getItem(SNAP_KEY) !== "0";
    } catch {
      /* ignore */
    }
    try {
      localStorage.removeItem("airboard:calib"); // (a calibration saved by an earlier version is not used any more)
    } catch {
      /* ignore */
    }
    migrateLegacy();
    this.boardId = lastBoardId() ?? newBoardId();
    this.load();
  }

  /* ------------------------------------------------------------------ */
  /* basics                                                              */
  /* ------------------------------------------------------------------ */

  resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.dirty = true;
  }

  touch() {
    this.dirty = true;
    this.saveDirty = true;
  }

  /** the sizes of the round buttons around cards and groups: smaller in the touch / mouse mode */
  private get bub() {
    return this.touchUi
      ? { max: 30, min: 22, gap: 6, above: 12, swMax: 20, swMin: 15, swGap: 5, bar: 36, nameH: 24, nameW: 128, nameMinW: 84 }
      : { max: BUB_MAX_D, min: BUB_MIN_D, gap: BUB_GAP, above: BAR_ABOVE, swMax: SW_MAX_D, swMin: SW_MIN_D, swGap: SW_GAP, bar: BUB_MAX_D, nameH: NAME_H, nameW: NAME_W, nameMinW: NAME_MIN_W };
  }

  private uid() {
    return `c${Date.now().toString(36)}${(this.idc++).toString(36)}`;
  }

  card(id: string): Card | undefined {
    return this.cards.find((c) => c.id === id);
  }

  membersOf(gid: string): Card[] {
    return this.cards.filter((c) => c.groupId === gid).sort((a, b) => a.stack - b.stack);
  }

  private groupOf(card: Card): Card[] {
    return card.groupId ? this.membersOf(card.groupId) : [card];
  }

  anchorOf(card: Card): Card {
    return this.groupOf(card)[0] ?? card;
  }

  scaleOf(layer: Layer) {
    return layer === "bg" ? BG_SCALE : 1;
  }

  worldOf(sx: number, sy: number): XY {
    return { x: (sx - this.view.panX) / this.view.zoom, y: (sy - this.view.panY) / this.view.zoom };
  }

  get activeCard(): Card | undefined {
    return this.activeId ? this.card(this.activeId) : undefined;
  }

  /** a hand (or the mouse) is dragging cards around */
  get moving(): boolean {
    return [...this.tracks, this.mouse].some((p) => p.grab?.kind === "move");
  }

  stats() {
    let fg = 0;
    let bg = 0;
    for (const c of this.cards) c.layer === "fg" ? fg++ : bg++;
    return { fg, bg };
  }

  toast(text: string) {
    this.toasts.push({ id: this.toastId++, text: t(text), until: performance.now() + 2800 });
    if (this.toasts.length > 3) this.toasts.shift();
    this.dirty = true;
  }

  /** called once per display frame with this frame's measurements */
  recordFrame(
    now: number,
    s: { detMs: number; ageMs: number; stepMs: number; hands: number; cam: number; skipped: number; rvfc: boolean; delegate: string; live: boolean },
  ) {
    const push = (a: number[]) => {
      a.push(now);
      if (a.length > 61) a.shift();
    };
    push(this.appTs);
    if (s.cam !== this.camSeen) {
      this.camSeen = s.cam;
      push(this.camTs);
    }
    const rate = (a: number[]) => (a.length > 1 ? ((a.length - 1) * 1000) / (a[a.length - 1] - a[0]) : 0);
    const ema = (prev: number, v: number) => prev + (v - prev) * 0.1;
    const d = this.diag;
    d.camFps = rate(this.camTs);
    d.appFps = rate(this.appTs);
    d.detMs = ema(d.detMs, s.detMs);
    d.detMax = Math.max(d.detMax * 0.97, s.detMs);
    d.detLast = s.detMs;
    d.stepMs = ema(d.stepMs, s.stepMs);
    d.ageMs = ema(d.ageMs, s.ageMs);
    d.hands = s.hands;
    d.skipped = s.skipped;
    d.rvfc = s.rvfc;
    d.delegate = s.delegate;
    d.live = s.live;
    let lag = 0;
    for (const t of this.tracks) lag = Math.max(lag, t.palm.lag, t.tip.lag);
    d.smoothMs = lag;
    if (d.on) this.dirty = true;
  }

  setMainHand(h: MainHand) {
    this.mainHand = h;
    try {
      localStorage.setItem(MAIN_KEY, h);
    } catch {
      /* ignore */
    }
    this.toast(`Main hand: ${h === "right" ? "right" : "left"}`);
    this.dirty = true;
  }

  /* ------------------------------------------------------------------ */
  /* persistence                                                         */
  /* ------------------------------------------------------------------ */

  private makeCard(x: number, y: number, text = ""): Card {
    this.zc++;
    return {
      id: this.uid(),
      x,
      y,
      tx: x,
      ty: y,
      w: CARD_W,
      h: MIN_H,
      text,
      fontSize: DEFAULT_FONT,
      layer: "fg",
      preview: null,
      color: COLORS.card,
      groupId: null,
      stack: 0,
      st: 0,
      s: 1,
      o: 1,
      z: this.zc,
      dragging: false,
      marks: [],
      ox: 0,
      oy: 0,
    };
  }

  /** the whole board, as it is saved (in the browser and in the .md file) */
  snapshot(): BoardData {
    return {
      cards: this.cards.map((c) => ({
        id: c.id,
        // cards that are put away are saved where they belong, not where the pile is
        x: this.stash?.homes[c.id]?.tx ?? c.tx,
        y: this.stash?.homes[c.id]?.ty ?? c.ty,
        w: c.w,
        h: c.h,
        text: c.text,
        fontSize: c.fontSize,
        layer: c.layer,
        color: c.color,
        groupId: c.groupId,
        stack: c.stack,
        z: c.z,
        marks: c.marks,
      })),
      ver: 2,
      rel: this.relations,
      names: this.groupNames,
      view: this.savedView ?? this.view,
      zc: this.zc,
      exp: Object.fromEntries(this.expanded),
    };
  }

  flush() {
    if (!this.saveDirty) return;
    this.saveDirty = false;
    try {
      localStorage.setItem(boardKey(this.boardId), JSON.stringify(this.snapshot()));
      saveMeta(this.boardId, this.boardName, this.cards.length);
    } catch {
      /* ignore */
    }
    this.onFlush?.();
  }

  /** the board as the text of a .md file */
  markdown(): string {
    return boardToMarkdown(this.boardName, this.snapshot());
  }

  /** the .md text of any saved board (not only the open one), with its title */
  markdownOf(id: string): { name: string; md: string } | null {
    if (id === this.boardId) return { name: this.boardName, md: this.markdown() };
    const raw = readBoardRaw(id);
    if (!raw) return null;
    try {
      const name = boardMetaName(id) ?? DEFAULT_NAME;
      return { name, md: boardToMarkdown(name, JSON.parse(raw) as BoardData) };
    } catch {
      return null;
    }
  }

  private load(): boolean {
    this.boardName = boardMetaName(this.boardId) ?? DEFAULT_NAME;
    try {
      const raw = localStorage.getItem(boardKey(this.boardId));
      if (!raw) return false;
      return this.applyData(JSON.parse(raw));
    } catch {
      return false;
    }
  }

  /** puts a saved board (from the browser, or from a .md file) in place of what is on the screen. false = it had no cards. */
  private applyData(d: BoardData, allowEmpty = false): boolean {
    try {
      if (!Array.isArray(d.cards)) return false;
      // the explanation cards the board used to start with are not wanted any more
      d.cards = d.cards.filter((c: { text?: string }) => !DEFAULT_TEXTS.has(c.text ?? ""));
      if (d.cards.length === 0 && !allowEmpty) return false;
      this.cards = d.cards.map((c: Partial<Card> & { id: string }) => {
        const layer: Layer = c.layer === "bg" ? "bg" : "fg";
        return {
          id: c.id,
          x: c.x ?? 0,
          y: c.y ?? 0,
          tx: c.x ?? 0,
          ty: c.y ?? 0,
          w: c.w ?? CARD_W,
          h: c.h ?? CARD_H,
          text: c.text ?? "",
          fontSize: c.fontSize ?? DEFAULT_FONT,
          layer,
          preview: null,
          color: CARD_COLORS.includes(c.color as string) ? (c.color as string) : COLORS.card,
          groupId: c.groupId ?? null,
          stack: c.stack ?? 0,
          st: c.stack ?? 0,
          s: this.scaleOf(layer),
          o: layer === "bg" ? BG_OPACITY : 1,
          z: c.z ?? 1,
          dragging: false,
          marks: Array.isArray(c.marks) ? c.marks : [],
          ox: 0,
          oy: 0,
        } as Card;
      });
      // (boards saved before decks were positioned by their top edge stored their centre)
      if ((d.ver ?? 1) < 2) {
        for (const c of this.cards) {
          if (!c.groupId) continue;
          const dy = (c.h * this.scaleOf(c.layer)) / 2;
          c.y -= dy;
          c.ty -= dy;
        }
      }
      const ids = new Set(this.cards.map((c) => c.id));
      this.relations = (Array.isArray(d.rel) ? d.rel : []).filter((r: unknown) => Array.isArray(r) && ids.has(r[0]) && ids.has(r[1]) && r[0] !== r[1]);
      const gids = new Set(this.cards.map((c) => c.groupId).filter(Boolean) as string[]);
      this.groupNames = {};
      if (d.names && typeof d.names === "object") {
        for (const k of Object.keys(d.names)) if (gids.has(k) && typeof d.names[k] === "string") this.groupNames[k] = d.names[k];
      }
      if (d.view && typeof d.view.zoom === "number") this.view = { ...d.view };
      // (groups that were left expanded stay expanded: each card goes straight to its place in the frame)
      this.expanded.clear();
      this.expCols.clear();
      this.expP = {};
      this.expMemo.clear();
      if (d.exp && typeof d.exp === "object") {
        for (const k of Object.keys(d.exp)) {
          const n = Math.round(Number(d.exp[k]));
          if (gids.has(k) && this.membersOf(k).length > 1 && n >= 1 && n <= 12) {
            this.expanded.set(k, n);
            this.expCols.set(k, n);
            this.expP[k] = 1;
          }
        }
        for (const [gid] of this.expanded) {
          const lay = this.expLayout(gid);
          if (lay) for (const c of this.membersOf(gid)) {
            c.ox = lay.pos[c.id]?.dx ?? 0;
            c.oy = lay.pos[c.id]?.dy ?? 0;
          }
        }
      }
      this.zc = Math.max(d.zc ?? 1, ...this.cards.map((c) => c.z)) + 1;
      // (a deck always has a title: it reads "Untitled" until it is given one)
      for (const gid of gids) if (!(gid in this.groupNames) && this.membersOf(gid).length > 1) this.groupNames[gid] = DEFAULT_NAME;
      return true;
    } catch {
      return false;
    }
  }

  /** everything in memory goes back to an empty board (nothing is saved or deleted here) */
  private resetState() {
    this.stopVoice();
    if (this.kbOpen) this.closeKeyboard(false);
    this.cards = [];
    this.relations = [];
    this.groupNames = {};
    this.nameWant = null;
    this.activeId = null;
    this.selectedGroup = null;
    this.stash = null;
    this.paletteOpen = false;
    this.controlsOn = false;
    this.confirm = null;
    this.linkFrom = null;
    this.kbWant = null;
    this.savedView = null;
    this.viewAnim = null;
    this.spread = null;
    this.expanded.clear();
    this.expCols.clear();
    this.expP = {};
    this.expMemo.clear();
    this.multi.clear();
    this.marquee = null;
    this.marqueeHits.clear();
    this.selAnchor = null;
    this.menu = null;
    this.view = { zoom: 1, panX: 0, panY: 0 };
    this.dirty = true;
  }

  clearAll() {
    this.resetState();
    this.touch();
  }

  /* boards ----------------------------------------------------------------- */

  /** the saved boards (the one that is open is saved first so that it is in the list) */
  boards(): BoardMeta[] {
    this.flush();
    return listBoards(this.boardId);
  }

  /** an empty board, called "Untitled": the one that was open is saved as it is */
  newBoard() {
    this.flush();
    this.boardId = newBoardId();
    this.resetState();
    this.boardName = DEFAULT_NAME;
    setLastBoard(this.boardId);
  }

  /** opens a saved board: the one that was open is saved as it is */
  openBoard(id: string) {
    if (id === this.boardId) return;
    this.flush();
    this.boardId = id;
    this.resetState();
    this.load();
    setLastBoard(id);
  }

  /** a board that came from a .md file becomes a board of its own (the one that was open is saved as it is) */
  importBoard(title: string, data: BoardData) {
    this.flush();
    this.boardId = newBoardId();
    this.resetState();
    this.applyData(data, true);
    this.boardName = title.trim().slice(0, 60) || DEFAULT_NAME;
    setLastBoard(this.boardId);
    this.touch();
    this.flush();
  }

  removeBoard(id: string) {
    removeBoardData(id);
    if (id === this.boardId) {
      this.boardId = newBoardId();
      this.resetState();
      this.boardName = DEFAULT_NAME;
    }
  }

  /** the title of the open board (typed in the small box at the top of the screen) */
  setBoardName(name: string) {
    const t = name.slice(0, 60);
    if (t === this.boardName) return;
    this.boardName = t;
    this.touch();
  }

  renameBoard(id: string, name: string) {
    if (id === this.boardId) this.setBoardName(name.trim() || DEFAULT_NAME);
    renameBoardMeta(id, name);
  }

  /* ------------------------------------------------------------------ */
  /* geometry                                                            */
  /* ------------------------------------------------------------------ */

  place(c: Card): Placement {
    const stashed = this.isStashed(c);
    // A deck: the cards are lined up exactly on each other (same width, no tilt) and a deck is positioned by its TOP
    // edge, so cards of different heights hang from the same line. Every card further down sits a little lower: the
    // top card rises above the rest. (An expanded group: each card glides from the deck to its place in the frame.)
    const deck = !!c.groupId && !stashed;
    let k = 1;
    if (this.spread && c.groupId === this.spread.gid) k *= 1 - this.spread.p;
    if (deck) k *= 1 - this.expAmt(c.groupId);
    const down = stashed ? Math.min(c.st, 5) * PILE_FAN * PILE_DY : deck ? this.deckDrop(c) * k : 0;
    return {
      cx: c.x + (stashed ? 0 : c.ox * c.s),
      cy: c.y + (stashed ? 0 : c.oy * c.s) + (deck ? (c.h * c.s) / 2 : 0) + down * c.s,
      rot: 0,
      s: c.s,
    };
  }

  /* ---- expansion: all the cards of a group laid out in a frame, to be seen at one glance ------------------------- */

  /** how far a group is open right now: 0 = a closed deck, 1 = fully open in its frame (it glides between) */
  expAmt(gid: string | null): number {
    return gid ? (this.expP[gid] ?? 0) : 0;
  }

  /** the group is expanded (or opening) */
  isExpanded(gid: string | null): boolean {
    return !!gid && this.expanded.has(gid);
  }

  /** where the cards of an expanded group sit, and the frame around them */
  expLayout(gid: string): ExpLayout | null {
    const cols = this.expanded.get(gid) ?? this.expCols.get(gid);
    if (!cols) return null;
    const m = this.membersOf(gid);
    if (m.length < 2) return null;
    const key = `${cols}|${m.map((c) => `${c.id}:${Math.round(c.h)}:${c.w}`).join(",")}`;
    const hit = this.expMemo.get(gid);
    if (hit && hit.key === key) return hit.lay;
    const nc = Math.max(1, Math.min(cols, m.length));
    const colW = Math.max(...m.map((c) => c.w));
    const totalW = nc * colW + (nc - 1) * EXP_GAP;
    const pos: Record<string, { dx: number; dy: number }> = {};
    let y = 0;
    for (let i = 0; i < m.length; i += nc) {
      const row = m.slice(i, i + nc);
      row.forEach((c, k) => {
        pos[c.id] = { dx: -totalW / 2 + k * (colW + EXP_GAP) + colW / 2, dy: y };
      });
      y += Math.max(...row.map((c) => c.h)) + EXP_GAP;
    }
    const lay: ExpLayout = { pos, fx: -totalW / 2 - EXP_PAD, fy: -EXP_PAD_TOP, fw: totalW + 2 * EXP_PAD, fh: EXP_PAD_TOP + (y - EXP_GAP) + EXP_PAD };
    this.expMemo.set(gid, { key, lay });
    return lay;
  }

  /** the frame of an expanded group (world px, as it is right now: it grows out of the closed deck); null = the group is closed */
  expFrame(gid: string): { x: number; y: number; w: number; h: number; e: number } | null {
    const e = this.expAmt(gid);
    if (e < 0.004) return null;
    const lay = this.expLayout(gid);
    const a = this.membersOf(gid)[0];
    if (!lay || !a) return null;
    // (the frame grows out of the closed deck: its edges slide from the deck's to their own)
    const bottom0 = this.deckBottom(gid);
    const x0 = -a.w / 2;
    const w0 = a.w;
    const x = x0 + (lay.fx - x0) * e;
    const y = lay.fy * e;
    const w = w0 + (lay.fw - w0) * e;
    const bottom = bottom0 + (lay.fy + lay.fh - bottom0) * e;
    return { x: a.x + x * a.s, y: a.y + y * a.s, w: w * a.s, h: (bottom - y) * a.s, e };
  }

  /** where each card of a closed deck hangs, below the front card's top edge (unscaled px), by the place it has in the deck */
  private deckOffsets(gid: string): number[] {
    const m = this.membersOf(gid);
    const key = m.map((c) => `${c.id}:${Math.round(c.h)}`).join("|");
    const hit = this.deckMemo.get(gid);
    if (hit && hit.key === key) return hit.offs;
    const offs = [0];
    for (let i = 1; i < m.length; i++) offs.push(i <= DECK_SHOWN ? offs[i - 1] + m[i - 1].h - DECK_TUCK : offs[i - 1]);
    this.deckMemo.set(gid, { key, offs });
    return offs;
  }

  /** how far below the front card's top edge a card of a closed deck hangs (it glides as the card changes its place in the deck) */
  private deckDrop(c: Card): number {
    const offs = this.deckOffsets(c.groupId as string);
    const p = Math.min(Math.max(c.st, 0), DECK_SHOWN);
    const lo = Math.min(Math.floor(p), offs.length - 1);
    const hi = Math.min(Math.ceil(p), offs.length - 1);
    return offs[lo] + (offs[hi] - offs[lo]) * (p - Math.floor(p));
  }

  /** how far down a closed deck reaches below the front card's top edge (unscaled px) */
  private deckBottom(gid: string): number {
    const offs = this.deckOffsets(gid);
    let b = 0;
    this.membersOf(gid).forEach((c, i) => {
      b = Math.max(b, offs[i] + c.h);
    });
    return b;
  }

  /** an expanded group: its title sits this far above the front card (card px) — above the frame, not in it */
  titleUp(c: Card): number {
    if (!c.groupId || c.stack !== 0 || this.isStashed(c)) return 0;
    return EXP_PAD_TOP * this.expAmt(c.groupId);
  }

  /** how many columns an opening group gets: as square as it can be, as many as fit across the screen */
  private pickCols(m: Card[]): number {
    const n = m.length;
    const s = this.scaleOf(m[0].layer);
    const colW = Math.max(...m.map((c) => c.w));
    const room = (this.W / this.view.zoom) * 0.94 / s - 2 * EXP_PAD;
    const fit = Math.max(1, Math.floor((room + EXP_GAP) / (colW + EXP_GAP)));
    const want = n <= 3 ? n : Math.ceil(Math.sqrt(n));
    return Math.max(1, Math.min(want, fit));
  }

  /** the eye button: open the group's cards in a frame (they all show at once) — or close them back into a deck */
  toggleExpand(gid?: string | null) {
    const id = gid ?? this.selectedGroup;
    if (!id) return;
    const m = this.membersOf(id);
    if (m.length < 2) return;
    this.linkFrom = null;
    this.paletteOpen = false;
    if (this.expanded.has(id)) {
      this.expanded.delete(id);
      // (a card that was typed in, and would be hidden in the deck, is let go of)
      if (this.activeCard?.groupId === id && this.activeCard.stack !== 0) this.setActive(null);
      this.toast("Group closed");
    } else {
      // as many columns as fit across the screen — fewer if the wider frame would lie on other cards
      const mine = new Set(m.map((c) => c.id));
      const others: Box[] = [];
      const seen = new Set(mine);
      for (const c of this.cards) {
        if (seen.has(c.id) || this.isStashed(c)) continue;
        const u = this.unitCards(c).filter((x) => !mine.has(x.id));
        for (const x of u) seen.add(x.id);
        if (u.length) others.push(this.unitBox(u));
      }
      const clash = (b: Box) => others.some((o) => b.x < o.x + o.w + 10 && b.x + b.w + 10 > o.x && b.y < o.y + o.h + 10 && b.y + b.h + 10 > o.y);
      const ideal = this.pickCols(m);
      let cols = ideal;
      for (let k = ideal; k >= 1; k--) {
        this.expanded.set(id, k);
        this.expCols.set(id, k);
        if (!clash(this.unitBox(m))) {
          cols = k;
          break;
        }
      }
      this.expanded.set(id, cols);
      this.expCols.set(id, cols);
      this.bringToFront(m);
      // the frame must be on the screen and should not lie on other cards: it moves a little if it has to — and if there is no free place
      // close by, it simply opens where it is
      const box = this.unitBox(m);
      const tl = this.worldOf(8, 70);
      const br = this.worldOf(this.W - 8, this.H - 96);
      let dx = 0;
      let dy = 0;
      if (box.w <= br.x - tl.x) dx = box.x < tl.x ? tl.x - box.x : box.x + box.w > br.x ? br.x - box.x - box.w : 0;
      if (box.h <= br.y - tl.y) dy = box.y < tl.y ? tl.y - box.y : box.y + box.h > br.y ? br.y - box.y - box.h : 0;
      if (dx || dy) for (const c of m) {
        c.tx += dx;
        c.ty += dy;
      }
      this.settle([m], 240, true);
      this.toast("Group expanded");
    }
    this.sfx("paper");
    this.touch();
  }

  /** the y of a card's centre / top edge, whatever kind of position it has (a card in a deck is held by its top edge) */
  private centreY(c: Card): number {
    return c.groupId && !this.isStashed(c) ? c.ty + (c.h * this.scaleOf(c.layer)) / 2 : c.ty;
  }
  private topY(c: Card): number {
    return c.groupId && !this.isStashed(c) ? c.ty : c.ty - (c.h * this.scaleOf(c.layer)) / 2;
  }
  /** a card leaves its deck: its top edge becomes its centre again, without a jump on the screen. Call BEFORE clearing groupId. */
  private leaveDeck(c: Card) {
    c.ty += (c.h * this.scaleOf(c.layer)) / 2;
    c.y += (c.h * c.s) / 2;
  }

  order(): Card[] {
    const rank = (c: Card) => (c.dragging ? 2 : c.layer === "fg" ? 1 : 0);
    return this.cards.slice().sort((a, b) => rank(a) - rank(b) || a.z - b.z);
  }

  hitTest(
    wx: number,
    wy: number,
    opts: { filter?: (c: Card) => boolean; margin?: number } = {},
  ): Hit | null {
    const margin = opts.margin ?? 10;
    const ord = this.order();
    for (let i = ord.length - 1; i >= 0; i--) {
      const c = ord[i];
      if (opts.filter && !opts.filter(c)) continue;
      if (this.isStashed(c)) continue;
      const p = this.place(c);
      const dx = wx - p.cx;
      const dy = wy - p.cy;
      const cos = Math.cos(-p.rot);
      const sin = Math.sin(-p.rot);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const hw = (c.w / 2) * p.s;
      const hh = (c.h / 2) * p.s;
      if (Math.abs(lx) <= hw + margin && Math.abs(ly) <= hh + margin) return { card: c };
    }
    return null;
  }

  /** cards (whole stacks) touched by a screen-space frame */
  private cardsInFrame(m: Marquee): Set<string> {
    const a = this.worldOf(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1));
    const b = this.worldOf(Math.max(m.x0, m.x1), Math.max(m.y0, m.y1));
    const out = new Set<string>();
    for (const c of this.cards) {
      const p = this.place(c);
      const hw = (c.w / 2) * p.s;
      const hh = (c.h / 2) * p.s;
      if (this.isStashed(c) || p.cx + hw < a.x || p.cx - hw > b.x || p.cy + hh < a.y || p.cy - hh > b.y) continue;
      if (c.groupId) for (const g of this.membersOf(c.groupId)) out.add(g.id);
      else out.add(c.id);
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* card operations                                                     */
  /* ------------------------------------------------------------------ */

  bringToFront(cards: Card[]) {
    this.zc++;
    for (const c of cards) c.z = this.zc - c.stack * 0.001;
  }

  addCard(sx: number, sy: number, opts: { text?: string; activate?: boolean } = {}): Card | null {
    if (this.cards.length >= MAX_CARDS) {
      this.toast("Card limit reached");
      return null;
    }
    const w = this.worldOf(sx, sy);
    const c = this.makeCard(w.x, w.y, opts.text ?? "");
    c.s = 0.6;
    c.o = 0;
    this.cards.push(c);
    this.multi.clear();
    if (opts.activate !== false) {
      this.activeId = c.id;
      this.controlsOn = this.touchUi; // (a new card never inherits the buttons of the one that was selected before)
    }
    this.refocus();
    this.touch();
    return c;
  }

  /**
   * A card is exactly as tall as its text needs (the card reports how tall that is). The top edge stays where it is
   * and the card grows / shrinks downwards; a card in a deck keeps its centre so that the deck stays together.
   */
  setCardHeight(id: string, h: number): boolean {
    const c = this.card(id);
    if (!c) return false;
    const nh = clamp(Math.round(h), MIN_H, MAX_H);
    if (Math.abs(nh - c.h) < 0.5) return false;
    if (!c.groupId) {
      c.ty += ((nh - c.h) * this.scaleOf(c.layer)) / 2;
      c.y += ((nh - c.h) * c.s) / 2;
    }
    c.h = nh;
    this.touch();
    return true;
  }

  /** the text box changed (physical keyboard): keep the highlights where they belong */
  setText(id: string, text: string, caret?: number) {
    const c = this.card(id);
    if (!c) return;
    if (c.text !== text) {
      if (c.marks.length) {
        const a = Array.from(c.text);
        const b = Array.from(text);
        const m = Math.min(a.length, b.length);
        let p = 0;
        while (p < m && a[p] === b[p]) p++;
        let sfx = 0;
        while (sfx < m - p && a[a.length - 1 - sfx] === b[b.length - 1 - sfx]) sfx++;
        const removed = a.length - p - sfx;
        const inserted = b.length - p - sfx;
        c.marks = mergeMarks(c.marks.map((mk) => shiftMark(mk, p, removed, inserted)).filter((mk): mk is [number, number] => !!mk));
      }
      c.text = text;
    }
    if (id === this.activeId) {
      this.caretFor = id;
      this.caret = caret ?? cpLen(text);
      this.selAnchor = null;
      this.closeMenu();
    }
    this.touch();
  }

  setActive(id: string | null) {
    if (this.activeId === id) return;
    this.activeId = id;
    if (id !== this.kbWant) this.kbWant = null;
    this.confirm = null; // (selecting something else drops the question)
    this.controlsOn = false;
    this.paletteOpen = false;
    this.selAnchor = null;
    this.closeMenu();
    if (this.kbOpen) {
      if (id) this.focusCard();
      else this.closeKeyboard(false);
    }
    if (this.voiceOn) {
      if (id) this.focusVoice();
      else this.stopVoice();
    }
    this.dirty = true;
  }

  toggleActive(id: string) {
    this.setActive(this.activeId === id ? null : id);
  }

  /** Removes the cards for good (only ever called once the "delete?" question was answered with yes). */
  private deleteCards(ids: string[]) {
    const set = new Set(ids);
    this.relations = this.relations.filter(([a, b]) => !set.has(a) && !set.has(b));
    const gids = new Set(this.cards.filter((c) => set.has(c.id) && c.groupId).map((c) => c.groupId as string));
    this.cards = this.cards.filter((c) => !set.has(c.id));
    if (this.stash) {
      for (const id of ids) delete this.stash.homes[id];
      if (!Object.keys(this.stash.homes).length) this.stash = null;
    }
    gids.forEach((g) => this.normalizeGroup(g));
    if (this.activeId && set.has(this.activeId)) this.setActive(null);
    if (this.linkFrom?.some((id) => set.has(id))) this.linkFrom = null;
    for (const id of ids) this.multi.delete(id);
    this.syncGroupState();
    this.touch();
  }

  /** The bin circle above the selected card. */
  private normalizeGroup(gid: string) {
    const m = this.membersOf(gid);
    m.forEach((c, i) => (c.stack = i));
    if (m.length <= 1) {
      delete this.groupNames[gid];
      m.forEach((c) => {
        this.leaveDeck(c);
        c.groupId = null;
        c.stack = 0;
      });
    }
  }

  private syncGroupState() {
    if (this.selectedGroup && this.membersOf(this.selectedGroup).length < 2) this.selectedGroup = null;
    for (const gid of [...this.expanded.keys()]) if (this.membersOf(gid).length < 2) this.expanded.delete(gid);
  }

  private merge(dragged: Card[], target: Card) {
    const targetMembers = this.groupOf(target);
    const anchor = targetMembers[0];
    const isNew = !target.groupId;
    const gid = target.groupId ?? `g${this.uid()}`;
    // a group keeps its name when it is put onto another card (the one that has a name wins)
    if (!this.groupNames[gid]) {
      for (const d of dragged) {
        if (d.groupId && d.groupId !== gid && this.groupNames[d.groupId]) {
          this.groupNames[gid] = this.groupNames[d.groupId];
          break;
        }
      }
    }
    for (const d of dragged) if (d.groupId && d.groupId !== gid) delete this.groupNames[d.groupId];
    // the target stays exactly where it is: the deck hangs from its top edge
    const top = this.topY(anchor);
    const front = dragged.slice().sort((a, b) => a.stack - b.stack);
    const order = [...front, ...targetMembers];
    // a card that joins a deck is held by its top edge from now on (no jump on the screen)
    for (const c of order) if (!c.groupId) c.y -= (c.h * c.s) / 2;
    order.forEach((c, i) => {
      c.groupId = gid;
      c.stack = i;
      c.layer = anchor.layer;
      c.tx = anchor.tx;
      c.ty = top;
    });
    this.bringToFront(order);
    this.syncGroupState();
    this.toast(`Stacked · ${order.length} cards`);
    this.sfx("paper");
    // the new deck must not lie on (or cover) another card
    this.settle([order]);
    // a brand-new group is called "Untitled", is selected at once, and its name is selected in the name field: typing replaces it
    if (isNew) {
      if (!this.groupNames[gid]) this.groupNames[gid] = "Untitled";
      this.selectGroup(gid, true);
      this.nameWant = "new";
    }
  }

  groupName(gid: string | null): string {
    return gid ? (this.groupNames[gid] ?? "").trim() : "";
  }

  setGroupName(gid: string, text: string) {
    const t = text.slice(0, NAME_MAX);
    if (t.trim()) this.groupNames[gid] = t;
    else delete this.groupNames[gid];
    this.touch();
  }

  /* groups: select / browse / expand ------------------------------------ */

  selectGroup(gid: string, quiet = false) {
    if (this.membersOf(gid).length < 2) return;
    this.selectedGroup = gid;
    this.setActive(null);
    this.bringToFront(this.membersOf(gid));
    if (this.touchUi) this.panRoom(gid);
    if (!quiet) this.toast(this.touchUi ? "Group selected · tap: next card · hold or Enter: type" : "Group selected · fist again = next card · the first button under it takes the top card out · pinch + spread to ungroup");
    this.dirty = true;
  }

  /**
   * The group-name field, in screen pixels, ABOVE the selected group with some room between them. With touch / mouse it shares one line
   * with the link button (the name on the left, the button at its right); with the hands it is as wide as the group (96–150 px).
   * (The group's buttons are in `cardBubbles`.)
   */
  nameField(): { x: number; y: number; w: number; h: number } | null {
    const gid = this.selectedGroup;
    if (!gid || this.typing || this.moving || this.marquee || this.multi.size || this.confirm) return null;
    const m = this.membersOf(gid);
    const top = m[0];
    if (!top || this.isStashed(top)) return null;
    const frame = this.multiBox(m);
    const e = this.screenEdges(top);
    if (this.touchUi) {
      const g = this.groupRow(frame);
      // (the title tag sits 8 card-px in from the card's left edge: the text box starts exactly where the tag does)
      const x = Math.max(8, Math.min(e.left, g.lx - g.r - 8 - 70)); // (the title starts exactly at the card's left edge)
      return { x, y: g.cy - g.r, w: g.lx - g.r - 8 - x, h: g.r * 2 };
    }
    const b = this.bub;
    const w = clamp(frame.right - frame.left, b.nameMinW, b.nameW);
    const x = clamp(e.left, 8, Math.max(8, this.W - w - 8));
    let y = frame.top - 16 - b.nameH;
    if (y < BUB_TOP - 4) y = this.buttonRow(frame, 3).bottom + 8;
    return { x, y, w, h: b.nameH };
  }

  /**
   * The title of a group is a tag sitting on its front card. While the group is selected it rises (the card draws it) to the row of the
   * link button, so that both are on one line. This is how far above the card's top edge the tag's CENTRE then is (screen px);
   * null = it stays on the card's edge.
   */
  titleRise(): number | null {
    const gid = this.selectedGroup;
    if (!gid) return null;
    const top = this.membersOf(gid)[0];
    if (!top || this.isStashed(top)) return null;
    // (an expanded group's title rises out of its frame: the frame's top edge is higher than the front card's)
    const lift = this.screenEdges(top).top - this.multiBox(this.membersOf(gid)).top;
    if (this.touchUi) return Math.round(lift + Math.round(this.bub.max * 0.5) + 18); // (the link button's centre: see groupRow)
    const b = this.bub;
    // with the hands: where the name field is (not when that is under the deck's buttons, there is no room above it)
    return this.multiBox(this.membersOf(gid)).top - 16 - b.nameH < BUB_TOP - 4 ? null : Math.round(lift + 16 + b.nameH / 2);
  }

  /** (touch / mouse) a deck that has just been selected is slid down, softly, if it is so high that its title / link row would not be on the screen */
  private panRoom(gid: string) {
    const front = this.membersOf(gid)[0];
    if (!front) return;
    const need = 96;
    const shift = this.viewAnim ? this.viewAnim.panY - this.view.panY : 0;
    // (where the top of the deck is going to be: the cards behind the front one rise above it, an expanded group's frame too)
    const up = this.expanded.has(gid) ? EXP_PAD_TOP : 0;
    const top = this.view.panY + shift + this.view.zoom * (front.ty - up * this.scaleOf(front.layer));
    if (top >= need) return;
    const base = this.viewAnim ?? this.view;
    this.viewTau = 260;
    this.viewAnim = { zoom: base.zoom, panX: base.panX, panY: base.panY + (need - top) };
    this.dirty = true;
  }

  /**
   * (touch / mouse) the selected deck's top card is typed in: a hold on the deck, or Enter on a computer. With a phone it opens the keyboard.
   * false = there is no deck selected.
   */
  typeInGroup(sound: Sfx = "key"): boolean {
    const gid = this.selectedGroup;
    if (!gid) return false;
    const top = this.membersOf(gid)[0];
    if (!top) return false;
    this.linkFrom = null;
    this.setActive(top.id);
    this.kbWant = top.id;
    this.sfx(sound);
    return true;
  }

  /** is this screen point on the group-name field? (a fist or pinch there puts the keyboard cursor in it) */
  nameAt(sx: number, sy: number): boolean {
    const n = this.nameField();
    return !!n && sx >= n.x - 6 && sx <= n.x + n.w + 6 && sy >= n.y - 6 && sy <= n.y + n.h + 6;
  }

  /** The front card leaves the selected group and slides out beside it. */
  takeOutTop() {
    const gid = this.selectedGroup;
    if (!gid) return;
    const m = this.membersOf(gid);
    if (m.length < 2) return;
    const top = m[0];
    this.leaveDeck(top);
    top.groupId = null;
    top.stack = 0;
    top.tx += top.w * this.scaleOf(top.layer) + 36;
    this.normalizeGroup(gid);
    this.syncGroupState();
    const rest = this.membersOf(gid);
    if (rest.length > 1) this.bringToFront(rest);
    this.bringToFront([top]);
    this.settle([[top]]);
    this.toast(rest.length > 1 ? "Taken out of the group" : "Taken out · the group is gone (one card left)");
    this.sfx("paper");
    this.touch();
  }

  /**
   * Where the cards of a deck go when it is ungrouped: one column going DOWN from the top of the deck (the top card
   * stays where it is), the next card under it and so on. Only when the column cannot fit on the screen does it go on in
   * a second column beside the first. Each entry is the card's centre x and its top edge (world).
   */
  private ungroupLayout(m: Card[]): Record<string, { tx: number; top: number }> {
    const gap = 26;
    const s = this.scaleOf(m[0].layer);
    const anchor = m[0];
    const colW = Math.max(...m.map((c) => c.w)) * s;
    const tl = this.worldOf(0, 90);
    const br = this.worldOf(this.W, this.H - 20);
    const availH = Math.max(br.y - tl.y, 160);
    // fill a column from the top; start the next one when the card would not fit any more
    const cols: Card[][] = [[]];
    let used = 0;
    for (const c of m) {
      const h = c.h * s;
      const cur = cols[cols.length - 1];
      if (cur.length && used + gap + h > availH) {
        cols.push([]);
        used = 0;
      }
      const col = cols[cols.length - 1];
      used += (col.length ? gap : 0) + h;
      col.push(c);
    }
    const totalW = cols.length * colW + (cols.length - 1) * gap;
    const left = clamp(anchor.tx - totalW / 2, tl.x + 16, Math.max(tl.x + 16, br.x - totalW - 16));
    const out: Record<string, { tx: number; top: number }> = {};
    cols.forEach((col, k) => {
      const colH = col.reduce((a, c) => a + c.h * s, 0) + (col.length - 1) * gap;
      // the first card keeps the top edge of the deck unless the column would run off the bottom of the screen
      let y = clamp(anchor.ty, tl.y, Math.max(tl.y, br.y - colH));
      for (const c of col) {
        out[c.id] = { tx: left + k * (colW + gap) + colW / 2, top: y };
        y += c.h * s + gap;
      }
    });
    return out;
  }

  /** the cards that move as one: a deck counts as one */
  private unitCards(c: Card): Card[] {
    return c.groupId ? this.membersOf(c.groupId) : [c];
  }

  /** the space a card (or a deck) takes up, in world px, where it is going to be (its target position) */
  private unitBox(cards: Card[]): Box {
    const a = cards[0];
    const s = this.scaleOf(a.layer);
    const f = this.footprint(cards);
    return { x: a.tx + f.x * s, y: this.topY(a) + f.y * s, w: f.w * s, h: f.h * s };
  }

  /** the room a card / deck / expanded group takes up (unscaled px), relative to its centre x and its top edge */
  private footprint(cards: Card[]): { x: number; y: number; w: number; h: number } {
    const a = cards[0];
    if (cards.length > 1 && a.groupId) {
      const lay = this.expanded.has(a.groupId) ? this.expLayout(a.groupId) : null;
      if (lay) return { x: lay.fx, y: lay.fy, w: lay.fw, h: lay.fh };
      return { x: -a.w / 2, y: 0, w: a.w, h: this.deckBottom(a.groupId) };
    }
    return { x: -a.w / 2, y: 0, w: a.w, h: Math.max(...cards.map((x) => x.h)) };
  }

  private nearBoxes(a: Box, b: Box, gap: number): boolean {
    const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
    const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
    return dx <= gap && dy <= gap;
  }

  /** two cards were pinched together: remember it (a hidden relation — it never groups or draws anything) */
  private relate(a: string, b: string) {
    if (a === b || this.relations.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return;
    this.relations.push([a, b]);
  }

  private unrelate(ids: string[]) {
    const set = new Set(ids);
    this.relations = this.relations.filter(([a, b]) => !set.has(a) && !set.has(b));
  }

  /** the units that are related to this one and still next to it (not counting the ones in `skip`) */
  private relatedUnits(unit: Card[], skip: Set<string>): Card[][] {
    const mine = new Set(unit.map((c) => c.id));
    const box = this.unitBox(unit);
    const out: Card[][] = [];
    const seen = new Set<string>();
    for (const [a, b] of this.relations) {
      const other = mine.has(a) ? b : mine.has(b) ? a : null;
      if (!other || mine.has(other) || skip.has(other) || seen.has(other)) continue;
      const oc = this.card(other);
      if (!oc || this.isStashed(oc)) continue;
      const u = this.unitCards(oc);
      for (const x of u) seen.add(x.id);
      if (this.nearBoxes(box, this.unitBox(u), RELATED_NEAR)) out.push(u);
    }
    return out;
  }

  /**
   * Whatever lies where `clear` is going to be used is moved to the nearest free place that is on the screen. A deck counts
   * as one card, and cards that were pinched together (related) move together, keeping their places next to each other.
   * `exclude` = cards that are not to be moved, `obstacles` = places to keep away from besides `clear` and the other cards.
   * Only cards on `layer` are in the way (and have to find free space); related cards on the other layer just go along.
   * Returns where each moved card is now and where it goes.
   */
  private makeRoom(clear: Box[], exclude: Set<string>, layer: Layer, obstacles: Box[] = []): Record<string, { fx: number; fy: number; tx: number; ty: number }> {
    const GAP = 24;
    const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y;
    const out: Record<string, { fx: number; fy: number; tx: number; ty: number }> = {};
    if (!clear.length) return out;
    // every card that may be moved, deck by deck
    const seen = new Set(exclude);
    const units: { cards: Card[]; box: Box; layer: Layer }[] = [];
    const unitOf = new Map<string, number>();
    for (const c of this.cards) {
      if (seen.has(c.id) || this.isStashed(c) || c.dragging) continue;
      const cards = this.unitCards(c).filter((x) => !exclude.has(x.id));
      for (const u of cards) {
        seen.add(u.id);
        unitOf.set(u.id, units.length);
      }
      units.push({ cards, box: this.unitBox(cards), layer: cards[0].layer });
    }
    // related units form one cluster
    const parent = units.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (const [a, b] of this.relations) {
      const ia = unitOf.get(a);
      const ib = unitOf.get(b);
      if (ia === undefined || ib === undefined || find(ia) === find(ib)) continue;
      if (this.nearBoxes(units[ia].box, units[ib].box, RELATED_NEAR)) parent[find(ia)] = find(ib);
    }
    const byRoot = new Map<number, number[]>();
    units.forEach((_, i) => byRoot.set(find(i), [...(byRoot.get(find(i)) ?? []), i]));
    const clusters = [...byRoot.values()];
    const inLayer = (i: number) => units[i].layer === layer;
    const moving = clusters.filter((cl) => cl.some((i) => inLayer(i) && clear.some((e) => overlaps(units[i].box, e))));
    if (!moving.length) return out;
    const movingSet = new Set(moving.flat());
    const fixed: Box[] = [...clear, ...obstacles, ...units.filter((_, i) => inLayer(i) && !movingSet.has(i)).map((u) => u.box)];
    const centre = (Math.min(...clear.map((e) => e.x)) + Math.max(...clear.map((e) => e.x + e.w))) / 2;
    const tl = this.worldOf(8, 80);
    const br = this.worldOf(this.W - 8, this.H - 8);
    // how far a box sticks out of the screen (0 = fully on it)
    const overflow = (b: Box) => Math.max(0, tl.x - b.x) + Math.max(0, b.x + b.w - br.x) + Math.max(0, tl.y - b.y) + Math.max(0, b.y + b.h - br.y);
    const roomR = br.x - Math.max(...clear.map((e) => e.x + e.w));
    const roomL = Math.min(...clear.map((e) => e.x)) - tl.x;
    const union = (bs: Box[]): Box => {
      const x0 = Math.min(...bs.map((b) => b.x));
      const y0 = Math.min(...bs.map((b) => b.y));
      return { x: x0, y: y0, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 };
    };
    const left = (cl: number[]) => Math.min(...cl.filter(inLayer).map((i) => units[i].box.x));
    moving.sort((a, b) => left(a) - left(b));
    for (const cl of moving) {
      const mem = cl.filter(inLayer).map((i) => units[i].box);
      const ub = union(mem);
      // The nearest free place that is on the screen: sideways (towards the side the card is already on, or the one with
      // more room) or up / down, whichever is closer. Only if nothing on the screen is free does it go off the screen.
      const own = ub.x + ub.w / 2 - centre;
      const sign = Math.abs(own) > 20 ? (own > 0 ? 1 : -1) : roomR >= roomL ? 1 : -1;
      // on the screen means: not sticking out any further than it already did
      const base = overflow(ub);
      const free = (dx: number, dy: number, view: boolean) => {
        const moved = mem.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
        return (!view || overflow(union(moved)) <= base + 0.5) && !moved.some((b) => fixed.some((f) => overlaps(b, f)));
      };
      const search = (view: boolean): { dx: number; dy: number } | null => {
        let side: { dx: number; dy: number } | null = null;
        let vert: { dx: number; dy: number } | null = null;
        for (let k = 1; k <= 80 && !side; k++) for (const dir of [sign, -sign]) if (!side && free(dir * k * 40, 0, view)) side = { dx: dir * k * 40, dy: 0 };
        for (let k = 1; k <= 80 && !vert; k++) for (const dir of [1, -1]) if (!vert && free(0, dir * k * 40, view)) vert = { dx: 0, dy: dir * k * 40 };
        if (side && vert) return Math.abs(vert.dy) < Math.abs(side.dx) ? vert : side;
        return side ?? vert;
      };
      const spot = search(true) ?? search(false) ?? { dx: 0, dy: 0 };
      for (const b of mem) fixed.push({ ...b, x: b.x + spot.dx, y: b.y + spot.dy });
      for (const i of cl) for (const c of units[i].cards) out[c.id] = { fx: c.tx, fy: c.ty, tx: c.tx + spot.dx, ty: c.ty + spot.dy };
    }
    return out;
  }

  /** makeRoom for a deck that is about to be opened into `layout` */
  private roomForGroup(m: Card[], layout: Record<string, { tx: number; top: number }>) {
    const s = this.scaleOf(m[0].layer);
    const clear: Box[] = m.map((c) => ({ x: layout[c.id].tx - (c.w * s) / 2, y: layout[c.id].top, w: c.w * s, h: c.h * s }));
    return this.makeRoom(clear, new Set(m.map((c) => c.id)), m[0].layer);
  }

  /** Ungroups the selected group: its cards open out into a column going down, and whatever was there is moved aside. */
  ungroup() {
    const gid = this.selectedGroup;
    if (!gid) return;
    const m = this.membersOf(gid);
    if (m.length < 2) return;
    const sp = this.spread?.gid === gid ? this.spread : null;
    const layout = sp ? sp.layout : this.ungroupLayout(m);
    const moves = sp ? sp.moves : this.roomForGroup(m, layout);
    this.endSpread(false);
    delete this.groupNames[gid];
    for (const c of m) {
      const l = layout[c.id];
      this.leaveDeck(c);
      c.groupId = null;
      c.stack = 0;
      c.tx = l.tx;
      c.ty = l.top + (c.h * this.scaleOf(c.layer)) / 2;
    }
    for (const id of Object.keys(moves)) {
      const c = this.card(id);
      if (c) {
        c.tx = moves[id].tx;
        c.ty = moves[id].ty;
      }
    }
    this.selectedGroup = null;
    this.bringToFront(m);
    this.settle([m]);
    this.toast(`Ungrouped · ${m.length} cards`);
    this.sfx("paper");
    this.touch();
  }

  /* ---- ungrouping with the fingers: pinch the deck, let go, then spread thumb and index ---------------------------- */

  /** the deck was pinched without being dragged, and the fingers are now parting */
  private beginSpread(t: Track, now: number) {
    const gid = this.selectedGroup;
    if (!gid || this.expanded.has(gid)) return;
    const m = this.membersOf(gid);
    if (m.length < 2) return;
    const layout = this.ungroupLayout(m);
    this.spread = {
      gid,
      track: t,
      start: now,
      p: 0,
      d: t.f?.pinchD ?? 0.4,
      lowSince: 0,
      layout,
      moves: this.roomForGroup(m, layout),
      deckX: m[0].tx,
      deckTop: m[0].ty,
    };
    for (const c of m) c.dragging = true; // lifted, and quick to follow the fingers
    this.dirty = true;
  }

  private endSpread(collapse: boolean) {
    const sp = this.spread;
    if (!sp) return;
    this.spread = null;
    for (const c of this.membersOf(sp.gid)) {
      c.dragging = false;
      if (collapse) {
        c.tx = sp.deckX;
        c.ty = sp.deckTop;
      }
    }
    if (collapse) {
      for (const id of Object.keys(sp.moves)) {
        const c = this.card(id);
        if (c) {
          c.tx = sp.moves[id].fx;
          c.ty = sp.moves[id].fy;
        }
      }
    }
    this.dirty = true;
  }

  /**
   * The further thumb and index move apart, the further the cards of the deck open out towards where they would go;
   * past SPREAD_D1 they are ungrouped. Closing the fingers again closes the deck.
   */
  private updateSpread(now: number) {
    const sp = this.spread;
    if (!sp) return;
    const t = sp.track;
    const m = this.membersOf(sp.gid);
    if (!this.tracks.includes(t) || t.pinching || this.selectedGroup !== sp.gid || m.length < 2 || this.typing) {
      this.endSpread(true);
      return;
    }
    sp.d += ((t.f?.pinchD ?? 0) - sp.d) * 0.5;
    const p = clamp((sp.d - SPREAD_D0) / (SPREAD_D1 - SPREAD_D0), 0, 1);
    sp.p = p;
    for (const c of m) {
      const l = sp.layout[c.id];
      if (!l) continue;
      c.tx = sp.deckX + (l.tx - sp.deckX) * p;
      c.ty = sp.deckTop + (l.top - sp.deckTop) * p;
    }
    // the cards that are in the way give way as the deck opens
    for (const id of Object.keys(sp.moves)) {
      const c = this.card(id);
      const mv = sp.moves[id];
      if (!c) continue;
      c.tx = mv.fx + (mv.tx - mv.fx) * p;
      c.ty = mv.fy + (mv.ty - mv.fy) * p;
    }
    t.progress = p > 0.05 ? p : 0;
    t.hint = "Spread to ungroup";
    this.dirty = true;
    if (p >= 1) {
      this.ungroup();
      return;
    }
    if (p < 0.03) {
      if (!sp.lowSince) sp.lowSince = now;
      if (now - sp.start > SPREAD_GRACE && now - sp.lowSince > 500) this.endSpread(true);
    } else sp.lowSince = 0;
    if (now - sp.start > 10000) this.endSpread(true);
  }

  clearSelection() {
    this.confirm = null;
    this.linkFrom = null;
    this.paletteOpen = false;
    const was = this.selectedGroup;
    this.selectedGroup = null;
    this.nameWant = null;
    this.multi.clear();
    // (a title that was erased while the group was open goes back to the default: a group always has something to read)
    if (was && !(this.groupNames[was] ?? "").trim() && this.membersOf(was).length > 1) this.groupNames[was] = DEFAULT_NAME;
    this.dirty = true;
  }

  /** deselect everything: typing card, selected stack and multi-selection */
  clearAllSelection() {
    this.setActive(null);
    this.clearSelection();
  }

  /* multi-selection ------------------------------------------------------ */

  /** Add / remove one card (or its whole collapsed stack) from the multi-selection. */
  toggleMulti(card: Card) {
    // whatever was selected before becomes part of the selection
    if (this.multi.size === 0) {
      if (this.activeId) this.multi.add(this.activeId);
      if (this.selectedGroup) for (const m of this.membersOf(this.selectedGroup)) this.multi.add(m.id);
    }
    this.setActive(null);
    this.selectedGroup = null;
    this.paletteOpen = false;
    const unit = card.groupId ? this.membersOf(card.groupId) : [card];
    const on = unit.every((u) => this.multi.has(u.id));
    for (const u of unit) {
      if (on) this.multi.delete(u.id);
      else this.multi.add(u.id);
    }
    this.dirty = true;
  }

  /** cards in the multi-selection, grouped into units (a stack counts once) */
  private multiUnits(): Card[][] {
    const seen = new Set<string>();
    const units: Card[][] = [];
    for (const id of this.multi) {
      const c = this.card(id);
      if (!c || seen.has(id)) continue;
      const unit = c.groupId ? this.membersOf(c.groupId) : [c];
      for (const u of unit) seen.add(u.id);
      units.push(unit);
    }
    return units;
  }

  deleteSelected() {
    const ids = [...this.multi];
    if (!ids.length) return;
    this.askDelete(ids);
  }

  /** Merge the multi-selection into one stack. */
  stackSelected() {
    const units = this.multiUnits();
    if (units.length < 2) {
      this.toast("Select at least two cards to stack them");
      return;
    }
    // the card that is most in front stays where it is, the others slide underneath it
    const topUnit = units.slice().sort((a, b) => b[0].z - a[0].z)[0];
    const target = topUnit[0];
    const dragged = units.filter((u) => u !== topUnit).flat();
    this.multi.clear();
    this.merge(dragged, target);
    this.touch();
  }

  toggleSelectGroup(gid: string) {
    if (this.selectedGroup === gid) this.clearSelection();
    else this.selectGroup(gid);
  }

  /** dir 1 = next card comes up, -1 = previous */
  cycle(gid: string, dir: 1 | -1) {
    const m = this.membersOf(gid);
    if (m.length < 2 || this.expanded.has(gid)) return; // (an expanded group shows every card already)
    if (dir === 1) {
      const front = m[0];
      for (let i = 1; i < m.length; i++) m[i].stack = i - 1;
      front.stack = m.length - 1;
    } else {
      const back = m[m.length - 1];
      for (let i = 0; i < m.length - 1; i++) m[i].stack = i + 1;
      back.stack = 0;
    }
    this.bringToFront(m);
    // (a card of the deck that was being typed in is not on top any more)
    if (this.activeCard?.groupId === gid) this.setActive(null);
    this.sfx("paper");
    this.touch();
  }

  /**
   * Tidy up: every card top-aligned in a row with some space between them (foreground first, the background
   * cards in their own rows below) and the view zooms to fit all of them.
   */
  arrangeAll() {
    this.restoreAll(true);
    this.relations = []; // a tidy board starts afresh
    if (!this.cards.length) return;
    interface Unit {
      cards: Card[];
      /** a deck (positioned by its top edge) rather than one card (positioned by its centre) */
      deck: boolean;
      s: number;
      w: number;
      h: number;
      /** how far the unit reaches above the top edge of its deck (an expanded group's frame has room for the title) */
      top: number;
    }
    const seen = new Set<string>();
    const fg: Unit[] = [];
    const bg: Unit[] = [];
    for (const c of this.cards) {
      if (seen.has(c.id)) continue;
      const cards = c.groupId ? this.membersOf(c.groupId) : [c];
      for (const u of cards) seen.add(u.id);
      const a = cards[0];
      const s = this.scaleOf(a.layer);
      const f = this.footprint(cards);
      (a.layer === "fg" ? fg : bg).push({ cards, deck: cards.length > 1, s, w: f.w * s, h: f.h * s, top: -f.y * s });
    }
    // reading order: top to bottom, then left to right
    const reading = (a: Unit, b: Unit) =>
      Math.round(a.cards[0].ty / 240) - Math.round(b.cards[0].ty / 240) || a.cards[0].tx - b.cards[0].tx;
    fg.sort(reading);
    bg.sort(reading);

    const GAP_X = 44;
    const GAP_Y = 56;
    const SECTION = 96;
    const flow = (units: Unit[], cols: number) => {
      const pos: { u: Unit; x: number; y: number }[] = [];
      let y = 0;
      let w = 0;
      for (let i = 0; i < units.length; i += cols) {
        const row = units.slice(i, i + cols);
        let x = 0;
        for (const u of row) {
          pos.push({ u, x, y });
          x += u.w + GAP_X;
        }
        w = Math.max(w, x - GAP_X);
        y += Math.max(...row.map((u) => u.h)) + GAP_Y;
      }
      return { pos, w, h: units.length ? y - GAP_Y : 0 };
    };
    const build = (cols: number) => {
      const a = flow(fg, cols);
      const b = flow(bg, cols);
      const gapSec = a.h && b.h ? SECTION : 0;
      const w = Math.max(a.w, b.w);
      const h = a.h + gapSec + b.h;
      const zoom = clamp(Math.min((this.W * 0.92) / w, (this.H * 0.8) / h), 0.25, 1);
      return { a, b, w, h, gapSec, zoom };
    };
    // one row if it stays readable, otherwise as few rows as it takes
    const maxCols = Math.max(fg.length, bg.length, 1);
    let best = build(maxCols);
    for (let c = maxCols - 1; c >= 1 && best.zoom < 0.45; c--) {
      const t = build(c);
      if (t.zoom > best.zoom) best = t;
    }

    let ox = Infinity;
    let oy = Infinity;
    for (const u of [...fg, ...bg]) {
      const a = u.cards[0];
      ox = Math.min(ox, a.tx - (a.w * u.s) / 2);
      oy = Math.min(oy, this.topY(a));
    }
    const put = (list: { u: Unit; x: number; y: number }[], offY: number) => {
      for (const { u, x, y } of list) {
        const a = u.cards[0];
        const tx = ox + x + (a.w * u.s) / 2;
        const ty = oy + offY + y + u.top + (u.deck ? 0 : (a.h * u.s) / 2);
        for (const c of u.cards) {
          c.tx = tx;
          c.ty = ty;
        }
      }
    };
    put(best.a.pos, 0);
    put(best.b.pos, best.a.h + best.gapSec);

    const z = best.zoom;
    this.viewAnim = { zoom: z, panX: this.W / 2 - z * (ox + best.w / 2), panY: this.H * 0.54 - z * (oy + best.h / 2) };
    this.toast("Cards tidied up");
    this.touch();
  }

  /* ------------------------------------------------------------------ */
  /* virtual keyboard                                                    */
  /* ------------------------------------------------------------------ */

  keyboard(): KeyboardGeom {
    const key = `${this.W}x${this.H}:${this.kbLang}:${this.kbShift}`;
    if (!this.kbGeom || this.kbGeomKey !== key) {
      this.kbGeom = buildKeyboard(this.W, this.H, this.kbLang, this.kbShift);
      this.kbGeomKey = key;
    }
    return this.kbGeom;
  }

  private sfx(k: Sfx) {
    this.sound?.(k);
  }

  /* ------------------------------------------------------------------ */
  /* text caret + voice capture                                          */
  /* ------------------------------------------------------------------ */

  /** true while the keyboard or voice capture is on: the screen is about typing into one card */
  get typing(): boolean {
    // (touch / mouse: dictation is just another way to type into the selected card — the board stays as it is)
    return this.kbOpen || (this.voiceOn && !this.touchUi);
  }

  /** the caret of the card being typed in; a card that has just become active starts with it at the end */
  private caretPos(c: Card): number {
    const n = cpLen(c.text);
    if (this.caretFor !== c.id) {
      this.caretFor = c.id;
      this.caret = n;
      this.selAnchor = null;
    }
    if (this.caret > n) this.caret = n;
    if (this.caret < 0) this.caret = 0;
    return this.caret;
  }

  /** caret index to draw for a card (-1 = this card is not being typed in) */
  caretOf(id: string): number {
    const c = id === this.activeId ? this.card(id) : undefined;
    return c ? this.caretPos(c) : -1;
  }

  /** where each character of the active card sits (reported by the card whenever its text is laid out) */
  setCaretLayout(l: CaretLayout | null) {
    this.caretLayout = l;
  }

  /** replaces characters [p, p+removed) of a card's text by `ins`, keeping its highlights where they belong */
  private applyEdit(c: Card, p: number, removed: number, ins: string[]) {
    const chars = Array.from(c.text);
    chars.splice(p, removed, ...ins);
    c.text = chars.join("");
    if (c.marks.length) {
      c.marks = mergeMarks(c.marks.map((m) => shiftMark(m, p, removed, ins.length)).filter((m): m is [number, number] => !!m));
    }
    this.touch();
  }

  /** the selected range [from, to) of the card being typed in, or null when nothing is selected */
  selRange(): [number, number] | null {
    const c = this.activeCard;
    if (!c || this.selAnchor === null) return null;
    const n = cpLen(c.text);
    const a = Math.min(Math.max(this.selAnchor, 0), n);
    const b = this.caretPos(c);
    return a === b ? null : [Math.min(a, b), Math.max(a, b)];
  }

  /** the text box reports a selection of its own (mouse, physical keyboard) */
  setNativeSelection(id: string, start: number, end: number) {
    const c = this.card(id);
    if (!c || id !== this.activeId) return;
    const n = cpLen(c.text);
    const a = Math.min(Math.max(start, 0), n);
    const b = Math.min(Math.max(end, 0), n);
    this.caretFor = id;
    if (a === b) {
      if (this.selAnchor === null && this.caret === a) return;
      this.selAnchor = null;
      this.caret = a;
    } else {
      const r = this.selRange();
      if (r && r[0] === a && r[1] === b) return;
      this.selAnchor = a;
      this.caret = b;
    }
    this.dirty = true;
  }

  /** typed / dictated / pasted text goes in at the cursor, replacing the selection if there is one */
  insertAtCaret(s: string): void {
    const c = this.activeCard;
    if (!c || !s) return;
    const here = this.caretPos(c);
    const [from, to] = this.selRange() ?? [here, here];
    const ins = Array.from(s);
    this.applyEdit(c, from, to - from, ins);
    this.caret = from + ins.length;
    this.selAnchor = null;
    this.closeMenu();
  }

  deleteBack(): void {
    const c = this.activeCard;
    if (!c) return;
    const sel = this.selRange();
    if (sel) {
      this.applyEdit(c, sel[0], sel[1] - sel[0], []);
      this.caret = sel[0];
      this.selAnchor = null;
      this.closeMenu();
      return;
    }
    const pos = this.caretPos(c);
    if (pos <= 0) return;
    this.applyEdit(c, pos - 1, 1, []);
    this.caret = pos - 1;
    this.closeMenu();
  }

  private copyText(text: string) {
    this.clipText = text;
    this.clipboard?.write(text);
  }

  /** Highlight the selection with the marker — or take the marker off if all of it is highlighted already */
  private toggleHighlight(c: Card, r: [number, number]) {
    const covered = c.marks.some((m) => m[0] <= r[0] && m[1] >= r[1]);
    if (covered) {
      const out: [number, number][] = [];
      for (const [x, y] of c.marks) {
        if (y <= r[0] || x >= r[1]) out.push([x, y]);
        else {
          if (x < r[0]) out.push([x, r[0]]);
          if (y > r[1]) out.push([r[1], y]);
        }
      }
      c.marks = out;
      this.toast("Highlight removed");
    } else {
      c.marks = mergeMarks([...c.marks, [r[0], r[1]]]);
      this.toast("Highlighted");
    }
    this.touch();
  }

  /** what the clipboard holds: the system clipboard when we may read it quietly, otherwise what was copied here */
  async paste() {
    const c0 = this.activeCard;
    if (!c0) return;
    let text: string | null = null;
    try {
      text = (await this.clipboard?.read(false)) ?? null;
    } catch {
      /* not allowed without asking */
    }
    if (!text) text = this.clipText || null;
    if (!text) {
      try {
        text = (await this.clipboard?.read(true)) ?? null; // last resort: this may ask for permission
      } catch {
        /* refused */
      }
    }
    const c = this.activeCard;
    if (!c || c.id !== c0.id) return;
    if (!text) {
      this.toast("Nothing to paste");
      return;
    }
    this.insertAtCaret(text);
    this.toast("Pasted");
    this.dirty = true;
  }

  closeMenu() {
    if (!this.menu && !this.menuHover) return;
    this.menu = null;
    this.menuHover = null;
    this.menuMemo = null;
    this.menuAway = 0;
    this.dirty = true;
  }

  /** where the menu sits, in screen pixels: above the selection (below it when there is no room) */
  menuGeom(): MenuGeom | null {
    const m = this.menu;
    const c = this.activeCard;
    const lay = this.caretLayout;
    if (!m || !c || !lay || lay.id !== c.id) return null;
    const r = this.selRange();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    if (r) {
      for (let i = r[0]; i < r[1] && i < lay.x.length; i++) {
        minX = Math.min(minX, lay.x[i]);
        maxX = Math.max(maxX, lay.x[i] + lay.w[i]);
        minY = Math.min(minY, lay.y[i]);
        maxY = Math.max(maxY, lay.y[i] + lay.h[i]);
      }
    } else {
      const xy = caretXY(lay, this.caretPos(c));
      if (!xy) return null;
      minX = maxX = xy.x;
      minY = xy.y;
      maxY = xy.y + xy.h;
    }
    if (!Number.isFinite(minX)) return null;
    const p = this.place(c);
    const sx = (lx: number) => this.view.panX + this.view.zoom * (p.cx + (lx - c.w / 2) * p.s);
    const sy = (ly: number) => this.view.panY + this.view.zoom * (p.cy + (ly - c.h / 2) * p.s);
    const covered = !!r && c.marks.some((mk) => mk[0] <= r[0] && mk[1] >= r[1]);
    const list: { id: MenuId; label: string }[] =
      m.kind === "sel"
        ? [
            { id: "hl", label: t(covered ? "Unmark" : "Highlight") },
            { id: "copy", label: t("Copy") },
            { id: "cut", label: t("Cut") },
            { id: "paste", label: t("Paste") },
          ]
        : [{ id: "paste", label: t("Paste") }];
    const IW = 104;
    const IH = 54;
    const GAP = 8;
    const PAD = 10;
    const w = list.length * IW + (list.length - 1) * GAP + PAD * 2;
    const h = IH + PAD * 2;
    const x = clamp(sx((minX + maxX) / 2) - w / 2, 8, this.W - w - 8);
    let y = sy(minY) - h - 16;
    if (y < 72) y = sy(maxY) + 16;
    if (this.kbOpen) y = Math.min(y, this.keyboard().y - h - 10);
    y = clamp(y, 8, this.H - h - 8);
    return {
      x,
      y,
      w,
      h,
      items: list.map((it, i) => ({ ...it, x: x + PAD + i * (IW + GAP), y: y + PAD, w: IW, h: IH })),
    };
  }

  menuItemAt(sx: number, sy: number): MenuItem | null {
    const g = this.menuGeom();
    if (!g) return null;
    for (const it of g.items) {
      if (sx >= it.x - 4 && sx <= it.x + it.w + 4 && sy >= it.y - 4 && sy <= it.y + it.h + 4) return it;
    }
    return null;
  }

  menuAct(id: MenuId) {
    const c = this.activeCard;
    if (!c) {
      this.closeMenu();
      return;
    }
    const r = this.selRange();
    const picked = r ? Array.from(c.text).slice(r[0], r[1]).join("") : "";
    switch (id) {
      case "hl":
        if (r) {
          this.toggleHighlight(c, r);
          this.selAnchor = null;
        }
        break;
      case "copy":
        if (r) {
          this.copyText(picked);
          this.toast("Copied");
        }
        break;
      case "cut":
        if (r) {
          this.copyText(picked);
          this.applyEdit(c, r[0], r[1] - r[0], []);
          this.caret = r[0];
          this.selAnchor = null;
          this.toast("Text cut");
        }
        break;
      case "paste":
        void this.paste();
        break;
    }
    this.sfx(id === "cut" ? "back" : "key");
    this.closeMenu();
    this.dirty = true;
  }

  private updateMenu(now: number) {
    const m = this.menu;
    if (!m) {
      if (this.menuHover) {
        this.menuHover = null;
        this.dirty = true;
      }
      return;
    }
    if (!this.activeCard || (m.kind === "sel" && !this.selRange()) || now > m.until) {
      this.closeMenu();
      return;
    }
    let hov: MenuId | null = null;
    for (const t of this.tracks) {
      const it = this.menuItemAt(t.cur.x, t.cur.y);
      if (it) hov = it.id;
    }
    if (hov) this.menuMemo = { id: hov, at: now };
    if (hov !== this.menuHover) {
      this.menuHover = hov;
      this.dirty = true;
    }
  }

  /** a point on the screen -> card pixels of the card being typed in */
  private cardLocal(c: Card, sx: number, sy: number): XY {
    const p = this.place(c);
    const w = this.worldOf(sx, sy);
    const dx = w.x - p.cx;
    const dy = w.y - p.cy;
    const cos = Math.cos(-p.rot);
    const sin = Math.sin(-p.rot);
    return { x: (dx * cos - dy * sin) / p.s + c.w / 2, y: (dx * sin + dy * cos) / p.s + c.h / 2 };
  }

  private overText(c: Card, l: XY): boolean {
    return l.x > -24 && l.x < c.w + 24 && l.y > 12 && l.y < c.h + 24;
  }

  /**
   * The main hand's index finger moves the cursor: the character boundary nearest to the fingertip. It has to
   * point at the same place for two frames in a row, so a flicker of the fingertip does not make it jump.
   */
  private pointCaret(t: Track): boolean {
    const c = this.activeCard;
    const lay = this.caretLayout;
    if (!c || !lay || lay.id !== c.id) return false;
    const l = this.cardLocal(c, t.tip.x, t.tip.y);
    if (!this.overText(c, l)) {
      this.caretPend = -1;
      return false;
    }
    const idx = caretAt(lay, l.x, l.y);
    if (idx === this.caretPend) this.caretPendN++;
    else {
      this.caretPend = idx;
      this.caretPendN = 1;
    }
    if (this.caretPendN >= 2 && (idx !== this.caretPos(c) || this.selAnchor !== null)) {
      this.caret = idx;
      this.caretFor = c.id;
      this.selAnchor = null;
      this.dirty = true;
    }
    return true;
  }

  /**
   * A pinch that starts on the card's text begins a text selection. With `belowHeader` the strip along the top of
   * the card (its handle) does not count: pinching there still moves a selected card.
   */
  private beginTextSelect(t: Track, now: number, belowHeader = false): boolean {
    const c = this.activeCard;
    const lay = this.caretLayout;
    if (!c || !lay || lay.id !== c.id) return false;
    const l = this.cardLocal(c, t.sx, t.sy);
    if (!this.overText(c, l) || (belowHeader && l.y < CARD_HEADER)) return false;
    const idx = caretAt(lay, l.x, l.y);
    this.closeMenu();
    this.selAnchor = idx;
    this.caret = idx;
    this.caretFor = c.id;
    t.grab = this.blankGrab("select", [], c, t, now);
    this.dirty = true;
    return true;
  }

  private dragSelect(p: Pointer) {
    const c = this.activeCard;
    const lay = this.caretLayout;
    if (!c || !lay || lay.id !== c.id) return;
    const l = this.cardLocal(c, p.sx, p.sy);
    const idx = caretAt(lay, l.x, l.y);
    if (idx !== this.caret) {
      this.caret = idx;
      this.caretFor = c.id;
      this.dirty = true;
    }
  }

  /** letting go of a selection brings up Highlight / Copy / Cut / Paste (a plain tap offers just Paste) */
  private endSelect() {
    if (this.selRange()) {
      this.menu = { kind: "sel", until: Infinity };
    } else {
      this.selAnchor = null;
      this.menu = { kind: "caret", until: this.lastNow + 3500 };
    }
    this.dirty = true;
  }

  toggleVoice() {
    if (this.voiceOn) this.stopVoice();
    else this.startVoice();
  }

  startVoice() {
    if (this.voiceOn) return;
    this.confirm = null;
    const viaGroup = !this.activeCard && !!this.selectedGroup;
    if (!this.activeCard) this.activateGroupTop();
    if (!this.activeCard) {
      this.toast(this.touchUi ? "Select a card first, then press the microphone" : "Select a card first (fist over it), then show the phone sign to dictate");
      return;
    }
    const ctl = this.voiceCtl;
    if (!ctl || !ctl.supported) {
      if (viaGroup) this.setActive(null); // (the deck's top card was only activated for this)
      this.toast("Voice capture isn't supported in this browser — try Chrome, Edge or Safari");
      return;
    }
    this.voiceOn = true;
    this.voiceState = "asking";
    this.voiceNote = "";
    this.voiceInterim = "";
    this.voiceHearing = false;
    if (!this.touchUi) {
      this.saveView();
      this.refocus();
    }
    ctl.start(this.kbLang);
    this.dirty = true;
  }

  stopVoice() {
    if (!this.voiceOn) return;
    this.voiceOn = false;
    this.voiceState = "off";
    this.voiceInterim = "";
    this.voiceHearing = false;
    this.voiceCtl?.stop();
    this.restoreView();
    this.dirty = true;
  }

  /* the speech recogniser reports back through these */
  voiceStatus(state: VoiceState, note?: string) {
    if (state === "error") {
      this.voiceOn = false;
      this.voiceState = "off";
      this.voiceInterim = "";
      this.voiceHearing = false;
      this.toast(note ?? "Voice capture stopped");
      this.restoreView();
    } else if (this.voiceOn) {
      this.voiceState = state;
      if (note !== undefined) this.voiceNote = note;
    }
    this.dirty = true;
  }

  voiceInterimText(t: string) {
    if (t === this.voiceInterim) return;
    this.voiceInterim = t;
    this.dirty = true;
  }

  voiceHeard(on: boolean) {
    if (on === this.voiceHearing) return;
    this.voiceHearing = on;
    this.dirty = true;
  }

  /** A finished phrase: it goes in at the cursor, with a space on either side only where one is needed. */
  voiceFinal(raw: string) {
    const text = raw.trim();
    const c = this.activeCard;
    if (!text || !c || !this.voiceOn) return;
    const chars = Array.from(c.text);
    const here = this.caretPos(c);
    const [from, to] = this.selRange() ?? [here, here];
    const prev = chars[from - 1];
    const next = chars[to];
    const lead = prev !== undefined && !/\s/.test(prev) ? " " : "";
    const tail = next !== undefined && !/[\s.,;:!?،؛؟)\]]/.test(next) ? " " : "";
    this.insertAtCaret(lead + text + tail);
    if (tail) this.caret -= 1; // the cursor stays at the end of what was just said
    this.voiceInterim = "";
    this.sfx("key");
  }

  /** the phone sign (thumb + pinky) held with the main hand starts / stops voice capture */
  private phoneSign(t: Track, now: number) {
    if (t.role !== "main") return;
    const p = (now - t.stableSince) / PHONE_HOLD;
    const target = this.activeId || this.selectedGroup;
    t.hint = this.voiceOn ? "Stop voice" : this.activeId ? "Voice" : this.selectedGroup ? "Voice · top card" : "Select a card first";
    if (t.phoneDone || !(this.voiceOn || target)) return;
    t.progress = p > 0.12 ? Math.min(1, p) : 0;
    if (p >= 1) {
      t.phoneDone = true;
      this.toggleVoice();
    }
  }

  toggleKeyboard() {
    if (this.kbOpen) this.closeKeyboard(true);
    else this.openKeyboard();
  }

  /** with a group selected, the card on top of the deck becomes the active card (to type or dictate into) */
  private activateGroupTop() {
    const gid = this.selectedGroup;
    if (!gid || this.activeCard) return;
    const top = this.membersOf(gid)[0];
    if (top) this.setActive(top.id);
  }

  openKeyboard() {
    if (this.kbOpen) return;
    this.confirm = null;
    if (!this.activeCard) this.activateGroupTop();
    if (!this.activeCard) {
      this.toast("Select a card first (fist over it), then open the keyboard");
      return;
    }
    this.kbOpen = true;
    this.saveView();
    this.focusCard();
    this.toast("Keyboard on · pinch a key to type it");
    this.dirty = true;
  }

  /** Closes the keyboard, puts the view back and (by default) deselects the card. */
  closeKeyboard(deselect: boolean) {
    if (!this.kbOpen) return;
    this.kbOpen = false;
    this.kbShift = false;
    this.kbHover = new Set();
    if (deselect) this.setActive(null); // also ends voice capture, which restores the view
    if (this.voiceOn) this.focusVoice();
    else this.restoreView();
    this.dirty = true;
  }

  private saveView() {
    if (!this.savedView) this.savedView = { ...this.view };
  }

  /** puts the view back once neither typing mode is on any more */
  private restoreView() {
    if (this.savedView && !this.kbOpen && !this.voiceOn) {
      this.viewAnim = this.savedView;
      this.savedView = null;
    }
  }

  private refocus() {
    if (this.kbOpen) this.focusCard();
    else if (this.voiceOn) this.focusVoice();
  }

  /** voice capture without the keyboard: the card is centred and large enough to point at its text */
  private focusVoice() {
    const c = this.activeCard;
    if (!c || this.touchUi) return;
    const s = this.scaleOf(c.layer);
    const z = clamp((this.H * 0.62) / (c.h * s), 0.5, 2.2);
    this.viewAnim = { zoom: z, panX: this.W / 2 - z * c.tx, panY: this.H * 0.54 - z * this.centreY(c) };
  }

  /**
   * Typewriter paper: the card slides up to the keyboard and the line being typed stays a little above the
   * keyboard's top edge. As lines are added the card is fed upwards; the rest of it disappears behind the keys.
   */
  private focusCard() {
    const c = this.activeCard;
    if (!c) return;
    const g = this.keyboard();
    const s = this.scaleOf(c.layer);
    const z = clamp((this.H / 800) * 1.5, 1.1, 2.4);
    // card-local y of the active line (header + padding + first line until the card reports the real one)
    const lineY = this.lineY && this.lineY.id === c.id ? this.lineY.y : 40 + (c.fontSize * 1.35) / 2;
    const targetY = g.y - 56;
    this.viewAnim = { zoom: z, panX: this.W / 2 - z * c.tx, panY: targetY - z * (this.topY(c) + lineY * s) };
  }

  /**
   * (touch, a phone) A card has been selected, so its text may be typed in: the board is panned — at once, with no zoom and no gliding —
   * so that the card sits in the middle of the free part of the screen, a bit above the centre of it, where the phone's keyboard will not
   * cover it. `limit` is the top edge of the keyboard (or about where it is going to be). The board stays where it is put: nothing goes
   * back when the typing is over.
   * `always` = the card has only just been selected, so it is put in the middle wherever it was. Otherwise (the keyboard has come up) the
   * board is only moved if the card, or the buttons under it, are now hidden.
   */
  centerCard(limit: number, always: boolean) {
    const c = this.activeCard;
    if (!c || this.stash) return;
    const unit = this.unitCards(c);
    const box = this.unitBox(unit); // (where it is going to be)
    const z = this.view.zoom;
    const above = unit.length > 1 ? 44 : 8; // a deck has its title and link above it
    const below = 46; // the round buttons under the card
    const areaTop = 72; // (under the buttons at the top of the screen)
    const areaBottom = limit - 6;
    const top = this.view.panY + z * box.y;
    const bottom = top + z * box.h;
    if (!always && top - above >= areaTop - 8 && bottom + below <= areaBottom) return; // (all in sight: leave the board as it is)
    const blockH = z * box.h + above + below;
    // the middle of the free space — a tall card keeps its top edge in sight
    const blockTop = blockH >= areaBottom - areaTop ? areaTop : areaTop + (areaBottom - areaTop - blockH) / 2;
    this.viewAnim = null;
    this.view.panY = blockTop + above - z * box.y;
    if (always) this.view.panX = this.W / 2 - z * (box.x + box.w / 2);
    this.touch();
  }

  /** called by the card being typed in: where its active line is (card pixels) */
  setLineY(id: string, y: number) {
    if (this.lineY && this.lineY.id === id && Math.abs(this.lineY.y - y) < 0.5) return;
    this.lineY = { id, y };
    if (this.kbOpen && this.activeId === id) this.focusCard();
  }

  /** While the keyboard is on a fist types: main hand = space, second hand = backspace, both = switch language. */
  private kbFist(t: Track, now: number) {
    if (t.fistPaired) {
      // the other hand already took this fist as part of "both fists"
      t.fistPaired = false;
      return;
    }
    const card = this.activeCard;
    const other = this.tracks.find((x) => x !== t);
    if (other && other.stable === "fist" && now - other.fistAt < 700) {
      if (other.fistAt === now) {
        // both fists closed in the same moment: neither types, the language switches
        other.fistPaired = true;
      } else {
        // the other hand fisted a moment ago and already typed: take that back
        const u = this.kbUndo;
        if (u && u.by === other.id && card && now - u.t < 700 && card.text === u.after) {
          card.text = u.before;
          this.caret = u.caret;
          this.touch();
        }
        this.kbUndo = null;
      }
      this.toggleLang();
      return;
    }
    if (!card) return;
    const before = card.text;
    const caret0 = this.caretPos(card);
    this.pressKind(t.role === "main" ? "space" : "back", now);
    this.kbUndo = { t: now, by: t.id, before, after: card.text, caret: caret0 };
  }

  private typeChar(ch: string) {
    this.insertAtCaret(ch);
  }

  toggleLang() {
    this.kbLang = this.kbLang === "en" ? "fa" : "en";
    this.kbShift = false;
    this.sfx("lang");
    const fa = this.kbLang === "fa";
    if (this.voiceOn) {
      this.voiceInterim = "";
      this.voiceCtl?.setLang(this.kbLang);
    }
    this.toast(
      this.touchUi
        ? fa ? "گفتار فارسی · Farsi voice" : "English voice"
        : this.voiceOn && !this.kbOpen
        ? fa ? "گفتار فارسی · Farsi voice" : "English voice"
        : fa ? "کیبورد فارسی · Farsi keyboard" : "English keyboard",
    );
    this.dirty = true;
  }

  pressKey(id: string, now = performance.now()) {
    const k = this.keyboard().keys.find((x) => x.id === id);
    if (!k || !this.activeCard) return;
    this.kbFlash = { id, until: now + 170 };
    switch (k.kind) {
      case "char":
        this.typeChar(k.value);
        this.kbShift = false;
        this.sfx("key");
        break;
      case "space":
        this.typeChar(" ");
        this.sfx("space");
        break;
      case "enter":
        this.typeChar("\n");
        this.sfx("enter");
        break;
      case "back":
        this.deleteBack();
        this.sfx("back");
        break;
      case "shift":
        this.kbShift = !this.kbShift;
        this.sfx("shift");
        break;
      case "lang":
        this.toggleLang();
        break;
    }
    this.dirty = true;
  }

  /** presses the space / backspace / enter key (they exist on every page) */
  private pressKind(kind: "space" | "back" | "enter", now: number) {
    const k = this.keyboard().keys.find((x) => x.kind === kind);
    if (k) this.pressKey(k.id, now);
  }

  private updateKbHover() {
    if (!this.kbOpen) {
      if (this.kbHover.size) {
        this.kbHover = new Set();
        this.dirty = true;
      }
      return;
    }
    const g = this.keyboard();
    const hov = new Set<string>();
    for (const t of this.tracks) {
      const k = keyAt(g, t.cur.x, t.cur.y);
      if (k) hov.add(k.id);
    }
    if (hov.size !== this.kbHover.size || [...hov].some((id) => !this.kbHover.has(id))) {
      this.kbHover = hov;
      this.dirty = true;
    }
  }

  toggleDark() {
    this.dark = !this.dark;
    try {
      localStorage.setItem(DARK_KEY, this.dark ? "1" : "0");
    } catch {
      /* ignore */
    }
    this.toast(this.dark ? "Dark mode on" : "Dark mode off");
    this.dirty = true;
  }

  /* ------------------------------------------------------------------ */
  /* the circles above the selected card: bin + colours                    */
  /* ------------------------------------------------------------------ */

  /** the left / right / top edges of a card on the screen */
  private screenEdges(c: Card) {
    const p = this.place(c);
    const z = this.view.zoom;
    return {
      left: this.view.panX + z * (p.cx - (c.w / 2) * p.s),
      right: this.view.panX + z * (p.cx + (c.w / 2) * p.s),
      top: this.view.panY + z * (p.cy - (c.h / 2) * p.s),
    };
  }

  /** the bottom edge of a card on the screen */
  private screenBottom(c: Card): number {
    const p = this.place(c);
    return this.view.panY + this.view.zoom * (p.cy + (c.h / 2) * p.s);
  }

  /** the cards the layer arrows act on: the multi-selection, the selected group, or a card that has been selected twice */
  private layerTargets(): Card[] {
    if (this.multi.size) return this.multiCards();
    if (this.selectedGroup) return this.membersOf(this.selectedGroup);
    const c = this.activeCard;
    return c && !c.groupId && this.controlsOn ? [c] : [];
  }

  /** the cards of the multi-selection that are on the board (not put away in the pile) */
  private multiCards(): Card[] {
    return [...this.multi].map((id) => this.card(id)).filter((c): c is Card => !!c && !this.isStashed(c));
  }

  /** the imaginary frame around some cards (a card, a stack, a multi-selection), in screen pixels */
  private multiBox(cards: Card[]): { left: number; right: number; top: number; bottom: number } {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const c of cards) {
      const e = this.screenEdges(c);
      left = Math.min(left, e.left);
      right = Math.max(right, e.right);
      top = Math.min(top, e.top);
      bottom = Math.max(bottom, this.screenBottom(c));
    }
    // (an expanded group: its frame is part of it)
    const framed = new Set<string>();
    for (const c of cards) {
      if (!c.groupId || framed.has(c.groupId)) continue;
      framed.add(c.groupId);
      const f = this.expFrame(c.groupId);
      if (!f) continue;
      const z = this.view.zoom;
      left = Math.min(left, this.view.panX + z * f.x);
      right = Math.max(right, this.view.panX + z * (f.x + f.w));
      top = Math.min(top, this.view.panY + z * f.y);
      bottom = Math.max(bottom, this.view.panY + z * (f.y + f.h));
    }
    return { left, right, top, bottom };
  }

  /**
   * A line of `n` round buttons next to each other, as big as the frame's width allows — so that the whole line fits inside it —
   * within BUB_MIN_D … BUB_MAX_D. By default the line is centred under the frame, BAR_ABOVE px below it (a card / a group);
   * with `top` it is centred at the top of the screen instead (the multi-selection's bar), whatever is selected.
   * Returns the radius, the x of each button and the line's y.
   */
  private buttonRow(frame: { left: number; right: number; bottom: number }, n: number, top = false): { r: number; xs: number[]; y: number; top: number; bottom: number } {
    const b = this.bub;
    // (the multi-selection's bar always has the full size: it does not depend on the selection)
    const d = top ? b.bar : clamp((frame.right - frame.left - (n - 1) * b.gap) / n, b.min, b.max);
    const total = n * d + (n - 1) * b.gap;
    const cx = top ? this.W / 2 : (frame.left + frame.right) / 2;
    const left = clamp(cx - total / 2, 8, Math.max(8, this.W - 8 - total));
    // the multi-selection's bar: at the top of the screen with the hands, at the BOTTOM of the page with touch / mouse
    let y = top ? (this.touchUi ? this.H - BAR_BOTTOM - d / 2 : BUB_TOP + d / 2) : frame.bottom + b.above + d / 2;
    if (y + d / 2 > this.H - 8) y = this.H - 8 - d / 2;
    return { r: d / 2, xs: Array.from({ length: n }, (_, i) => left + d / 2 + i * (d + b.gap)), y, top: y - d / 2, bottom: y + d / 2 };
  }

  /** the small colour circles: a second line, centred on the button bar and fitting the frame's width; above the buttons when there is no room under them */
  private swatchLine(centre: number, width: number, row: { top: number; bottom: number }, fixed = false): Bubble[] {
    const b = this.bub;
    const n = CARD_COLORS.length;
    const d = fixed ? b.swMax : clamp((width - (n - 1) * b.swGap) / n, b.swMin, b.swMax);
    const total = n * d + (n - 1) * b.swGap;
    const left = clamp(centre - total / 2, 8, Math.max(8, this.W - 8 - total));
    // (a multi-selection's bar in the touch / mouse mode sits on a pill: the colours keep clear of it)
    const gap = b.gap + (fixed && this.touchUi ? 8 : 0);
    let y = row.bottom + gap + d / 2;
    if (y + d / 2 > this.H - 8) y = row.top - gap - d / 2;
    return CARD_COLORS.map((color, i) => ({ kind: "swatch" as const, x: left + d / 2 + i * (d + b.swGap), y, r: d / 2, color }));
  }

  /** ✓ and ✕ for the delete question: they take the places of the bin and the colour button in the line; for other cards at the bottom centre (a multi-selection's question is at the top-centre, like its bar) */
  private confirmBubbles(): Bubble[] {
    const cf = this.confirm;
    if (!cf) return [];
    const multi = this.multi.size > 0 && cf.ids.every((id) => this.multi.has(id));
    const c = !multi && cf.ids.length === 1 ? this.card(cf.ids[0]) : undefined;
    const cards = multi ? this.multiCards() : c && !this.isStashed(c) ? [c] : [];
    if (cards.length) {
      // (the same line as the normal buttons: as many as the multi-selection's bar has, 4 for a single card)
      const row = this.buttonRow(this.multiBox(cards), multi ? this.multiKinds().length : 4, multi);
      return [
        { kind: "yes", x: row.xs[0], y: row.y, r: row.r },
        { kind: "no", x: row.xs[1], y: row.y, r: row.r },
      ];
    }
    const r = this.bub.bar / 2;
    const y = this.H - 78;
    return [
      { kind: "yes", x: this.W / 2 - r - 6, y, r },
      { kind: "no", x: this.W / 2 + r + 6, y, r },
    ];
  }

  /** the buttons of the multi-selection's bar, in order (the touch / mouse mode adds a link button; a tap on empty canvas lets go of them all) */
  private multiKinds(): Bubble["kind"][] {
    return this.touchUi ? ["trash", "color", "up", "down", "group", "link"] : ["trash", "color", "up", "down", "group"];
  }

  /**
   * (touch / mouse) the row of a selected deck: the title at the left and the link button at the right, level with each other, ABOVE the
   * deck. (A deck that is selected is first slid into view if there is no room for this row above it: see `panRoom`.)
   */
  private groupRow(frame: { left: number; right: number; top: number; bottom: number }) {
    const r = Math.round(this.bub.max * 0.5);
    const cy = frame.top - 18 - r;
    const lx = clamp(frame.right - r, r + 8 + 78, this.W - r - 8);
    return { r, cy, lx };
  }

  /**
   * The round buttons around what is selected — ONE line, sized to fit inside the width of what they belong to. Under the card and
   * under the group (a little below them); for a multi-selection the line sits at the TOP-CENTRE of the screen with the hands, and at
   * the BOTTOM of the page with touch / mouse, whatever is selected:
   *   a card that has been selected twice:   bin · colours (a drop) · send to the background (up) · bring to the foreground (down)
   *   a selected group:                      take the top card out · (ungroup) · up · down
   *   a multi-selection (any way):           bin · colours · up · down · make a group   (all act on every selected card together)
   * Touch / mouse only: a link button on top of the selected card (centre) / deck (right, level with its name field): the next card
   * that is picked is the one this goes under. A multi-selection's bar also has a deselect button and its own link button.
   * The small colour circles, when open, are a second line under that.
   */
  cardBubbles(): Bubble[] {
    if (this.confirm) return this.confirmBubbles();
    if (this.typing || this.menu || this.marquee || this.moving) return [];
    const multi = this.multi.size > 0;
    const c = this.activeCard;
    const single = !multi && !!c && !c.groupId && this.controlsOn;
    const group = !multi && !single && !!this.selectedGroup;
    if (!multi && !single && !group) return [];
    const cards = multi ? this.multiCards() : single ? [c as Card] : this.membersOf(this.selectedGroup as string);
    if (!cards.length || cards.some((x) => this.isStashed(x))) return [];
    const frame = this.multiBox(cards);
    const b = this.bub;
    const link = (): Bubble => {
      if (group) {
        const g = this.groupRow(frame);
        return { kind: "link", x: g.lx, y: g.cy, r: g.r };
      }
      const r = Math.round(b.max * 0.5);
      return { kind: "link", x: clamp((frame.left + frame.right) / 2, r + 8, this.W - r - 8), y: Math.max(frame.top - 12 - r, r + 8), r };
    };
    // while the link is waiting for its second card only the link button is left (press it again to cancel)
    if (this.touchUi && this.linkFrom) {
      if (multi) {
        const row = this.buttonRow(frame, 1, true);
        return [{ kind: "link", x: row.xs[0], y: row.y, r: row.r }];
      }
      return [link()];
    }
    const kinds: Bubble["kind"][] = multi ? this.multiKinds() : single ? ["trash", "color", "up", "down"] : this.touchUi ? ["out", "ungroup", "expand", "up", "down"] : ["out", "expand", "up", "down"];
    const row = this.buttonRow(frame, kinds.length, multi);
    const targets = this.layerTargets();
    const out: Bubble[] = kinds.map((kind, i) => {
      const bb: Bubble = { kind, x: row.xs[i], y: row.y, r: row.r };
      if (kind === "up") bb.off = targets.every((t) => t.layer === "bg");
      else if (kind === "down") bb.off = targets.every((t) => t.layer === "fg");
      else if (kind === "group") bb.off = this.multiUnits().length < 2;
      return bb;
    });
    if (this.paletteOpen && !group) {
      const centre = (row.xs[0] + row.xs[row.xs.length - 1]) / 2;
      out.push(...this.swatchLine(centre, frame.right - frame.left, row, multi));
    }
    if (this.touchUi && !multi) {
      const lk = link();
      out.push(lk);
      // a phone / tablet: with some text selected a Highlight button shows — above the link button on a deck, to its right on a single card
      const ac = this.activeCard;
      if (this.nativeText && ac && this.selRange()) {
        const gap = b.gap;
        let hx = group ? lk.x : lk.x + lk.r * 2 + gap;
        if (!group && hx + lk.r > this.W - 8) hx = lk.x - lk.r * 2 - gap;
        out.push({ kind: "highlight", x: hx, y: group ? lk.y - lk.r * 2 - gap : lk.y, r: lk.r });
      }
    }
    return out;
  }

  /** the selected text of the card being typed in is highlighted already (the Highlight button would take the marker off) */
  selCovered(): boolean {
    const c = this.activeCard;
    const r = this.selRange();
    return !!c && !!r && c.marks.some((m) => m[0] <= r[0] && m[1] >= r[1]);
  }

  /**
   * (touch / mouse) where the microphone button goes: at the RIGHT side of the selected card (deck, frame), level with its top edge —
   * beside it, not above it (and, if there is no room at the right, at its left). It is worked out from where the card ends up, not
   * from where it is while it is still popping in, so that the button simply appears and never moves with the card.
   * `size` = the button's diameter. null = no card is selected.
   */
  voiceSpot(size: number): { x: number; y: number; side: "right" | "left" } | null {
    if (!this.touchUi) return null;
    const c = this.activeCard;
    if (!c || this.isStashed(c)) return null;
    const gid = c.groupId;
    const front = (gid ? this.membersOf(gid)[0] : null) ?? c;
    const s = this.scaleOf(front.layer);
    const lay = gid && this.expanded.has(gid) ? this.expLayout(gid) : null;
    const left = front.tx + (lay ? lay.fx : -front.w / 2) * s;
    const right = front.tx + (lay ? lay.fx + lay.fw : front.w / 2) * s;
    const top = this.topY(front) + (lay ? lay.fy : 0) * s;
    const z = this.view.zoom;
    const L = this.view.panX + z * left;
    const Rt = this.view.panX + z * right;
    const T = this.view.panY + z * top;
    const R = size / 2;
    const gap = 10;
    const y = Math.max(T + R, R + 8);
    // (the menu buttons are in the top right corner of the screen: the microphone keeps out of there)
    const crowded = (px: number) => px + R > this.W - 74 && y - R < 190;
    let x = Rt + gap + R;
    let side: "right" | "left" = "right";
    if (x + R > this.W - 8 || crowded(x)) {
      x = L - gap - R;
      side = "left";
    }
    if (x - R < 8) {
      x = clamp(Rt + gap + R, R + 8, this.W - R - 8);
      side = "right";
    }
    return { x, y, side };
  }

  /** the same cards, deck by deck (a deck counts once) */
  private unitsOf(cards: Card[]): Card[][] {
    const seen = new Set<string>();
    const out: Card[][] = [];
    for (const c of cards) {
      if (seen.has(c.id)) continue;
      const u = this.unitCards(c);
      for (const x of u) seen.add(x.id);
      out.push(u);
    }
    return out;
  }

  /**
   * After cards have changed their mode (to the background / foreground, grouped, taken out of a group, ungrouped …) they must not
   * lie on another card or cover one. Each cluster (cards that move rigidly together) that does is moved to the nearest free place,
   * on the screen if there is one. Other cards never move for this.
   */
  private settle(clusters: Card[][], maxDist = Infinity, onScreenOnly = false) {
    const GAP = 10;
    const hit = (a: Box, b: Box) => a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y;
    const tl = this.worldOf(8, 70);
    const br = this.worldOf(this.W - 8, this.H - 8);
    const overflow = (b: Box) => Math.max(0, tl.x - b.x) + Math.max(0, b.x + b.w - br.x) + Math.max(0, tl.y - b.y) + Math.max(0, b.y + b.h - br.y);
    const over = (bs: Box[]) => bs.reduce((a, b) => a + overflow(b), 0);
    for (const cl of clusters) {
      if (!cl.length) continue;
      const mine = new Set(cl.map((c) => c.id));
      const mem = this.unitsOf(cl).map((u) => this.unitBox(u));
      const others: Box[] = [];
      const seen = new Set(mine);
      for (const c of this.cards) {
        if (seen.has(c.id) || this.isStashed(c) || c.dragging) continue;
        const u = this.unitCards(c).filter((x) => !mine.has(x.id));
        for (const x of u) seen.add(x.id);
        if (u.length) others.push(this.unitBox(u));
      }
      if (!mem.some((m) => others.some((o) => hit(m, o)))) continue;
      const base = over(mem);
      const free = (dx: number, dy: number, view: boolean) => {
        const moved = mem.map((m) => ({ ...m, x: m.x + dx, y: m.y + dy }));
        return (!view || over(moved) <= base + 0.5) && !moved.some((m) => others.some((o) => hit(m, o)));
      };
      let spot: { dx: number; dy: number } | null = null;
      for (const view of onScreenOnly ? [true] : [true, false]) {
        spot = settleOffsets().find((o) => Math.hypot(o.dx, o.dy) <= maxDist && free(o.dx, o.dy, view)) ?? null;
        if (spot) break;
      }
      if (!spot) continue;
      for (const c of cl) {
        c.tx += spot.dx;
        c.ty += spot.dy;
      }
      this.unrelate([...mine]);
    }
    this.touch();
  }

  /** (touch / mouse) the link button: the selected card, deck or cards go under the next card that is picked */
  startLink() {
    let unit: Card[] = [];
    if (this.multi.size) unit = this.multiCards();
    else {
      const c = this.activeCard;
      if (c) unit = this.groupOf(c);
      else if (this.selectedGroup) unit = this.membersOf(this.selectedGroup);
    }
    if (!unit.length) return;
    if (this.linkFrom) {
      // pressed again: never mind
      this.linkFrom = null;
      this.dirty = true;
      return;
    }
    this.linkFrom = unit.map((x) => x.id);
    this.paletteOpen = false;
    this.confirm = null;
    this.toast("Link · pick the card it goes under");
    this.dirty = true;
  }

  /** (touch / mouse) the second card of a link was picked: the first one (or each of several, one under the other) goes right below it */
  linkTo(target: Card): boolean {
    const ids = this.linkFrom;
    if (!ids) return false;
    const units = this.unitsOf(ids.map((id) => this.card(id)).filter((x): x is Card => !!x));
    if (!units.length) {
      this.linkFrom = null;
      return false;
    }
    if (units.some((u) => u.some((m) => m.id === target.id))) {
      this.toast("Pick another card");
      return true;
    }
    const fixed = this.groupOf(target);
    this.linkFrom = null;
    for (const u of units) for (const m of u) m.layer = fixed[0].layer; // (they go under the card on the card's own layer)
    for (const u of units) this.putBelow(fixed, u, true);
    this.toast(units.length > 1 ? `Linked · ${units.length} placed under` : "Linked · placed under");
    this.sfx("paper");
    this.clearAllSelection();
    this.touch();
    return true;
  }

  /** (touch / mouse) a press held on a card: it is picked for the multi-selection, the drag the press had begun is dropped. false = nothing to do. */
  holdPick(card: Card): boolean {
    if (this.multi.size > 0 && this.multi.has(card.id)) return false; // already picked: a drag may still follow
    this.cancelMouse();
    this.linkFrom = null;
    this.toggleMulti(card);
    this.sfx("hold");
    return true;
  }

  /**
   * (touch / mouse) a pinch — two fingers on a screen, or two fingers on a trackpad — while a card is being typed in: the text of that
   * card gets bigger (fingers apart) or smaller (fingers together) instead of the board zooming. `factor` is the change since the last
   * call (1.1 = ten percent bigger). The size is kept as a fraction while the gesture goes on, so a slow pinch still adds up.
   */
  pinchFont(factor: number) {
    const c = this.activeCard;
    if (!c || !Number.isFinite(factor) || factor <= 0) return;
    if (this.fontFor !== c.id || Math.round(this.fontAcc) !== c.fontSize) {
      this.fontFor = c.id;
      this.fontAcc = c.fontSize;
    }
    this.fontAcc = clamp(this.fontAcc * factor, MIN_FONT, MAX_FONT);
    const n = Math.round(this.fontAcc);
    if (n !== c.fontSize) {
      c.fontSize = n;
      this.touch();
    } else this.dirty = true;
  }

  /** (touch / mouse) a press held on the selected deck: its top card is typed in (device keyboard / microphone). false = not that. */
  holdType(card: Card): boolean {
    if (!card.groupId || card.groupId !== this.selectedGroup) return false;
    this.cancelMouse();
    if (this.expanded.has(card.groupId)) {
      // (an expanded group: the card that was held is the one that is typed in)
      this.linkFrom = null;
      this.setActive(card.id);
      this.kbWant = card.id;
      this.sfx("hold");
      return true;
    }
    return this.typeInGroup("hold");
  }

  /** (touch / mouse) a press held on empty canvas: the drag that follows draws a selection frame instead of panning */
  holdFrame(sx: number, sy: number, now: number) {
    const m = this.mouse;
    this.cancelMouse();
    m.sx = sx;
    m.sy = sy;
    m.role = "second";
    this.beginVoid(m, now);
    this.sfx("hold");
  }

  /** send the selected card / group to the background (up arrow) or bring it to the foreground (down arrow) */
  sendTo(layer: Layer) {
    const cards = this.layerTargets();
    if (!cards.length || cards.every((c) => c.layer === layer)) return;
    for (const c of cards) c.layer = layer;
    this.bringToFront(cards);
    this.settle(this.unitsOf(cards)); // (they must not lie on, or cover, another card in their new layer)
    this.toast(layer === "bg" ? "Sent to the background" : "Brought to the foreground");
    this.touch();
  }

  /** the circle under a screen point (a little generous: it is aimed at with a hand) */
  bubbleAt(sx: number, sy: number): Bubble | null {
    let best: Bubble | null = null;
    let bd = Infinity;
    for (const b of this.cardBubbles()) {
      const d = Math.hypot(sx - b.x, sy - b.y);
      if (d <= b.r + (b.kind === "swatch" ? 6 : 12) && d < bd) {
        best = b;
        bd = d;
      }
    }
    return best;
  }

  pressBubble(b: Bubble) {
    switch (b.kind) {
      case "trash":
        if (this.multi.size) this.askDelete([...this.multi]);
        else if (this.activeId) this.askDelete([this.activeId]);
        break;
      case "yes":
        this.answerDelete(true);
        break;
      case "no":
        this.answerDelete(false);
        break;
      case "up":
        if (!b.off) this.sendTo("bg");
        break;
      case "down":
        if (!b.off) this.sendTo("fg");
        break;
      case "group":
        if (!b.off) this.stackSelected();
        break;
      case "out":
        this.takeOutTop();
        break;
      case "link":
        this.startLink();
        break;
      case "ungroup":
        this.ungroup();
        break;
      case "expand":
        this.toggleExpand();
        break;
      case "highlight": {
        const c = this.activeCard;
        const r = this.selRange();
        if (c && r) {
          this.toggleHighlight(c, r);
          this.selAnchor = null;
          this.sfx("key");
          this.dirty = true;
        }
        break;
      }
      case "color":
        this.paletteOpen = !this.paletteOpen;
        this.dirty = true;
        break;
      default:
        if (b.color) this.setCardColor(b.color);
    }
  }

  /* ------------------------------------------------------------------ */
  /* the delete question: ✓ or ✕, chosen by pinching, no words             */
  /* ------------------------------------------------------------------ */

  /**
   * Nothing is deleted without asking. Two circles take the bin's place: ✓ and ✕. With a hand, pinch one of them (a pinch
   * anywhere else cancels, like a click elsewhere does). With the mouse: click one (Enter deletes, Esc cancels).
   */
  askDelete(ids: string[]) {
    const live = ids.filter((id) => this.card(id));
    if (!live.length) return;
    this.closeMenu();
    this.paletteOpen = false;
    for (const t of this.tracks) t.progress = 0;
    this.confirm = { ids: live, since: this.lastNow };
    this.dirty = true;
  }

  answerDelete(yes: boolean) {
    const c = this.confirm;
    if (!c) return;
    this.confirm = null;
    const now = this.lastNow;
    // a hand that is still pinching / pointing must not start something else the moment the question closes
    for (const t of this.tracks) {
      t.pointAnchor = { x: t.tip.x, y: t.tip.y };
      t.pointHandled = true;
      t.fistLock = now + 500;
      t.fistPending = false;
      t.heldClick = null;
      t.progress = 0;
    }
    if (yes) {
      this.deleteCards(c.ids);
      this.toast(c.ids.length > 1 ? `Deleted ${c.ids.length} cards` : "Card deleted");
      this.sfx("back");
    }
    this.dirty = true;
  }

  /** a hand pinched while the question is open: ✓ deletes, anything else (✕ or empty space) cancels */
  private confirmPress(sx: number, sy: number, now: number) {
    const c = this.confirm;
    if (!c || now - c.since < CONFIRM_GRACE) return;
    this.answerDelete(this.bubbleAt(sx, sy)?.kind === "yes");
  }

  /** While the question is open a hand only answers it. */
  private updateConfirm(t: Track) {
    const g: Gesture = t.pinching ? "pinch" : t.stable;
    // keep updateTrack's bookkeeping in step so that nothing fires by itself when the question closes
    t.prevG = g;
    t.fistPending = false;
    t.heldClick = null;
    t.pointAnchor = null;
    t.pointHandled = false;
    t.vic = null;
    t.rockDone = false;
    t.dotDone = false;
    t.phoneDone = false;
    t.progress = 0;
    t.cur = g === "point" ? t.tip : t.pinch;
    const b = this.bubbleAt(t.cur.x, t.cur.y);
    t.hint = b?.kind === "yes" ? "Pinch · delete" : b?.kind === "no" ? "Pinch · cancel" : "";
  }

  /** the colour all the selected cards share (null when they differ or nothing is selected) */
  selectionColor(): string | null {
    const cs = this.multi.size ? this.multiCards() : this.activeCard ? [this.activeCard] : [];
    return cs.length && cs.every((c) => c.color === cs[0].color) ? cs[0].color : null;
  }

  setCardColor(color: string) {
    const cs = this.multi.size ? this.multiCards() : this.activeCard ? [this.activeCard] : [];
    if (!cs.length) return;
    for (const c of cs) c.color = color;
    this.paletteOpen = false;
    this.sfx("key");
    this.touch();
  }

  /* ------------------------------------------------------------------ */
  /* covering the face: every card goes into a tiny pile on the left      */
  /* ------------------------------------------------------------------ */

  isStashed(c: Card): boolean {
    return !!this.stash?.homes[c.id];
  }

  /** every card, on both layers, gathers into one pile and flies to the left of the screen, tiny */
  hideAll() {
    if (this.stash || !this.cards.length) return;
    this.setActive(null);
    this.clearSelection();
    this.closeMenu();
    const homes: Record<string, Home> = {};
    const rank: Record<string, number> = {};
    this.cards
      .slice()
      .sort((a, b) => b.z - a.z)
      .forEach((c, i) => {
        homes[c.id] = { tx: c.tx, ty: c.ty, layer: c.layer };
        rank[c.id] = i;
      });
    const n = this.cards.length;
    const gx = this.cards.reduce((a, c) => a + c.tx, 0) / n;
    const gy = this.cards.reduce((a, c) => a + this.centreY(c), 0) / n;
    // (in the pile every card is placed by its centre: a card of a deck keeps what is on the screen)
    for (const c of this.cards) if (c.groupId) c.y += (c.h * c.s) / 2;
    this.stash = { homes, rank, since: this.lastNow, gx, gy };
    this.toast(`${n} card${n > 1 ? "s" : ""} put away · click the pile to bring them back`);
    this.sfx("papers");
    this.dirty = true;
  }

  /** the pile pops up again: every card flies back to where it was */
  restoreAll(quiet = false) {
    const st = this.stash;
    if (!st) return;
    // (not in the first moments: the hands that put them away are still up)
    if (!quiet && this.lastNow - st.since < 900) return;
    this.stash = null;
    for (const id of Object.keys(st.homes)) {
      const c = this.card(id);
      const h = st.homes[id];
      if (!c || !h) continue;
      if (c.groupId) c.y -= (c.h * c.s) / 2; // back to being held by its top edge
      c.tx = h.tx;
      c.ty = h.ty;
      c.layer = h.layer;
    }
    if (!quiet) this.toast("Cards are back");
    this.sfx("papers");
    this.touch();
  }

  /** where the pile is on the screen, once the cards have gathered */
  pileRect(): { x: number; y: number; w: number; h: number; count: number } | null {
    const st = this.stash;
    if (!st || this.lastNow - st.since < GATHER_MS) return null;
    const cards = Object.keys(st.homes)
      .map((id) => this.card(id))
      .filter((c): c is Card => !!c);
    if (!cards.length) return null;
    const w = CARD_W * PILE_SCALE + 44;
    const h = Math.max(...cards.map((c) => c.h)) * PILE_SCALE + 44;
    return { x: PILE_X - w / 2, y: this.H / 2 - h / 2, w, h, count: cards.length };
  }

  pileAt(sx: number, sy: number): boolean {
    const r = this.pileRect();
    return !!r && sx >= r.x - 14 && sx <= r.x + r.w + 14 && sy >= r.y - 14 && sy <= r.y + r.h + 14;
  }

  /** the text box was selected with the mouse: a selection brings up Highlight / Copy / Cut / Paste, as with a pinch */
  nativeSelectEnd(id: string, start: number, end: number) {
    if (id !== this.activeId) return;
    this.setNativeSelection(id, start, end);
    // (a phone / tablet uses the device's own Copy / Paste: only a Highlight button of ours shows — see cardBubbles)
    if (this.selRange() && !this.nativeText) {
      this.menu = { kind: "sel", until: Infinity };
      this.dirty = true;
    }
  }

  /* view -------------------------------------------------------------- */

  zoomAt(sx: number, sy: number, factor: number) {
    this.viewAnim = null;
    const v = this.view;
    const z = clamp(v.zoom * factor, 0.25, 3);
    v.panX = sx - ((sx - v.panX) * z) / v.zoom;
    v.panY = sy - ((sy - v.panY) * z) / v.zoom;
    v.zoom = z;
    this.touch();
  }

  resetView() {
    this.viewAnim = null;
    this.view = { zoom: 1, panX: 0, panY: 0 };
    this.touch();
  }

  /* ------------------------------------------------------------------ */
  /* grabbing / pinching                                                 */
  /* ------------------------------------------------------------------ */

  private blankGrab(kind: Grab["kind"], ids: string[], anchor: Card, p: Pointer, now: number): Grab {
    return {
      kind,
      ids,
      anchorId: anchor.id,
      offX: 0,
      offY: 0,
      offs: null,
      multi: false,
      startLayer: anchor.layer,
      pending: anchor.layer,
      baseDepth: p.depth,
      startedAt: now,
      sx0: 0,
      sy0: 0,
      px0: 0,
      py0: 0,
      home: null,
    };
  }

  /** a pinch that started on empty canvas (pan or selection frame) */
  private voidGrab(kind: "pan" | "marquee", p: Pointer, now: number): Grab {
    return {
      kind,
      ids: [],
      anchorId: "",
      offX: 0,
      offY: 0,
      offs: null,
      multi: false,
      startLayer: "fg",
      pending: "fg",
      baseDepth: p.depth,
      startedAt: now,
      sx0: p.sx,
      sy0: p.sy,
      px0: this.view.panX,
      py0: this.view.panY,
      home: null,
    };
  }

  /** Pinching empty canvas: the main hand pans, the second hand draws a selection frame. */
  private beginVoid(p: Pointer, now: number) {
    if (p.role === "main") {
      p.grab = this.voidGrab("pan", p, now);
      this.dirty = true;
      return;
    }
    p.grab = this.voidGrab("marquee", p, now);
    this.marquee = { x0: p.sx, y0: p.sy, x1: p.sx, y1: p.sy };
    this.marqueeHits = new Set();
    this.dirty = true;
  }

  private otherMover(p: Pointer): Pointer | undefined {
    return [...this.tracks, this.mouse].find((q) => q !== p && q.grab?.kind === "move");
  }

  private beginPinch(p: Pointer, now: number) {
    // the delete question is open: a pinch can only press one of its two circles
    if (this.confirm) {
      if (p.id !== "mouse") this.confirmPress(p.sx, p.sy, now);
      return;
    }
    // the Highlight / Copy / Cut / Paste menu is up: pinching an option chooses it, and the menu is not to be
    // pinched through
    if (this.menu && p.id !== "mouse") {
      const g = this.menuGeom();
      if (g && p.sx >= g.x - 4 && p.sx <= g.x + g.w + 4 && p.sy >= g.y - 4 && p.sy <= g.y + g.h + 4) {
        const it = this.menuItemAt(p.sx, p.sy);
        if (it) this.menuAct(it.id);
        return;
      }
    }
    // while typing (keyboard or voice) a pinch either types a key or selects text: it never moves the board
    if (this.typing && p.id !== "mouse") {
      const t = p as Track;
      if (this.kbOpen) {
        // Press exactly the key that is lit: t.cur is the cursor as displayed (the index tip while pointing,
        // the pinch cursor otherwise), so what you aimed at is what gets pressed.
        const k = keyAt(this.keyboard(), t.cur.x, t.cur.y);
        if (k) {
          this.pressKey(k.id, now);
          return;
        }
      }
      this.beginTextSelect(t, now);
      return;
    }
    // the pile of cards that were put away: a pinch brings them back
    if (this.pileAt(p.sx, p.sy)) {
      this.restoreAll();
      return;
    }
    // the bin / colour circles above the selected card
    const bub = this.bubbleAt(p.sx, p.sy);
    if (bub) {
      this.pressBubble(bub);
      return;
    }
    // the group-name field: pointing at it with a fist / pinch puts the keyboard cursor in it
    if (this.nameAt(p.sx, p.sy)) {
      this.nameWant = "point";
      this.dirty = true;
      return;
    }
    const w = this.worldOf(p.sx, p.sy);
    const hit = this.hitTest(w.x, w.y);
    // any other pinch is a new action: it puts the menu away
    if (this.menu && !(hit && hit.card.id === this.activeId)) this.closeMenu();
    if (!hit) {
      this.beginVoid(p, now);
      return;
    }
    const card = hit.card;
    // (touch / mouse) the link is waiting for its second card: a press on a card only picks it (see linkTo), it does not drag it
    if (this.linkFrom && p.id === "mouse") return;

    // The second hand's pinch on a card picks it for the multi-selection (a stack counts as one); pinch it again to take it out.
    // (Its pinch on empty canvas draws a selection frame: see beginVoid.) The main hand's pinch moves the card, or the whole
    // selection when the card is part of it.
    if (p.role === "second" && p.id !== "mouse") {
      this.toggleMulti(card);
      return;
    }

    // a card the other hand is already holding cannot be taken
    const other = this.otherMover(p);
    if (other?.grab && other.grab.ids.includes(card.id)) return;

    // A selected card keeps its text for pinching: pinch the text and drag to select it (then Highlight / Copy /
    // Cut / Paste), no keyboard or voice needed. Its top strip, and any card that is not selected, is moved.
    if (p.id !== "mouse" && card.id === this.activeId && this.beginTextSelect(p as Track, now, true)) return;

    // pinching a card that belongs to the multi-selection moves the whole selection
    const asMulti = this.multi.size > 1 && this.multi.has(card.id);
    const members = asMulti ? (this.cards.filter((c) => this.multi.has(c.id)) as Card[]) : this.groupOf(card);
    const anchor = asMulti ? card : members[0];
    if (this.activeId && members.some((m) => m.id === this.activeId)) this.setActive(null);
    for (const m of members) {
      m.dragging = true;
      m.preview = m.layer;
    }
    this.bringToFront(members);
    const g = this.blankGrab(
      "move",
      members.map((m) => m.id),
      anchor,
      p,
      now,
    );
    g.offX = anchor.x - w.x;
    g.offY = anchor.y - w.y;
    // remember where everything was picked up: if it is dropped on the bin and the answer is "keep", it goes back
    g.home = {};
    for (const m of members) g.home[m.id] = { tx: m.tx, ty: m.ty, layer: m.layer };
    if (asMulti) {
      g.multi = true;
      g.offs = {};
      for (const m of members) g.offs[m.id] = { x: m.x - w.x, y: m.y - w.y };
    }
    p.grab = g;
    this.dirty = true;
  }

  /**
   * `movers` go right below `fixed` (centred under it, 30 px down). If cards were put there before, the new one goes
   * under the last of them. Anything else that was in that place is moved to an empty place.
   */
  private placeBelow(movers: Card[], fixed: Card[]): string {
    const skip = new Set([...fixed, ...movers].map((c) => c.id));
    const fb = this.unitBox(fixed);
    const cxm = fb.x + fb.w / 2;
    // the column of related cards already hanging below the first card: walk down through the related ones
    const column: { cards: Card[]; box: Box }[] = [];
    let bottom = fb.y + fb.h;
    const seenU = new Set<string>(skip);
    const queue: Card[][] = [fixed];
    const candidates: { cards: Card[]; box: Box }[] = [];
    while (queue.length) {
      const u = queue.shift() as Card[];
      for (const r of this.relatedUnits(u, seenU)) {
        for (const c of r) seenU.add(c.id);
        queue.push(r);
        const b = this.unitBox(r);
        if (b.y >= fb.y + fb.h - 4 && Math.abs(b.x + b.w / 2 - cxm) < 40) candidates.push({ cards: r, box: b });
      }
    }
    candidates.sort((a, b) => a.box.y - b.box.y);
    for (const cand of candidates) {
      if (cand.box.y - bottom > 220) break;
      column.push(cand);
      bottom = Math.max(bottom, cand.box.y + cand.box.h);
    }
    const ms = this.scaleOf(movers[0].layer);
    const mb = this.unitBox(movers);
    const top = bottom + BELOW_GAP;
    const target: Box = { x: cxm - mb.w / 2, y: top, w: mb.w, h: mb.h };
    for (const c of movers) {
      c.tx = cxm;
      c.ty = c.groupId ? top : top + (c.h * ms) / 2;
    }
    // whatever was there is moved to an empty place
    const keep = new Set([...skip, ...column.flatMap((c) => c.cards.map((x) => x.id))]);
    const moves = this.makeRoom([target], keep, movers[0].layer, [fb, ...column.map((c) => c.box)]);
    for (const id of Object.keys(moves)) {
      const c = this.card(id);
      if (c) {
        c.tx = moves[id].tx;
        c.ty = moves[id].ty;
      }
    }
    this.bringToFront(movers);
    this.touch();
    // the card it now sits under: the last of the column, or the first card itself
    return column.length ? column[column.length - 1].cards[0].id : fixed[0].id;
  }

  private movePinch(p: Pointer, now: number) {
    const g = p.grab;
    if (!g) return;
    if (g.kind === "select") {
      this.dragSelect(p);
      return;
    }

    // main hand on empty canvas: the canvas follows the hand
    if (g.kind === "pan") {
      this.viewAnim = null;
      this.view.panX = g.px0 + (p.sx - g.sx0);
      this.view.panY = g.py0 + (p.sy - g.sy0);
      this.touch();
      return;
    }
    // second hand on empty canvas: draw the selection frame
    if (g.kind === "marquee") {
      this.marquee = { x0: g.sx0, y0: g.sy0, x1: p.sx, y1: p.sy };
      this.marqueeHits = this.cardsInFrame(this.marquee);
      this.dirty = true;
      return;
    }

    const w = this.worldOf(p.sx, p.sy);

    const members = g.ids.map((id) => this.card(id)).filter(Boolean) as Card[];
    for (const m of members) {
      const o = g.offs?.[m.id];
      m.tx = w.x + (o ? o.x : g.offX);
      m.ty = w.y + (o ? o.y : g.offY);
    }
    this.snapMove(members);
    if (p.id !== "mouse" && now - g.startedAt < 300) g.baseDepth += (p.depth - g.baseDepth) * 0.25;
    const ratio = p.depth / g.baseDepth;
    let pend = g.pending;
    if (g.startLayer === "fg") {
      if (pend === "fg" && ratio > PUSH) pend = "bg";
      else if (pend === "bg" && ratio < PUSH_BACK) pend = "fg";
    } else {
      if (pend === "bg" && ratio < PULL) pend = "fg";
      else if (pend === "fg" && ratio > PULL_BACK) pend = "bg";
    }
    if (pend !== g.pending) {
      g.pending = pend;
      for (const m of members) m.preview = pend;
    }
    this.dirty = true;
  }

  /**
   * Snapping: while cards are dragged, each of their edges (and their middle) sticks to an edge (or middle) of another card that is
   * within a few pixels, so cards line up. A thin line shows what it snapped to. (A deck counts as one card, an expanded group as its frame.)
   */
  private snapMove(members: Card[]) {
    this.guides = null;
    if (!this.snapOn || !members.length) return;
    const ids = new Set(members.map((c) => c.id));
    const mine = this.unitsOf(members).map((u) => this.unitBox(u));
    const others: Box[] = [];
    const seen = new Set(ids);
    for (const c of this.cards) {
      if (seen.has(c.id) || this.isStashed(c)) continue;
      const u = this.unitCards(c).filter((x) => !ids.has(x.id));
      for (const x of u) seen.add(x.id);
      if (u.length) others.push(this.unitBox(u));
    }
    if (!others.length) return;
    const th = SNAP_PX / this.view.zoom;
    const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
    const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];
    const pull = (pts: (b: Box) => number[]) => {
      let best: number | null = null;
      for (const m of mine) for (const mp of pts(m)) for (const o of others) for (const op of pts(o)) {
        const d = op - mp;
        if (Math.abs(d) <= th && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
      return best ?? 0;
    };
    const dx = pull(xs);
    const dy = pull(ys);
    if (dx || dy) for (const c of members) {
      c.tx += dx;
      c.ty += dy;
    }
    // the guide lines: every edge / middle that now lines up with another card's
    const v: { x: number; y0: number; y1: number }[] = [];
    const h: { y: number; x0: number; x1: number }[] = [];
    for (const m0 of mine) {
      const m = { x: m0.x + dx, y: m0.y + dy, w: m0.w, h: m0.h };
      for (const o of others) {
        for (const mp of xs(m)) for (const op of xs(o)) {
          if (Math.abs(op - mp) < 0.6) v.push({ x: op, y0: Math.min(m.y, o.y), y1: Math.max(m.y + m.h, o.y + o.h) });
        }
        for (const mp of ys(m)) for (const op of ys(o)) {
          if (Math.abs(op - mp) < 0.6) h.push({ y: op, x0: Math.min(m.x, o.x), x1: Math.max(m.x + m.w, o.x + o.w) });
        }
      }
    }
    this.guides = v.length || h.length ? { v, h } : null;
  }

  /** the snapping switch (above the zoom buttons) */
  toggleSnap() {
    this.snapOn = !this.snapOn;
    if (!this.snapOn) this.guides = null;
    try {
      localStorage.setItem(SNAP_KEY, this.snapOn ? "1" : "0");
    } catch {
      /* ignore */
    }
    this.toast(this.snapOn ? "Snapping on" : "Snapping off");
    this.dirty = true;
  }

  private endPinch(p: Pointer) {
    const g = p.grab;
    p.grab = null;
    this.guides = null;
    if (!g) return;
    if (g.kind === "select") {
      this.endSelect();
      return;
    }
    if (g.kind === "marquee") {
      this.commitMarquee();
      return;
    }
    if (g.kind !== "move") {
      this.touch();
      return;
    }
    const members = g.ids.map((id) => this.card(id)).filter(Boolean) as Card[];
    for (const m of members) {
      m.dragging = false;
      m.preview = null;
    }
    // a card that was dragged somewhere else is not next to the cards it was related to any more
    if (g.home && members.some((m) => { const h = g.home?.[m.id]; return !!h && Math.hypot(m.tx - h.tx, m.ty - h.ty) > 40; })) {
      this.unrelate(g.ids);
    }
    // pinch the selected deck and let go without dragging it: parting the fingers now opens the deck (updateSpread)
    if (p.id !== "mouse" && !g.multi && this.selectedGroup && members.length > 1 && members.length === this.membersOf(this.selectedGroup).length && members.every((m) => m.groupId === this.selectedGroup)) {
      const a = members[0];
      const h = g.home?.[a.id];
      if (h && Math.hypot(a.tx - h.tx, a.ty - h.ty) * this.view.zoom < SPREAD_STAY) {
        for (const m of members) {
          const hm = g.home?.[m.id];
          if (hm) {
            m.tx = hm.tx;
            m.ty = hm.ty;
          }
        }
        this.beginSpread(p as Track, this.lastNow);
        return;
      }
    }

    for (const m of members) m.layer = g.pending;

    // a moved multi-selection stays a loose set of cards (use "Stack" to merge them) — unless it is dropped onto a group: then it joins it
    if (g.multi) {
      const w0 = this.worldOf(p.sx, p.sy);
      const onGroup = this.hitTest(w0.x, w0.y, { filter: (c) => !g.ids.includes(c.id) && c.layer === g.pending && !!c.groupId, margin: 0 });
      if (onGroup) {
        this.multi.clear();
        this.merge(members, onGroup.card);
        this.touch();
        return;
      }
      this.bringToFront(members);
      if (g.pending !== g.startLayer) {
        this.toast(g.pending === "bg" ? "Placed in the background" : "Placed in the foreground");
      }
      this.touch();
      return;
    }

    const w = this.worldOf(p.sx, p.sy);
    const filter = (c: Card) => !g.ids.includes(c.id) && c.layer === g.pending;
    let hit = this.hitTest(w.x, w.y, { filter, margin: 0 });
    if (!hit) {
      const a = this.card(g.anchorId);
      if (a) hit = this.hitTest(a.tx, a.ty, { filter, margin: 0 });
    }
    if (hit) this.merge(members, hit.card);
    else this.bringToFront(members);

    if (g.pending !== g.startLayer) {
      this.toast(g.pending === "bg" ? "Placed in the background" : "Placed in the foreground");
    }
    this.touch();
  }

  /* ------------------------------------------------------------------ */
  /* mouse / touch fallback                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Mouse press. On a card it starts a drag (or the height handle on the bottom line);
   * on empty canvas a plain drag pans (main hand) and a Shift-drag draws a frame (second hand).
   */
  pointerDown(sx: number, sy: number, now: number, second = false): MouseDownResult {
    const m = this.mouse;
    m.sx = sx;
    m.sy = sy;
    m.depth = 1;
    m.role = second ? "second" : "main";
    const w = this.worldOf(sx, sy);
    const hit = this.hitTest(w.x, w.y);
    // (pressing on a selected card lets go of it, as the press may start dragging it: so what it was is noted first)
    const wasActive = !!hit && this.activeId === hit.card.id;
    this.downControls = wasActive && this.controlsOn;
    this.beginPinch(m, now);
    if (!hit) return { type: "void" };
    return { type: "card", card: hit.card, wasActive };
  }

  /** Releases a selection frame: whatever it touched becomes the multi-selection. */
  private commitMarquee() {
    const m = this.marquee;
    const hits = this.marqueeHits;
    this.marquee = null;
    this.marqueeHits = new Set();
    this.dirty = true;
    if (!m) return;
    // a frame that is hardly a frame is just a tap on empty canvas: it must not change the selection
    if (Math.abs(m.x1 - m.x0) < MIN_FRAME && Math.abs(m.y1 - m.y0) < MIN_FRAME) return;
    this.setActive(null);
    this.selectedGroup = null;
    this.paletteOpen = false;
    // a frame adds to the selection, so frames and second-hand fists can be combined freely
    this.multi = new Set([...this.multi, ...hits]);
    const n = this.multi.size;
    if (hits.size) this.toast(`${n} card${n > 1 ? "s" : ""} selected · drag one to move them all`);
    else this.toast("Nothing in the frame");
  }

  pointerMove(sx: number, sy: number, now: number) {
    const m = this.mouse;
    m.sx = sx;
    m.sy = sy;
    if (m.grab) this.movePinch(m, now);
  }

  /** (touch) a second finger landed: what the first one had begun (a drag, a frame) is dropped, not completed — it was a pinch */
  cancelMouse() {
    const g = this.mouse.grab;
    this.guides = null;
    if (!g) return;
    this.mouse.grab = null;
    if (g.kind === "move") {
      for (const id of g.ids) {
        const c = this.card(id);
        if (!c) continue;
        c.dragging = false;
        c.preview = null;
        const h = g.home?.[id];
        if (h) {
          c.tx = h.tx;
          c.ty = h.ty;
          c.layer = h.layer;
        }
      }
    }
    this.marquee = null;
    this.marqueeHits = new Set();
    this.dirty = true;
  }

  /** pans the view by a few screen pixels (two-finger drag) */
  panBy(dx: number, dy: number) {
    this.viewAnim = null;
    this.view.panX += dx;
    this.view.panY += dy;
    this.touch();
  }

  /** zoom in / out around the middle of the screen (the menu's + and −) */
  zoomStep(dir: 1 | -1) {
    this.zoomAt(this.W / 2, this.H / 2, dir > 0 ? 1.25 : 0.8);
  }

  /** a new card in the middle of the screen, a little off the last one so that several do not pile up exactly (the touch "+" button) */
  addCardAtCentre(): Card | null {
    const k = this.cards.length % 6;
    return this.addCard(this.W / 2 + k * 22 - 55, this.H / 2 + k * 22 - 70);
  }

  /** the number of cards / stacks in the multi-selection (a stack counts once) */
  multiUnitCount(): number {
    return this.multiUnits().length;
  }

  /** the pile of put-away cards is out */
  get stashed(): boolean {
    return !!this.stash;
  }

  pointerUp() {
    if (this.mouse.grab) this.endPinch(this.mouse);
  }

  /** scroll while dragging flips layers; otherwise zooms */
  wheel(sx: number, sy: number, deltaY: number) {
    const m = this.mouse;
    if (m.grab?.kind === "move") {
      m.depth = m.grab.baseDepth * (deltaY > 0 ? 1.5 : 0.65);
      this.movePinch(m, performance.now());
      return;
    }
    this.zoomAt(sx, sy, Math.exp(-deltaY * 0.0015));
  }

  /** A click is the mouse version of pointing at a card. */
  clickCard(card: Card, wasActive: boolean) {
    this.pointCard(card, wasActive);
  }

  private pointCard(c: Card, wasActive?: boolean) {
    this.multi.clear();
    if (c.groupId) {
      if (this.expanded.has(c.groupId)) {
        // an expanded group: the first tap on any of its cards selects the group (its buttons show); a tap on a card of the selected group selects that card
        if (this.selectedGroup !== c.groupId) this.selectGroup(c.groupId, true);
        else if (this.activeId !== c.id) {
          this.linkFrom = null;
          this.setActive(c.id);
          this.dirty = true;
        }
        return;
      }
      // fisting a selected stack again brings the next card up
      if (this.selectedGroup === c.groupId) this.cycle(c.groupId, 1);
      else this.selectGroup(c.groupId);
      return;
    }
    // A plain card: the first fist (click) selects it, a second one on the selected card brings up the buttons around it
    // ("double selection"), a third lets go of it.
    const isActive = wasActive === undefined ? this.activeId === c.id : wasActive;
    const hadControls = wasActive === undefined ? this.controlsOn : this.downControls;
    if (!isActive) {
      this.setActive(c.id);
      if (this.touchUi) this.controlsOn = true; // touch: its buttons show at once
    } else if (!hadControls) {
      if (this.activeId !== c.id) this.setActive(c.id); // (the mouse press had let go of it)
      this.controlsOn = true;
      this.dirty = true;
    } else if (this.touchUi) {
      // touch: tapping the selected card again keeps it selected (tap empty canvas to let go of it)
      if (this.activeId !== c.id) this.setActive(c.id);
      this.controlsOn = true;
      this.dirty = true;
    } else this.setActive(null);
    if (this.activeId === c.id) this.selectedGroup = null;
  }

  /** (mouse: double-click) select the card and show the buttons around it at once; a group shows its buttons when selected */
  showControls(card: Card) {
    this.multi.clear();
    if (card.groupId) {
      if (this.selectedGroup !== card.groupId) this.selectGroup(card.groupId);
      return;
    }
    if (this.activeId !== card.id) this.setActive(card.id);
    this.selectedGroup = null;
    this.controlsOn = true;
    this.dirty = true;
  }

  /* ------------------------------------------------------------------ */
  /* hand tracks                                                         */
  /* ------------------------------------------------------------------ */

  private makeTrack(): Track {
    return {
      id: `hand${this.idc++}`,
      sx: 0,
      sy: 0,
      depth: 1,
      role: "main",
      grab: null,
      hint: "",
      lastSeen: 0,
      wx: 0,
      wy: 0,
      f: null,
      palm: newFilt(),
      tip: newFilt(),
      offN: { x: 0, y: 0 },
      pinch: { x: 0, y: 0 },
      cur: { x: 0, y: 0 },
      pinching: false,
      flip: 0,
      cand: "none",
      candN: 0,
      stable: "none",
      stableSince: 0,
      prevG: "none",
      pointAnchor: null,
      pointSince: 0,
      pointHandled: false,
      progress: 0,
      fistAt: 0,
      fistLock: 0,
      fistPaired: false,
      rockDone: false,
      dotDone: false,
      lastRockAt: 0,
      cross: 0,
      size: 0,
      pinchBase: 1,
      pinchPrev: 1,
      closeAt: 0,
      pinchMin: 1,
      pinchArmed: true,
      fistPending: false,
      heldClick: null,
      fistPos: { x: 0, y: 0 },
      vic: null,
      ext: [false, false, false, false, false],
      sr: [1, 1, 1, 1],
      phoneDone: false,
    };
  }

  private mapToScreen(mx: number, my: number): XY {
    const x = clamp((mx - REGION.x0) / (REGION.x1 - REGION.x0), 0, 1) * this.W;
    const y = clamp((my - REGION.y0) / (REGION.y1 - REGION.y0), 0, 1) * this.H;
    return { x, y };
  }

  private ingest(hands: RawHand[], aspect: number, now: number) {
    const items = hands.map((h) => ({ h, f: computeFeatures(h, aspect) }));
    const pairs: { d: number; i: number; t: Track }[] = [];
    items.forEach((it, i) => {
      for (const t of this.tracks) {
        const w = it.f.m[0];
        pairs.push({ d: Math.hypot((w.x - t.wx) * aspect, w.y - t.wy), i, t });
      }
    });
    pairs.sort((a, b) => a.d - b.d);
    const used = new Set<Track>();
    const assigned = new Map<number, Track>();
    for (const p of pairs) {
      if (p.d > 0.4) break;
      if (assigned.has(p.i) || used.has(p.t)) continue;
      assigned.set(p.i, p.t);
      used.add(p.t);
    }
    const fed: { t: Track; h: RawHand; f: HandFeatures; init: boolean }[] = [];
    items.forEach((it, i) => {
      let t = assigned.get(i);
      let init = false;
      if (!t) {
        t = this.makeTrack();
        // the first hand we see is the main hand; a newcomer is the second hand until the positions say otherwise
        t.role = this.tracks.some((x) => x.role === "main") ? "second" : "main";
        this.tracks.push(t);
        init = true;
      }
      t.wx = it.f.m[0].x;
      t.wy = it.f.m[0].y;
      fed.push({ t, h: it.h, f: it.f, init });
    });
    // roles must be settled before any hand starts a gesture
    this.assignRoles();
    for (const x of fed) this.feed(x.t, x.f, now, x.init);
  }

  /**
   * Who is the main hand? A single hand in view is always the main hand. With two hands it is the one on the
   * chosen side of the camera view (default: your right hand). Roles are sticky: they only swap once the hands
   * are clearly on the opposite sides, so they never flicker while the hands are close together.
   */
  private assignRoles() {
    const ts = this.tracks;
    if (ts.length === 0) return;
    if (ts.length === 1) {
      ts[0].role = "main";
      return;
    }
    const sorted = ts.slice().sort((a, b) => a.wx - b.wx);
    const left = sorted[0];
    const right = sorted[sorted.length - 1];
    const wanted = this.mainHand === "right" ? right : left;
    let main = ts.find((t) => t.role === "main") ?? wanted;
    if (main !== wanted && right.wx - left.wx > ROLE_MARGIN) main = wanted;
    for (const t of ts) t.role = t === main ? "main" : "second";
  }

  private feed(t: Track, f0: HandFeatures, now: number, init: boolean) {
    const dtc = init ? 33 : clamp(now - t.lastSeen, 8, 100);
    t.lastSeen = now;

    // Light smoothing of the finger-curl ratios plus a per-finger hysteresis: a single noisy frame can
    // no longer flip a finger (and with it the whole pose) back and forth around a threshold.
    const sr = init ? f0.r.slice() : f0.r.map((v, i) => t.sr[i] + (v - t.sr[i]) * 0.6);
    t.sr = sr;
    const f: HandFeatures = { ...f0, r: sr as [number, number, number, number] };
    t.f = f;
    t.cross = f.crossZ;
    // palm length in screen px (the camera region maps the image height onto the screen height)
    const sizePx = f.size * (this.H / (REGION.y1 - REGION.y0));
    t.size = init ? sizePx : t.size + (sizePx - t.size) * 0.3;
    if (init) t.ext = [...sr.map((v) => v > 1.52), f.thumbD > THUMB_OUT];
    else updateExt(t.ext, sr, f.thumbD);

    const m = f.m;
    const tp = this.mapToScreen(m[8].x, m[8].y);
    const pc = this.mapToScreen(
      (m[0].x + m[5].x + m[9].x + m[13].x + m[17].x) / 5,
      (m[0].y + m[5].y + m[9].y + m[13].y + m[17].y) / 5,
    );
    follow(t.tip, tp.x, tp.y, dtc, init);
    follow(t.palm, pc.x, pc.y, dtc, init);

    t.depth = init ? f.depth : t.depth + (f.depth - t.depth) * 0.35;

    // Stable cursor: the palm is rigid, so it doesn't move when the fingers close. The fingertip offset
    // (kept in hand-size units so it still scales if the hand moves toward / away from the lens) is only
    // updated while the hand is open and is frozen while the index finger curls in (pinch, fist) and while
    // pinching => the cursor doesn't slide when you pinch or make a fist.
    const dn = Math.max(t.depth, 1e-3);
    const rate = init ? 1 : t.pinching || f.r[0] < 1.5 ? 0 : f.pinchD > 0.85 ? 0.5 : 0.03;
    t.offN.x += ((t.tip.x - t.palm.x) / dn - t.offN.x) * rate;
    t.offN.y += ((t.tip.y - t.palm.y) / dn - t.offN.y) * rate;
    t.pinch.x = t.palm.x + t.offN.x * dn;
    t.pinch.y = t.palm.y + t.offN.y * dn;
    t.sx = t.pinch.x;
    t.sy = t.pinch.y;

    // ---- pinch (thumb + index) ----
    // The "wide open" distance is learned per hand, so the trigger fits the hand instead of a fixed number,
    // and a clear closing motion trips it early. Release uses a wider hysteresis so jitter cannot flap it.
    if (init) t.pinchBase = Math.max(0.4, f.pinchD);
    else if (!t.pinching && f.pinchD > 0.7 && f.r[0] > 1.4) t.pinchBase += (f.pinchD - t.pinchBase) * 0.05;
    const ratio = f.pinchD / Math.max(0.4, t.pinchBase);
    const vel = (f.pinchD - t.pinchPrev) / Math.max(dtc, 8);
    t.pinchPrev = f.pinchD;
    // An unpinch is the thumb and index parting from the tightest point of this pinch: it is a level, not a
    // motion, so it holds across the debounce instead of flickering back on the next frame. The hand never
    // has to open most of the way back up first, and the gap is far above landmark jitter, so it cannot flap.
    // pinchMin is where the fingers have been resting during this pinch: a slow average, NOT a minimum. As a
    // minimum, one frame in which the landmarks flickered closer made every normal reading afterwards look like
    // "the fingers are parting" and a held pinch (a frame-select drag, say) let go by itself.
    if (t.pinching) t.pinchMin += (ratio - t.pinchMin) * 0.12;
    const sep = ratio - t.pinchMin;
    // A closing motion, gentle enough that a relaxed pinch counts — the old 4-per-second threshold needed a
    // real snap, and after an unpinch it forced the hand to open wide before it could be seen again. Only a
    // genuinely closing distance refreshes this: a still hand must not keep the latch alive.
    if (vel < -CLOSE_VEL) t.closeAt = now;
    const closing = now - t.closeAt < 300 && vel < 0.002;
    // Ready for the next pinch once the fingers have been apart again (always true the first time round)
    if (!t.pinching && ratio > ARM_RATIO) t.pinchArmed = true;
    // The guard runs on the RAW finger values, not the smoothed ones: smoothing lags about a frame behind,
    // so on a fast trigger it still reports an open index while the hand has already closed into a fist.
    // A fist tucks the thumb (low thumbReach) and pulls the index tip in; a pinch sends the thumb out to
    // meet an index tip that is still well away from the wrist.
    const reaches = f0.r[0] > 0.9 && f0.thumbD > 0.38;
    // `want` = "should be pinching". A pinch holds until the thumb and index part from their tightest
    // point; it starts as soon as they are close together, either coming from apart or closing in.
    const want = t.pinching
      ? sep <= SEP_RATIO && ratio <= 0.7
      : reaches && ratio < PINCH_ON && (closing || t.pinchArmed);
    // a hand moving fast is tracked less reliably: ask for more agreeing frames before believing it let go
    const fast = Math.hypot(t.palm.vx, t.palm.vy) > 0.4;
    if (want === t.pinching) {
      t.flip = 0;
    } else if (++t.flip >= (want ? (ratio < 0.35 || vel < -0.01 ? 1 : 2) : fast ? 4 : 2)) {
      t.flip = 0;
      t.pinching = want;
      if (want) {
        t.pinchMin = ratio;
        t.pinchArmed = false;
        t.stable = "pinch";
        t.stableSince = now;
        this.beginPinch(t, now);
      } else {
        this.endPinch(t);
        // forget the closing motion: until the fingers part or the hand closes again there is no next pinch
        t.closeAt = 0;
        t.pinchArmed = false;
        t.stable = "none";
        t.stableSince = now;
        t.cand = "none";
        t.candN = 0;
      }
    }
    if (t.pinching) return;

    // ---- pose classification with debouncing ----
    const rawG = classify(f, t.ext);
    if (rawG === t.cand) t.candN++;
    else {
      t.cand = rawG;
      t.candN = 1;
    }
    if (t.candN >= 2 && t.stable !== rawG) {
      t.stable = rawG;
      t.stableSince = now;
    }
  }

  private pruneTracks(now: number) {
    this.tracks = this.tracks.filter((t) => {
      // a hand that is pinching gets a longer grace: at CPU speeds a few lost frames are far more than 280 ms
      if (now - t.lastSeen > (t.pinching || t.grab ? 800 : 280)) {
        t.pinching = false;
        if (t.grab) this.endPinch(t);
        this.dirty = true;
        return false;
      }
      return true;
    });
    // a hand that is left alone is the main hand
    if (this.tracks.length === 1) this.tracks[0].role = "main";
  }

  /** the connection whose round handle is at this world position */
  /**
   * A fist is a "click" at the hand's cursor.
   * Main hand: select a card (to type in it) or a stack (fist again = the next card), remove a connection,
   * or clear the selection on empty canvas. Second hand: add / remove cards from the multi-selection.
   * Both hands fisted together (keyboard closed) = dark mode.
   * While the keyboard is on, fists type instead (see kbFist).
   */
  private onFist(t: Track, now: number) {
    if (now < t.fistLock) return;
    const pos = { x: t.sx, y: t.sy };
    // the text menu is up: a fist on an option chooses it, a fist anywhere else closes the menu
    if (this.menu) {
      t.fistLock = now + 300;
      const g = this.menuGeom();
      const recent = this.menuHover ?? (this.menuMemo && now - this.menuMemo.at < 350 ? this.menuMemo.id : null);
      const it = this.menuItemAt(pos.x, pos.y) ?? g?.items.find((i) => i.id === recent) ?? null;
      if (it) this.menuAct(it.id);
      else this.closeMenu();
      return;
    }
    if (this.typing) {
      t.fistLock = now + 160;
      this.kbFist(t, now);
      return;
    }
    t.fistLock = now + 300;
    const other = this.tracks.find((x) => x !== t);
    if (other) {
      // two hands in view: wait a moment to see whether both fist together
      if (other.fistPending && now - other.fistAt <= FIST_PAIR) {
        other.fistPending = false;
        this.toggleDark();
        return;
      }
      t.fistPending = true;
      t.fistPos = pos;
      return;
    }
    this.fistClick(t.role, pos);
  }

  private fistClick(role: Role, pos: XY) {
    const w = this.worldOf(pos.x, pos.y);
    if (this.pileAt(pos.x, pos.y)) {
      this.restoreAll();
      return;
    }
    // the round buttons beside the selected card(s); the small colours are chosen by pinching, so a fist on one does nothing
    const bub = this.bubbleAt(pos.x, pos.y);
    if (bub) {
      if (bub.kind !== "swatch") this.pressBubble(bub);
      return;
    }
    if (role === "main") {
      if (this.nameAt(pos.x, pos.y)) {
        this.nameWant = "point";
        this.dirty = true;
        return;
      }
      const hit = this.hitTest(w.x, w.y, { margin: 4 });
      if (hit) this.pointCard(hit.card);
      else if (this.activeId || this.selectedGroup || this.multi.size) this.clearAllSelection();
    } else {
      const hit = this.hitTest(w.x, w.y, { margin: 4 });
      if (hit) this.toggleMulti(hit.card);
    }
    this.dirty = true;
  }

  private updateTrack(t: Track, now: number) {
    if (this.confirm) {
      this.updateConfirm(t);
      return;
    }
    const g: Gesture = t.pinching ? "pinch" : t.stable;
    const kb = this.kbOpen;
    const typing = this.typing;

    // a fist that waited for a partner and found none
    if (t.fistPending && now - t.fistAt > FIST_PAIR) {
      t.fistPending = false;
      if (!typing) {
        // The other hand is hovering over a card and this fist is on another one: this may be a "put it below" (see
        // updateRelate), so the click waits. Opening the fist before the two seconds are up gives the click back.
        if (this.relateCandidate()?.fist === t) t.heldClick = t.fistPos;
        else this.fistClick(t.role, t.fistPos);
      }
    }
    if (t.heldClick && g !== "fist") {
      const pos = t.heldClick;
      t.heldClick = null;
      if (!typing) this.fistClick(t.role, pos);
    }
    // closing the hand into a fist = click
    if (g === "fist" && t.prevG !== "fist") {
      t.fistAt = now;
      this.onFist(t, now);
    }
    if (t.prevG === "rock" && g !== "rock") t.lastRockAt = now;
    t.prevG = g;

    if (g !== "point") {
      t.pointAnchor = null;
      t.pointHandled = false;
    }
    if (g !== "victory") t.vic = null;
    if (g !== "rock") t.rockDone = false;
    if (g !== "pinky" && g !== "phone") t.dotDone = false;
    if (g !== "phone") t.phoneDone = false;
    t.progress = 0;
    t.hint = "";
    t.cur = g === "point" ? t.tip : t.pinch;

    switch (g) {
      case "pinch": {
        this.movePinch(t, now);
        const gr = t.grab;
        if (gr?.kind === "select") t.hint = "Select text";
        else if (typing) t.hint = "";
        else if (!gr) t.hint = t.role === "second" ? "Select" : "Pinch";
        else if (gr.kind === "pan") t.hint = "Pan";
        else if (gr.kind === "marquee") t.hint = `Frame · ${this.marqueeHits.size}`;
        else {
          const layer = gr.pending === "bg" ? "Background" : "Foreground";
          t.hint = gr.multi ? `${gr.ids.length} cards · ${layer}` : layer;
        }
        break;
      }
      case "fist": {
        if (typing) t.hint = t.role === "main" ? "Space" : "Backspace";
        else t.hint = t.role === "main" ? "Select" : "Multi-select";
        break;
      }
      case "phone":
      case "pinky": {
        // not typing on the keyboard: the phone sign (thumb + pinky) starts / stops voice capture
        if (!kb && g === "phone") {
          this.phoneSign(t, now);
          break;
        }
        // dot (main hand) and enter (second hand) on the keyboard; while dictating only the dot
        if (!kb && !(this.voiceOn && t.role === "main")) break;
        const main = t.role === "main";
        t.hint = main ? "Dot" : "Enter";
        if (!t.dotDone && now - t.stableSince > 160 && (!main || now - t.lastRockAt > 700)) {
          t.dotDone = true;
          if (main) {
            this.typeChar(".");
            this.sfx("key");
          } else this.pressKind("enter", now);
        }
        break;
      }
      case "rock": {
        // main hand, index + pinky up: open the keyboard for the selected card; again = close it and deselect
        if (t.role !== "main") break;
        const p = (now - t.stableSince) / ROCK_HOLD;
        t.hint = kb ? "Close keyboard" : this.activeId ? "Keyboard" : this.selectedGroup ? "Keyboard · top card" : "Select a card first";
        if (!t.rockDone && (kb || this.activeId || this.selectedGroup)) {
          t.progress = p > 0.12 ? Math.min(1, p) : 0;
          if (p >= 1) {
            t.rockDone = true;
            t.lastRockAt = now;
            this.toggleKeyboard();
          }
        }
        break;
      }
      case "point": {
        // typing: over a key = it lights up (pinch types it)
        if (kb && keyAt(this.keyboard(), t.tip.x, t.tip.y)) {
          t.hint = "Pinch to type";
          break;
        }
        // the Highlight / Copy / Cut / Paste menu (typing or not): the fingertip lights an option, a pinch or a fist chooses it
        if (this.menu && t.role === "main") {
          const it = this.menuItemAt(t.tip.x, t.tip.y);
          if (it) {
            this.menuAway = 0;
            t.hint = `Pinch · ${it.label}`;
            break;
          }
          if (this.menu.kind === "sel") {
            t.hint = "Fist to close";
            break; // the selection stays until a choice is made or the menu is closed
          }
          // The paste-only menu goes away once you have pointed elsewhere for a moment — not at once: curling
          // the finger into a fist swings the fingertip off the option, and the fist must still find it.
          if (!this.menuAway) this.menuAway = now;
          if (now - this.menuAway < 450) break;
          this.closeMenu();
        }
        // typing: over the card = the main index moves the cursor
        if (typing) {
          if (t.role !== "main") break;
          t.hint = this.pointCaret(t) ? "Cursor" : "";
          break;
        }
        // index finger of the main hand, held still on empty canvas = new card at the fingertip
        if (t.role !== "main" || this.spread?.track === t) break;
        const w = this.worldOf(t.tip.x, t.tip.y);
        const a = t.pointAnchor;
        if (!a || Math.hypot(t.tip.x - a.x, t.tip.y - a.y) > POINT_MOVE) {
          t.pointAnchor = { x: t.tip.x, y: t.tip.y };
          t.pointSince = now;
          t.pointHandled = false;
        }
        // aiming at one of the round buttons (or the name field / the pile) is not "an empty place": no new card there
        if (this.bubbleAt(t.tip.x, t.tip.y) || this.nameAt(t.tip.x, t.tip.y) || this.pileAt(t.tip.x, t.tip.y)) {
          t.pointSince = now;
          break;
        }
        if (this.hitTest(w.x, w.y, { margin: 4 })) {
          // something is already here: nothing to create
          t.pointSince = now;
          t.hint = "Fist to select";
          break;
        }
        if (t.pointHandled) break;
        t.hint = "New card";
        const p = (now - t.pointSince) / DWELL_CREATE;
        t.progress = Math.min(1, p);
        if (p >= 1) {
          t.pointHandled = true;
          if (now > this.spawnCooldown) {
            this.spawnCooldown = now + 1100;
            const c = this.addCard(t.tip.x, t.tip.y);
            if (c) this.toast("New card");
          }
        }
        break;
      }
      case "victory": {
        if (typing) break;
        if (!t.vic) {
          const c = this.activeCard;
          t.vic = {
            mode: c ? "font" : "zoom",
            x: t.palm.x,
            y: t.palm.y,
            z0: this.view.zoom,
            px: this.view.panX,
            py: this.view.panY,
            size0: c?.fontSize ?? 0,
            id: c?.id ?? "",
          };
        }
        const a = t.vic;
        let dy = (a.y - t.palm.y) / this.H;
        dy = Math.sign(dy) * Math.max(0, Math.abs(dy) - 0.025);
        if (a.mode === "font") {
          const c = this.card(a.id);
          if (c) {
            const size = clamp(Math.round(a.size0 + dy * 70), MIN_FONT, MAX_FONT);
            if (size !== c.fontSize) {
              c.fontSize = size;
              this.touch();
            }
            t.hint = `Text size ${c.fontSize}px`;
          }
        } else {
          this.viewAnim = null;
          const target = clamp(a.z0 * Math.exp(dy * 2.8), 0.25, 3);
          const z = this.view.zoom + (target - this.view.zoom) * 0.25;
          this.view.zoom = z;
          this.view.panX = a.x - ((a.x - a.px) * z) / a.z0;
          this.view.panY = a.y - ((a.y - a.py) * z) / a.z0;
          t.hint = `Zoom ${Math.round(z * 100)}%`;
          this.touch();
        }
        break;
      }
      default:
        break;
    }
    if (!t.hint && t.role === "main") {
      if (this.nameAt(t.cur.x, t.cur.y)) t.hint = "Fist · name the group";
      else {
        const b = this.bubbleAt(t.cur.x, t.cur.y);
        if (b) {
          t.hint =
            b.kind === "swatch" ? "Pinch · this colour" : b.kind === "trash" ? "Fist · bin" : b.kind === "color" ? "Fist · colours" : b.kind === "up" ? (b.off ? "" : "Fist · to background") : b.kind === "down" ? (b.off ? "" : "Fist · to foreground") : b.kind === "group" ? (b.off ? "" : "Fist · make a group") : b.kind === "out" ? "Fist · take the top card out" : b.kind === "expand" ? "Fist · expand / close the group" : "";
        }
        else if (this.pileAt(t.cur.x, t.cur.y)) t.hint = "Fist · bring cards back";
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* putting a card below another: one hand hovers, the other fists          */
  /* ------------------------------------------------------------------ */

  /** the cards (a deck counting as one) the hover hand is over and the fist hand is on, when the pose is right */
  private relateCandidate(): { hover: Track; fist: Track; first: Card[]; second: Card[] } | null {
    // (also with the pile of put-away cards out: those cards cannot be hit, new cards can)
    if (this.tracks.length !== 2 || this.typing || this.menu || this.spread || this.confirm) return null;
    for (const f of this.tracks) {
      const h = this.tracks.find((x) => x !== f) as Track;
      // one hand holds a fist; the other only hovers (resting, open or pointing — not pinching, fisting or signing)
      if (f.pinching || f.grab || f.stable !== "fist") continue;
      if (h.pinching || h.grab || !(h.stable === "none" || h.stable === "point" || h.stable === "open")) continue;
      const wf = this.worldOf(f.sx, f.sy);
      const wh = this.worldOf(h.cur.x, h.cur.y);
      const onSecond = this.hitTest(wf.x, wf.y, { margin: 4 });
      const onFirst = this.hitTest(wh.x, wh.y, { margin: 4 });
      if (!onSecond || !onFirst) continue;
      const second = this.unitCards(onSecond.card);
      const first = this.unitCards(onFirst.card);
      if (first.some((c) => second.includes(c))) continue;
      return { hover: h, fist: f, first, second };
    }
    return null;
  }

  /**
   * One hand hovers over a card, the other makes a fist on a second card and holds it for two seconds: the second card
   * goes right below the first one (the first never moves; nothing is grouped). Again with a third card, and each one
   * goes below the ones already there. Whatever was in that place moves to an empty place.
   */
  private updateRelate(now: number) {
    const c = this.relateCandidate();
    if (c) {
      const key = `${c.first[0].id}>${c.second[0].id}`;
      if (key !== this.relKey) {
        this.relKey = key;
        this.relSince = now;
        this.relDone = false;
      }
      this.relLastOk = now;
      const first = new Set(c.first.map((x) => x.id));
      const second = new Set(c.second.map((x) => x.id));
      const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((id) => b.has(id));
      if (!same(first, this.relFirst) || !same(second, this.relSecond)) {
        this.relFirst = first;
        this.relSecond = second;
        this.dirty = true;
      }
      const p = (now - this.relSince) / RELATE_HOLD;
      c.hover.hint = "Stays · first card";
      c.fist.hint = this.relDone ? "Placed below" : "Hold · put below first";
      c.fist.progress = !this.relDone && p > 0.06 ? Math.min(1, p) : 0;
      if (!this.relDone && p >= 1) {
        this.relDone = true;
        c.fist.heldClick = null; // (the fist was this, not a click)
        this.putBelow(c.first, c.second);
      }
    } else if (this.relKey && now - this.relLastOk > RELATE_GAP) {
      this.relKey = "";
      this.relDone = false;
      if (this.relFirst.size || this.relSecond.size) {
        this.relFirst = new Set();
        this.relSecond = new Set();
        this.dirty = true;
      }
    }
  }

  /** which part the card plays in the gesture that is going on right now */
  relateRole(id: string): "first" | "second" | null {
    if (this.linkFrom?.includes(id)) return "first";
    return this.relFirst.has(id) ? "first" : this.relSecond.has(id) ? "second" : null;
  }

  private putBelow(first: Card[], second: Card[], quiet = false) {
    if (this.activeId && [...first, ...second].some((c) => c.id === this.activeId)) this.setActive(null);
    // each card is related to the one right above it, so a whole column stays connected however long it gets
    const above = this.placeBelow(second, first);
    this.relate(above, second[0].id);
    if (!quiet) this.toast("Placed below");
  }

  /**
   * Both palms pressed against each other. Held for 2 seconds = tidy up every card; keep them together until 7 seconds
   * and every card is put away in a tiny pile at the left of the screen as well.
   */
  private updatePalms(now: number) {
    const ts = this.tracks;
    let ok = false;
    if (ts.length === 2 && !this.kbOpen && !this.stash && !this.confirm) {
      const [a, b] = ts;
      const relaxed = (t: Track) => !t.pinching && !t.grab && (t.stable === "open" || t.stable === "none");
      if (relaxed(a) && relaxed(b) && a.size > 40 && b.size > 40) {
        // palms pressed together: their centres sit about one palm's width apart, so anything beyond a
        // couple of hand lengths is just two hands being near each other
        const gap = Math.hypot(a.palm.x - b.palm.x, a.palm.y - b.palm.y);
        ok = gap < PALM_TOUCH * Math.max(a.size, b.size);
      }
    }
    if (ok) {
      this.palmLastOk = now;
      if (!this.palmSince) this.palmSince = now;
      const el = now - this.palmSince;
      // after the tidy-up the ring starts again and counts up to the second step
      const stacking = this.palmDone && this.cards.length > 0;
      const p = stacking ? (el - PALM_HOLD) / (PALM_STACK_HOLD - PALM_HOLD) : el / PALM_HOLD;
      for (const t of ts) {
        t.hint = this.stackDone ? "Put away" : stacking ? "Keep holding · put cards away" : this.palmDone ? "Tidied up" : "Tidy up · hold";
        t.progress = !this.stackDone && !(this.palmDone && !stacking) && p > 0.08 ? Math.min(1, p) : 0;
      }
      if (!this.palmDone && el >= PALM_HOLD) {
        this.palmDone = true;
        this.arrangeAll();
      } else if (stacking && !this.stackDone && el >= PALM_STACK_HOLD) {
        this.stackDone = true;
        this.hideAll();
      }
    } else if (this.palmSince && now - this.palmLastOk > 350) {
      this.palmSince = 0;
      this.palmDone = false;
      this.stackDone = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* frame step                                                          */
  /* ------------------------------------------------------------------ */

  step(now: number, hands: RawHand[] | null, aspect: number): boolean {
    const dt = clamp(now - (this.lastNow || now - 16), 1, 64);
    this.lastNow = now;
    if (hands) this.ingest(hands, aspect, now);
    this.pruneTracks(now);
    // stamp every fist that closes this frame first, so two hands closing together are seen as a pair
    for (const t of this.tracks) {
      if (!t.pinching && t.stable === "fist" && t.prevG !== "fist") t.fistAt = now;
    }
    // the cards the question is about are gone: the question is too
    if (this.confirm && !this.confirm.ids.some((id) => this.card(id))) this.confirm = null;
    for (const t of this.tracks) this.updateTrack(t, now);
    if (this.voiceOn && !this.activeCard) this.stopVoice();
    this.updateMenu(now);
    this.updateSpread(now);
    this.updateRelate(now);
    this.updatePalms(now);
    this.updateKbHover();
    this.animate(dt, now);
    const d = this.dirty;
    this.dirty = false;
    return d;
  }

  private animate(dt: number, now: number) {
    let moving = false;
    const va = this.viewAnim;
    if (va) {
      const kv = 1 - Math.exp(-dt / this.viewTau);
      const v = this.view;
      v.zoom += (va.zoom - v.zoom) * kv;
      v.panX += (va.panX - v.panX) * kv;
      v.panY += (va.panY - v.panY) * kv;
      if (Math.abs(va.zoom - v.zoom) < 0.002 && Math.abs(va.panX - v.panX) < 0.5 && Math.abs(va.panY - v.panY) < 0.5) {
        v.zoom = va.zoom;
        v.panX = va.panX;
        v.panY = va.panY;
        this.viewAnim = null;
        this.viewTau = 140;
      }
      this.saveDirty = true;
      moving = true;
    }
    if (this.kbFlash && now > this.kbFlash.until) {
      this.kbFlash = null;
      moving = true;
    }
    const kDrag = 1 - Math.exp(-dt / 32);
    const kSlow = 1 - Math.exp(-dt / 130);
    const kScale = 1 - Math.exp(-dt / 110);
    const kStack = 1 - Math.exp(-dt / 90);
    const stash = this.stash;
    const pile = stash ? this.worldOf(PILE_X, this.H / 2) : null;
    // expanded groups: how far each is open, and where its cards go
    const kExp = 1 - Math.exp(-dt / 100);
    const counts = new Map<string, number>();
    for (const c of this.cards) if (c.groupId) counts.set(c.groupId, (counts.get(c.groupId) ?? 0) + 1);
    for (const gid of [...this.expanded.keys()]) if ((counts.get(gid) ?? 0) < 2) this.expanded.delete(gid);
    const lays = new Map<string, ExpLayout | null>();
    for (const gid of new Set([...this.expanded.keys(), ...Object.keys(this.expP)])) {
      const open = this.expanded.has(gid);
      if (open) lays.set(gid, this.expLayout(gid));
      const to = open ? 1 : 0;
      const cur = this.expP[gid] ?? 0;
      if (Math.abs(to - cur) > 0.003) {
        this.expP[gid] = cur + (to - cur) * kExp;
        moving = true;
      } else if (cur !== to || (!open && gid in this.expP)) {
        if (open) this.expP[gid] = 1;
        else {
          delete this.expP[gid];
          this.expCols.delete(gid);
          this.expMemo.delete(gid);
        }
        moving = true;
      }
    }
    for (const c of this.cards) {
      const lay = c.groupId ? lays.get(c.groupId) : null;
      const tox = lay?.pos[c.id]?.dx ?? 0;
      const toy = lay?.pos[c.id]?.dy ?? 0;
      if (Math.abs(tox - c.ox) > 0.05 || Math.abs(toy - c.oy) > 0.05) {
        c.ox += (tox - c.ox) * kExp;
        c.oy += (toy - c.oy) * kExp;
        moving = true;
      } else if (c.ox !== tox || c.oy !== toy) {
        c.ox = tox;
        c.oy = toy;
        moving = true;
      }
    }
    for (const c of this.cards) {
      // put away: gather first, then fly to the pile on the left of the screen, tiny (the pile stays fixed on the screen)
      const stashed = !!stash && !!stash.homes[c.id];
      let stashTs: number | null = null;
      if (stash && pile && stashed) {
        if (now - stash.since < GATHER_MS) {
          c.tx = stash.gx;
          c.ty = stash.gy;
        } else {
          c.tx = pile.x;
          c.ty = pile.y;
          stashTs = PILE_SCALE / this.view.zoom;
          if (now - stash.since > GATHER_MS + 800) {
            c.x = c.tx;
            c.y = c.ty;
            c.s = stashTs;
          }
        }
      }
      const k = c.dragging ? kDrag : kSlow;
      const dx = c.tx - c.x;
      const dy = c.ty - c.y;
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        c.x += dx * k;
        c.y += dy * k;
        moving = true;
      } else if (dx !== 0 || dy !== 0) {
        c.x = c.tx;
        c.y = c.ty;
        moving = true;
      }
      const layer = c.preview ?? c.layer;
      const ts = stashTs ?? (layer === "bg" ? BG_SCALE : 1);
      // while the keyboard is up only the card being typed in stays visible
      const to = stashed ? 1 : this.typing && c.id !== this.activeId ? 0.05 : layer === "bg" ? BG_OPACITY : 1;
      if (Math.abs(ts - c.s) > 0.002 || Math.abs(to - c.o) > 0.002) {
        c.s += (ts - c.s) * kScale;
        c.o += (to - c.o) * kScale;
        moving = true;
      } else if (c.s !== ts || c.o !== to) {
        c.s = ts;
        c.o = to;
        moving = true;
      }
      const tst = stash && stashed ? Math.min(stash.rank[c.id] ?? 0, 5) : c.stack;
      if (Math.abs(tst - c.st) > 0.01) {
        c.st += (tst - c.st) * kStack;
        moving = true;
      } else if (c.st !== tst) {
        c.st = tst;
        moving = true;
      }
    }
    const before = this.toasts.length;
    this.toasts = this.toasts.filter((t) => t.until > now);
    if (before !== this.toasts.length) moving = true;
    if (moving) this.dirty = true;
  }
}
