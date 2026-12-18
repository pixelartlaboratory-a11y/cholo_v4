export const COLORS = {
  white: "#FFFFFF",
  card: "#D8D5CC",
  ink: "#171719",
  sand: "#A99A86",
  clay: "#756052",
  umber: "#474440",
  gold: "#E3D1A5",
} as const;

/** The colours a card can be given (the first is the normal card colour). */
export const CARD_COLORS: string[] = [COLORS.card, "#F3F0E8", COLORS.gold, COLORS.sand, COLORS.clay, COLORS.umber];

const DARK = new Set<string>([COLORS.clay, COLORS.umber]);

export function isDark(color: string): boolean {
  return DARK.has(color);
}

/** a colour between two #rrggbb colours: t = 0 is `a`, t = 1 is `b` */
export function mixHex(a: string, b: string, t: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = rgb(a);
  const y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** Dark cards use the normal card colour for text. */
export function textColorFor(color: string): string {
  return isDark(color) ? COLORS.card : COLORS.ink;
}

export const CARD_W = 210;
export const CARD_H = 300;
/** the shortest a card gets: room for one line of text (a card is as tall as its text, and never shorter than this) */
export const MIN_H = 56;
export const MAX_H = 760;
export const BG_SCALE = 0.5;
export const BG_OPACITY = 0.8;
export const MIN_FONT = 11;
export const MAX_FONT = 44;
export const DEFAULT_FONT = 17;

/**
 * The highlighter pen. Its colour is the yellow that cards used to turn when they were linked (the gold, hue 43°),
 * at full strength, and it is always drawn at exactly 10% opacity. (The pale gold of the old card colour itself
 * would be invisible at 10% on a grey card; the same hue at full saturation gives a soft but readable tint.)
 */
export const MARK_RGB = "255, 183, 0";
export const MARK_OPACITY = 0.1;
export const MARK = `rgba(${MARK_RGB}, ${MARK_OPACITY})`;
