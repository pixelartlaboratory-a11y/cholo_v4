import { useEffect, useState, type ReactNode } from "react";
import type { Engine } from "../lib/engine";
import { COLORS } from "../lib/theme";
import { t, toggleLang, useLang } from "../lib/i18n";
import { metrics, safe, useCompact } from "../lib/ui";

interface Props {
  engine: Engine;
  phase: "intro" | "loading" | "running" | "mouse" | "touch";
  diag: boolean;
  onDiag: () => void;
  onGuide: () => void;
  /** the "about" page: the .md files, privacy, where the idea comes from */
  onAbout: () => void;
  /** put this board's .md file on the device (the round download button under the menu) */
  onSave: () => void;
  /** the name of the .md file this board is linked to (it is updated as the board changes), or null */
  file?: string | null;
  /** the sound effects are on / the switch for them */
  sound: boolean;
  onSound: () => void;
  onChange: () => void;
}

const svg = (children: ReactNode, w = 20) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

/** one button of the drop-down */
interface Item {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** a switch that is on */
  on?: boolean;
  toggle?: boolean;
  disabled?: boolean;
}

/**
 * Three circular buttons in a column at the top right: the menu, and under it dark mode (a moon) and download (the board as a .md
 * file). The menu drops down, in the place of the two under it, as ONE horizontal row of separate round buttons with minimal
 * icons — tidy up, put away, sound, the guide, the language and "about". With the camera the row also has voice, the on-screen
 * keyboard and the diagnostics; in the touch / mouse mode those camera settings are left out (there is a microphone button on the
 * board instead). The zoom buttons live at the bottom right of the page (see ZoomControls), the walkthrough is started from the
 * guide, and the way back to the main menu is the "cholo" at the top left of the board.
 */
