import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card, Placement } from "../lib/engine";
import { textWidth } from "../lib/textWidth";
import {
  caretXY,
  cpToUnit,
  isRtlText,
  measureText,
  rangeRects,
  unitToCp,
  type Box,
  type CaretLayout,
} from "../lib/caret";
import { COLORS, MARK, isDark, mixHex, textColorFor } from "../lib/theme";
import { getLang, t } from "../lib/i18n";
import { BEHIND_OPACITY } from "../lib/engine";

/** where the text starts on the card: 20px side padding, 16px above and below (a card is as tall as one line of text needs, at the least) */
const TEXT_X = 20;
const TEXT_Y = 16;
const TEXT_BOTTOM = 16;

/**
 * A group's title: plain text, no line around it, starting exactly at the card's left edge. Its height and size are these numbers in
 * EVERY state it is in — the reading title, the title while it is being typed in, and the box a group gets when it has just been made.
 */
const TITLE_H = 22;
const TITLE_FS = 11.5;

/** soft shadows, in a few layers (one hard shadow looks dirty; several faint ones look like light): a card on its own, a card in a group
 *  (fainter), a card behind the front card of a deck (fainter still), and a card that is being carried */
const SHADOW = "0 1px 1px rgba(36,32,26,0.035), 0 2px 5px rgba(36,32,26,0.035), 0 8px 16px -4px rgba(36,32,26,0.05), 0 18px 32px -10px rgba(36,32,26,0.06)";
const SHADOW_DECK = "0 1px 1px rgba(36,32,26,0.025), 0 3px 8px -2px rgba(36,32,26,0.03), 0 10px 20px -8px rgba(36,32,26,0.035)";
const SHADOW_BEHIND = "0 1px 2px rgba(36,32,26,0.02), 0 4px 10px -4px rgba(36,32,26,0.022)";
const SHADOW_LIFT = "0 2px 3px rgba(36,32,26,0.04), 0 8px 16px -4px rgba(36,32,26,0.07), 0 22px 40px -10px rgba(36,32,26,0.11)";

interface Boxes {
  marks: Box[];
  sel: Box[];
}
const NO_BOXES: Boxes = { marks: [], sel: [] };

interface Props {
  card: Card;
  place: Placement;
  z: number;
  active: boolean;
  /** the card's stack is selected */
  selected: boolean;
  /** part of the multi-selection */
  picked: boolean;
  /** inside the selection frame that is being drawn right now */
  marked: boolean;
  /** during the "put below" gesture: the card the other hand hovers over (first) / the one the fist is on (second) */
  relating: "first" | "second" | null;
  /** the name of the group, shown above its top card (empty = no name) */
  groupName: string;
  /**
   * What the title is right now: `"tag"` = the reading title (a dark pill), `"hidden"` = nothing (a text box for it is showing
   * elsewhere on the screen), `"edit"` = the title itself is a text box where it sits, with its text selected.
   */
  titleMode?: "tag" | "hidden" | "edit";
  /** the colour of the title's line and letters (it sits on the board, not on a card: light on the dark board, dark on the light one) */
  titleInk?: string;
  /** the title can be clicked to rename the group (touch / mouse) */
  onRename?: () => void;
  /** the title's text box lost the focus (touch / mouse) */
  onRenameEnd?: () => void;
  /** the title's text changed (touch / mouse) */
  onTitle?: (text: string) => void;
  /**
   * The group is selected: the title rises off the card's edge to the line of the link button. `lift` = the gap (card px) between the
   * card's top edge and the tag's bottom edge, `reserve` = card px kept free at the tag's right (for the link button).
   * The tag itself — its size, its text, its border — is exactly the same as when it sits on the card.
   */
  titleLift?: { lift: number; reserve: number };
  /** number of cards in this card's stack (shown on the front card) */
  count: number;
  /** how far this card's group is open (0 = a closed deck … 1 = expanded in its frame) */
  openness?: number;
  /** the front card of an expanded group: how far its title sits above it (card px) — above the group's frame, not in it */
  titleUp?: number;
  /** the colour of the board behind the cards (a card behind the front card of a deck is faded towards it) */
  boardBg?: string;
  /** a phone / tablet: the device's own text selection is used, and every change of it is reported (see the Highlight button) */
  nativeSelect?: boolean;
  /** text cursor (character index) while this card is being typed in, otherwise -1 */
  caret: number;
  /** the selected characters [from, to) while this card is being typed in */
  sel: [number, number] | null;
  /** reports where every character sits, so a fingertip can be mapped to a text position */
  onLayout: (l: CaretLayout) => void;
  /** reports where the active line is (card pixels) so the card can be fed up like typewriter paper */
  onLine: (id: string, y: number) => void;
  onText: (id: string, text: string, caret: number) => void;
  /** the text box itself changed its selection (mouse / physical keyboard) */
  onSelect: (id: string, start: number, end: number) => void;
  /** a mouse selection was let go: Highlight / Copy / Cut / Paste can come up */
  onSelectEnd: (id: string, start: number, end: number) => void;
  /** reports how tall the card has to be for all of its text: the card is exactly that tall */
  onFit: (id: string, height: number) => void;
  /** a selected card takes the keyboard focus by itself (not on a phone: tap its text to type, so the keyboard does not cover the board) */
  autoFocus?: boolean;
  /** a phone's keyboard is up and another card is being typed in: this one is faded to 20% */
  dim?: boolean;
}

export default function CardView({
  card,
  place,
  z,
  active,
  selected,
  picked,
  marked,
  count,
  openness = 0,
  titleUp = 0,
  boardBg = "#ffffff",
  nativeSelect = false,
  relating,
  groupName,
  titleMode = "tag",
  titleInk = COLORS.umber,
  onRename,
  onRenameEnd,
  onTitle,
  titleLift,
  caret,
  sel,
  onLayout,
  onLine,
  onText,
  onSelect,
  onSelectEnd,
  onFit,
  autoFocus = true,
  dim = false,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  const prevText = useRef<string | null>(null);
  /** the text box only reports a selection that came from a real mouse / keyboard action just now */
  const userUntil = useRef(0);
  const [boxes, setBoxes] = useState<Boxes>(NO_BOXES);
  const boxKey = useRef("");
  /** bumps whenever a web font finishes loading: letters change width, so the text has to be measured again */
  const [fontTick, setFontTick] = useState(0);
  /** the text is taller than the card: where the scroll thumb is (px from the top of the text area, and its height), and whether more is below */
  const [sc, setSc] = useState<{ top: number; h: number; more: boolean } | null>(null);
  const measureScroll = () => {
    const el = ref.current;
    if (!el) return;
    const over = el.scrollHeight - el.clientHeight;
    if (over <= 3 || el.clientHeight < 40) {
      setSc((p) => (p ? null : p));
      return;
    }
    const track = el.clientHeight - 16;
    const h = Math.max(24, (track * el.clientHeight) / el.scrollHeight);
    const top = 8 + (track - h) * Math.min(1, Math.max(0, el.scrollTop / over));
    const more = el.scrollTop < over - 3;
    setSc((p) => (p && Math.abs(p.top - top) < 0.5 && Math.abs(p.h - h) < 0.5 && p.more === more ? p : { top, h, more }));
  };
  // (after every render: it only sets the state when the thumb has moved, so it settles at once)
  useLayoutEffect(() => {
    measureScroll();
  });

  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts) return;
    let live = true;
    const bump = () => {
      if (live) setFontTick((t) => t + 1);
    };
    void fonts.ready.then(bump);
    fonts.addEventListener?.("loadingdone", bump);
    return () => {
      live = false;
      fonts.removeEventListener?.("loadingdone", bump);
    };
  }, []);

  // A selected card is typed into with the device's own keyboard too: its text box takes the focus. (A card that has
  // only just been made is invisible for a moment and cannot take the focus yet, so this also runs once it shows.)
  const shown = card.o >= 0.01;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (active) {
      if (!autoFocus || !shown || document.activeElement === el) return;
      el.focus({ preventScroll: true });
      const n = el.value.length;
      el.setSelectionRange(n, n);
    } else if (document.activeElement === el) {
      el.blur();
    }
  }, [active, shown, autoFocus]);

  // Persian / Arabic text is set in Estedad and flows right to left
  const fa = /[\u0600-\u06FF]/.test(card.text);
  const rtl = isRtlText(card.text);
  const dark = isDark(card.color);
  const ink = textColorFor(card.color);
  const accent = dark ? COLORS.gold : COLORS.clay;
  // the group's title is written in Estedad when it is Persian / Arabic, like the text of the card
  const titleFa = /[\u0600-\u06FF]/.test(groupName);
  // a card behind the front card of a deck keeps its text exactly as it is (size, place) — only fainter; an open group shows every card in full
  const behind = Math.min(1, Math.max(0, card.st)) * (1 - Math.min(1, openness));
  const vis = 1 - (1 - BEHIND_OPACITY) * behind;
  // (the whole card — not only its text — is fainter; its colour is mixed with the board's rather than made see-through, so that the cards do not show through each other)
  const bodyColor = behind > 0.002 ? mixHex(card.color, boardBg, (1 - BEHIND_OPACITY) * behind) : card.color;
  const shadow = card.dragging ? SHADOW_LIFT : card.groupId ? (behind > 0.5 ? SHADOW_BEHIND : SHADOW_DECK) : SHADOW;
  const highlighted = picked || marked;
  // (the cards keep their own typeface whatever language the interface is in: the Farsi interface is set in Estedad, the card text is not)
  // (an empty card shows "type..." in the language of the interface: in Farsi it is set in Estedad and reads from the right)
  const faUi = getLang() === "fa";
  const fontFamily = fa || (!card.text && faUi) ? '"Estedad", "Inter", ui-sans-serif, sans-serif' : '"Inter", ui-sans-serif, system-ui, sans-serif';
  const selA = sel ? sel[0] : -1;
  const selB = sel ? sel[1] : -1;

  // The card is exactly as tall as its text: header + text + bottom padding (the twin has the width of the text box)
  useLayoutEffect(() => {
    const m = mirrorRef.current;
    if (!m) return;
    onFit(card.id, Math.ceil(TEXT_Y + m.offsetHeight + TEXT_BOTTOM));
  }, [card.id, card.text, card.fontSize, card.w, fa, fontTick, onFit]);

  // Lay the text out on an invisible twin of the text box, then (1) keep the cursor line in view, (2) tell the
  // engine where every character is, (3) draw the cursor, (4) keep the real textarea's selection in step,
  // (5) paint highlights and the selection.
  useLayoutEffect(() => {
    const m = mirrorRef.current;
    const ta = ref.current;
    const cEl = caretRef.current;
    if (!m || !ta) {
      if (cEl) cEl.style.display = "none";
      prevText.current = null;
      if (boxKey.current !== "") {
        boxKey.current = "";
        setBoxes(NO_BOXES);
      }
      return;
    }
    const meas = measureText(m, card.text, TEXT_X, TEXT_Y, rtl);
    let st = ta.scrollTop;
    if (active) {
      const idx = Math.min(Math.max(caret, 0), meas.x.length - 1);
      const visible = card.h - TEXT_Y - TEXT_BOTTOM;
      const top = meas.y[idx] - TEXT_Y;
      const bottom = top + meas.h[idx];
      if (bottom > st + visible) st = bottom - visible;
      if (top < st) st = top;
      if (Math.abs(st - ta.scrollTop) > 0.5) ta.scrollTop = Math.max(0, st);
      st = ta.scrollTop;
      const layout: CaretLayout = { id: card.id, rtl, x: meas.x, y: meas.y.map((v) => v - st), w: meas.w, h: meas.h, brk: meas.brk };
      onLayout(layout);

      const xy = caretXY(layout, idx);
      if (cEl && xy) {
        cEl.style.display = "block";
        cEl.style.left = `${xy.x - 1.25}px`;
        cEl.style.top = `${xy.y}px`;
        cEl.style.height = `${xy.h}px`;
      }
      const u0 = cpToUnit(card.text, selA >= 0 ? selA : idx);
      const u1 = cpToUnit(card.text, selB >= 0 ? selB : idx);
      if (ta.selectionStart !== u0 || ta.selectionEnd !== u1) {
        ta.setSelectionRange(u0, u1);
        if (Math.abs(ta.scrollTop - st) > 0.5) ta.scrollTop = st; // moving the selection must not move the text
      }
      // typewriter feed: only when the text changed, never while the cursor is merely being moved around
      if (prevText.current !== card.text) {
        prevText.current = card.text;
        if (xy) onLine(card.id, xy.y + xy.h / 2);
      }
    } else {
      if (cEl) cEl.style.display = "none";
      prevText.current = null;
    }
    // highlighter marks (always) and the selection (while typing)
    const lay = { x: meas.x, y: meas.y.map((v) => v - st), w: meas.w, h: meas.h };
    const next: Boxes = {
      marks: card.marks.flatMap(([a, b]) => rangeRects(lay, a, b)),
      sel: active && selA >= 0 ? rangeRects(lay, selA, selB) : [],
    };
    const key = JSON.stringify(next, (_k, v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v));
    if (key !== boxKey.current) {
      boxKey.current = key;
      setBoxes(next);
    }
  }, [active, card.text, card.fontSize, card.w, card.h, card.id, card.marks, caret, selA, selB, rtl, fa, fontTick, onLayout, onLine]);

  const touchInput = () => {
    userUntil.current = performance.now() + 400;
  };

  // A phone / tablet: its own selection handles move the selection without any touch event on the text box, so every change is reported
  useEffect(() => {
    if (!nativeSelect || !active) return;
    const el = ref.current;
    if (!el) return;
    const report = () => {
      if (document.activeElement !== el) return;
      onSelect(card.id, unitToCp(card.text, el.selectionStart), unitToCp(card.text, el.selectionEnd));
    };
    document.addEventListener("selectionchange", report);
    return () => document.removeEventListener("selectionchange", report);
  }, [nativeSelect, active, card.id, card.text, onSelect]);

  return (
    <div
      data-card={card.id}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: card.w,
        height: card.h,
        zIndex: z,
        opacity: card.o,
        visibility: card.o < 0.01 ? "hidden" : "visible",
        transformOrigin: "50% 50%",
        transform: `translate3d(${place.cx - card.w / 2}px, ${place.cy - card.h / 2}px, 0) rotate(${place.rot}rad) scale(${place.s})`,
        willChange: "transform, opacity",
      }}
    >
      {/* (everything of the card is in here, so that the whole card can be faded as one) */}
      <div style={{ position: "absolute", inset: 0, opacity: dim ? 0.2 : 1 }}>
      <div
        className="relative flex h-full w-full flex-col overflow-hidden"
        style={{
          background: bodyColor,
          color: ink,
          borderRadius: 20,
          boxShadow: shadow,
          outline: active
            ? `2.5px solid ${accent}`
            : selected
              ? `2.5px dashed ${accent}`
              : relating === "first"
                ? `3px solid ${COLORS.umber}`
                : relating === "second"
                  ? `3px dashed ${COLORS.umber}`
                  : picked
                ? `3px solid ${COLORS.umber}`
                : marked
                  ? `3px dashed ${COLORS.umber}`
                  : "none",
          outlineOffset: 3,
          transition: "outline-color .2s",
        }}
      >
        {/* highlighter marks and the text selection, painted behind the text */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden"
          style={{ top: 0, opacity: vis }}
        >
          {boxes.marks.map((b, i) => (
            <div
              key={`m${i}`}
              style={{
                position: "absolute",
                left: b.x - 2,
                top: b.y - 1,
                width: b.w + 4,
                height: b.h + 2,
                borderRadius: 4,
                background: MARK,
              }}
            />
          ))}
          {boxes.sel.map((b, i) => (
            <div
              key={`s${i}`}
              style={{
                position: "absolute",
                left: b.x - 1,
                top: b.y - 1,
                width: b.w + 2,
                height: b.h + 2,
                borderRadius: 3,
                background: dark ? "rgba(227,209,165,0.42)" : "rgba(71,68,64,0.3)",
              }}
            />
          ))}
        </div>

        <textarea
          ref={ref}
          value={card.text}
          readOnly={!active}
          tabIndex={-1}
          spellCheck={false}
          dir={card.text ? "auto" : faUi ? "rtl" : "ltr"}
          placeholder={t("type...")}
          onChange={(e) => onText(card.id, e.target.value, unitToCp(e.target.value, e.target.selectionStart))}
          onKeyDown={touchInput}
          onKeyUp={touchInput}
          onMouseDown={touchInput}
          onPointerUp={(e) => {
            touchInput();
            if (!active) return;
            const el = e.currentTarget;
            onSelectEnd(card.id, unitToCp(card.text, el.selectionStart), unitToCp(card.text, el.selectionEnd));
          }}
          onScroll={measureScroll}
          onTouchStart={touchInput}
          onTouchEnd={touchInput}
          onMouseMove={(e) => {
            if (e.buttons) touchInput();
          }}
          onSelect={(e) => {
            // the engine drives the selection (hands, dictation): only a real mouse / key action reports back
            if (!active || performance.now() > userUntil.current) return;
            const el = e.currentTarget;
            onSelect(card.id, unitToCp(card.text, el.selectionStart), unitToCp(card.text, el.selectionEnd));
          }}
          className="card-text block w-full flex-1 resize-none bg-transparent outline-none"
          style={{
            padding: `${TEXT_Y}px ${TEXT_X}px ${TEXT_BOTTOM}px`,
            fontSize: card.fontSize,
            lineHeight: fa ? 1.6 : 1.35,
            color: ink,
            // the cursor is drawn by the card itself (it can be moved by a fingertip), so the native one hides
            caretColor: active ? "transparent" : ink,
            pointerEvents: active ? "auto" : "none",
            opacity: vis,
            fontFamily,
            fontFeatureSettings: '"cv11", "ss01"',
          }}
        />

        {/* the text is longer than the card: a slim thumb at the right edge shows where you are in it, and a soft fade says there is more below */}
        {sc && (
          <>
            {sc.more && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0"
                style={{ height: 30, background: `linear-gradient(to top, ${bodyColor} 15%, transparent)`, opacity: vis }}
              />
            )}
            <div
              aria-hidden
              className="pointer-events-none absolute rounded-full"
              style={{ right: 5, top: sc.top, width: 3.5, height: sc.h, background: ink, opacity: vis * (active ? 0.5 : 0.34) }}
            />
          </>
        )}

        {/* the text cursor */}
        <div
          ref={caretRef}
          aria-hidden
          className="caret-blink pointer-events-none absolute"
          style={{ display: "none", width: 2.5, borderRadius: 2, background: ink, opacity: vis }}
        />

      </div>

      {/* invisible twin of the text box: measures where every character is, and how tall the text is */}
      <div
        ref={mirrorRef}
        aria-hidden
        dir="auto"
        style={{
          position: "absolute",
          left: TEXT_X,
          top: TEXT_Y,
          width: card.w - TEXT_X * 2,
          visibility: "hidden",
          pointerEvents: "none",
          whiteSpace: "pre-wrap",
          overflowWrap: "break-word",
          fontSize: card.fontSize,
          lineHeight: fa ? 1.6 : 1.35,
          fontFamily,
          fontFeatureSettings: '"cv11", "ss01"',
        }}
      >
        {card.text + "\u200b"}
      </div>

      {/* the group's title, sitting on the top edge of its front card: a see-through pill with a thin line. It looks exactly the same
          (size, line, roundness) whether the deck is selected or not, and while it is typed in (titleMode "edit": the title itself
          becomes the text box, its text selected). */}
      {(groupName || titleMode === "edit") && titleMode !== "hidden" && (() => {
        const reserve = titleLift ? titleLift.reserve : 0;
        // one width rule for the reading title and the text box, so that they are the same size: the words, the room around them, the line
        const width = Math.min(Math.max(24, Math.ceil(textWidth(groupName, TITLE_FS, titleFa)) + 4), card.w - reserve);
        const box: React.CSSProperties = {
          boxSizing: "border-box",
          width,
          height: TITLE_H,
          padding: 0,
          border: 0,
          borderRadius: 4,
          background: "transparent",
          color: titleInk,
          fontSize: TITLE_FS,
          fontWeight: 600,
          lineHeight: `${TITLE_H}px`,
          textAlign: "start",
          fontFamily: titleFa ? '"Estedad", "Inter", sans-serif' : undefined,
        };
        return (
          <div
            className={`absolute left-0 flex ${onRename ? "" : "pointer-events-none"}`}
            style={{ bottom: "100%", left: -titleUp, marginBottom: titleLift ? titleLift.lift : 7 + titleUp, maxWidth: `calc(100% - ${reserve}px + ${titleUp}px)` }}
          >
            {/* (it glides up when the group gets selected: the keyframes start from where the title was) */}
            <span
              className={titleLift ? "title-rise flex min-w-0" : "flex min-w-0"}
              style={titleLift ? ({ ["--rise-d" as string]: `${titleLift.lift - 7 - titleUp}px` } as React.CSSProperties) : undefined}
            >
              {titleMode === "edit" ? (
                <input
                  data-ui
                  dir="auto"
                  autoFocus
                  aria-label={t("Group name")}
                  spellCheck={false}
                  maxLength={40}
                  value={groupName}
                  onChange={(e) => onTitle?.(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => onRenameEnd?.()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                    e.stopPropagation();
                  }}
                  className="outline-none"
                  // (no line around it: a soft halo shows that it is a text box, without moving the text off the card's edge)
                  style={{ ...box, caretColor: titleInk, boxShadow: `0 0 0 4px ${titleInk}1f` }}
                />
              ) : onRename ? (
                <button
                  type="button"
                  data-ui
                  aria-label={`${groupName} — rename this group`}
                  title={t("Click to rename")}
                  onClick={(e) => { e.stopPropagation(); onRename(); }}
                  onMouseDown={(e) => e.preventDefault()}
                  className="block cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap"
                  style={box}
                >
                  {groupName}
                </button>
              ) : (
                <span className="block overflow-hidden text-ellipsis whitespace-nowrap" style={box}>
                  {groupName}
                </span>
              )}
            </span>
          </div>
        );
      })()}

      {/* how many cards the deck holds: a small badge on the corner of the front card (not when the group is open: all of them show) */}
      {count > 1 && openness < 0.5 && (
        <div
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center rounded-full text-[10px] font-bold leading-none"
          style={{ right: -7, top: -7, minWidth: 20, height: 20, padding: "0 5px", background: ink, color: card.color, boxShadow: "0 0 0 2.5px #ffffff", opacity: vis, fontFamily: getLang() === "fa" ? '"Estedad", "Inter", sans-serif' : undefined }}
        >
          {t("{n}", { n: count })}
        </div>
      )}

      {/* multi-selection tick */}
      {highlighted && (
        <div
          className="absolute flex items-center justify-center rounded-full"
          style={{
            left: -9,
            top: -9,
            width: 24,
            height: 24,
            background: COLORS.umber,
            color: COLORS.card,
            boxShadow: "0 0 0 3px #ffffff",
            opacity: marked && !picked ? 0.7 : 1,
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
      )}
      </div>
    </div>
  );
}