export default function ControlMenu({ engine, phase, diag, onDiag, onGuide, onAbout, onSave, file, sound, onSound, onChange }: Props) {
  const lang = useLang();
  const fa = lang === "fa";
  const u = metrics(useCompact());
  const sa = safe(u.edge);
  const [open, setOpen] = useState(false);
  const dark = engine.dark;
  const pointer = phase === "mouse" || phase === "touch";
  const ink = dark ? COLORS.card : COLORS.umber;
  const panel = dark ? "#26262a" : "#ffffff";
  const edge = dark ? COLORS.card : COLORS.umber;

  // Esc closes the menu first (the board's own Esc, which lets go of the selection, must not run as well)
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [open]);

  const run = (fn: () => void, keepOpen = false) => () => {
    fn();
    onChange();
    if (!keepOpen) setOpen(false);
  };

  const hands = engine.tracks.length;
  const noCards = engine.cards.length === 0;
  const ic = u.btn < 40 ? 16 : 18;

  const items: Item[] = [
    {
      key: "tidy",
      label: t("Tidy up"),
      icon: svg(<><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>, ic),
      onClick: run(() => engine.arrangeAll()),
      disabled: engine.typing || noCards,
    },
    {
      key: "away",
      label: t("Put all cards away"),
      icon: svg(<><rect x="3.5" y="9" width="10" height="11" rx="2" /><path d="M8 5.5h9a2.5 2.5 0 0 1 2.5 2.5v9" /></>, ic),
      onClick: run(() => engine.hideAll()),
      disabled: noCards || engine.stashed,
    },
    {
      key: "sound",
      label: t("Sound effects"),
      icon: svg(sound ? <><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></> : <><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>, ic),
      onClick: run(onSound, true),
      toggle: true,
      on: sound,
    },
    ...(!pointer
      ? ([
          { key: "voice", label: t("Voice"), icon: svg(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>, ic), onClick: run(() => engine.toggleVoice()), toggle: true, on: engine.voiceOn },
          { key: "kb", label: t("Keyboard"), icon: svg(<><rect x="3" y="6.5" width="18" height="11" rx="2.5" /><path d="M7 10.5h.01M11 10.5h.01M15 10.5h.01M7 14h10" /></>, ic), onClick: run(() => engine.toggleKeyboard()), toggle: true, on: engine.kbOpen },
          { key: "diag", label: t("Diagnostics"), icon: svg(<path d="M3 13h4l2-6 4 12 2-6h6" />, ic), onClick: run(onDiag, true), toggle: true, on: diag },
        ] as Item[])
      : []),
    { key: "guide", label: t("Guide"), icon: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 2M12 17h.01" /></>, ic), onClick: run(onGuide) },
  ];
  // (the language: it shows the one it switches to, as the button of the main menu does — in a thin, small hand)
  const langBtn: Item = {
    key: "lang",
    label: fa ? t("Switch to English") : t("Switch to Farsi"),
    icon: (
      <span
        dir="ltr"
        className="leading-none"
        style={fa ? { fontSize: 10, fontWeight: 500, fontFamily: "Inter, sans-serif" } : { fontSize: 12, fontWeight: 300, fontFamily: "Estedad, Inter, sans-serif" }}
      >
        {fa ? "EN" : "فا"}
      </span>
    ),
    onClick: run(toggleLang, true),
  };
  const about: Item = { key: "about", label: t("About"), icon: svg(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5.2M12 7.9h.01" /></>, ic), onClick: run(onAbout) };
  const all = [...items, langBtn, about];

  /** a round button of the drop-down: the same circle as the three at the top, a little smaller */
  const dropBtn = (it: Item, i: number) => {
    const lit = !!it.on;
    return (
      <button
        key={it.key}
        type="button"
        role="menuitem"
        aria-label={it.label}
        title={it.label}
        aria-pressed={it.toggle ? lit : undefined}
        disabled={it.disabled}
        onClick={it.onClick}
        className="drop-in flex shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 disabled:opacity-35"
        style={{
          width: u.drop,
          height: u.drop,
          animationDelay: `${i * 16}ms`,
          background: lit ? (dark ? COLORS.card : COLORS.umber) : panel,
          color: lit ? (dark ? COLORS.ink : COLORS.card) : ink,
          border: `1.5px solid ${edge}`,
          boxShadow: "0 8px 18px -10px rgba(71,68,64,0.5)",
        }}
      >
        {it.icon}
      </button>
    );
  };

  /** the round buttons under the menu button: the same circle as the menu button */
  const round = (key: string, label: string, icon: ReactNode, onClick: () => void, on = false) => (
    <button
      key={key}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={key === "dark" ? on : undefined}
      onClick={onClick}
      className="relative flex shrink-0 items-center justify-center rounded-full transition-[transform,opacity] active:scale-95"
      style={{
        width: u.btn,
        height: u.btn,
        // (while the menu is open, its row of buttons takes the place of these two)
        opacity: open ? 0 : 1,
        pointerEvents: open ? "none" : "auto",
        background: on ? (dark ? COLORS.card : COLORS.umber) : panel,
        color: on ? (dark ? COLORS.ink : COLORS.card) : ink,
        border: `1.5px solid ${edge}`,
      }}
    >
      {icon}
    </button>
  );

  const big = u.btn < 40 ? 18 : 20;

  return (
    <>
      {open && <div data-ui className="fixed inset-0 z-[49]" onPointerDown={(e) => { e.stopPropagation(); setOpen(false); }} />}
      <div data-ui className="fixed z-50 flex flex-col items-center" style={{ right: sa.right, top: sa.top, gap: u.gap }}>
        <div className="relative">
          <button
            type="button"
            aria-label={t("Menu")}
            title={t("Menu")}
            aria-haspopup="true"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="relative flex items-center justify-center rounded-full transition-transform active:scale-95"
            style={{
              width: u.btn,
              height: u.btn,
              background: open ? (dark ? COLORS.card : COLORS.umber) : panel,
              color: open ? (dark ? COLORS.ink : COLORS.card) : ink,
              border: `1.5px solid ${edge}`,
            }}
          >
            {open ? svg(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />, big) : svg(<path d="M4 7h16M4 12h16M4 17h16" />, big)}
            {phase === "running" && (
              <span
                aria-hidden
                className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full"
                style={{ background: hands ? COLORS.clay : COLORS.sand, border: `2px solid ${panel}` }}
              />
            )}
          </button>

          {open && (
            // (the icons are laid out left to right whatever the language reads)
            <div role="menu" dir="ltr" className="absolute right-0 flex w-max flex-col items-end" style={{ top: u.btn + u.gap, maxWidth: `calc(100vw - ${2 * u.edge}px)` }}>
              <div className="flex flex-wrap justify-end" style={{ gap: Math.max(5, u.gap - 1) }}>{all.map(dropBtn)}</div>
            </div>
          )}
        </div>

        {/* dark mode: a moon (it stays pressed while the board is dark) */}
        {round("dark", dark ? t("Light mode") : t("Dark mode"), svg(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />, big), () => { engine.toggleDark(); onChange(); }, dark)}
        {/* download: the board as a .md file */}
        {round("save", file ? t("Save to {file}", { file }) : t("Download board as .md file"), svg(<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />, big), () => { onSave(); onChange(); })}
      </div>
    </>
  );
}
