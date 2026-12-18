import { useState } from "react";
import type { BoardMeta } from "../lib/boards";
import { dirOf, t, toggleLang, useLang } from "../lib/i18n";
import { useCompact } from "../lib/ui";

interface Props {
  loading: boolean;
  status: string;
  error: string | null;
  /** an empty board, with touch and mouse */
  onNew: () => void;
  /** a saved board, with touch and mouse */
  onLoad: (id: string) => void;
  /** the hand-tracking camera mode (computers only) */
  onTry: () => void;
  boards: () => BoardMeta[];
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /** choose a .md file and open it as a board: resolves to a message when it could not be opened, null when it was (or nothing was chosen) */
  onOpenFile: () => Promise<string | null>;
  /** put a saved board's .md file on the device: resolves to a message that says what happened */
  onExport: (id: string) => Promise<string | null>;
}

const ico = (children: React.ReactNode) => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

const when = (ts: number, fa: boolean) => {
  const d = new Date(ts);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  const loc = fa ? "fa-IR-u-nu-arabext" : undefined;
  return same ? d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(loc, { day: "numeric", month: "short" });
};

/** The main menu: the name, a new board, the saved boards, and (on a computer) the hand-tracking camera. */
export default function StartScreen({ loading, status, error, onNew, onLoad, onTry, boards, onRename, onRemove, onOpenFile, onExport }: Props) {
  // a phone or tablet has no use for the camera mode: it is for a computer
  const phone = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const lang = useLang();
  const fa = lang === "fa";
  const compact = useCompact();
  /** the name every new board starts with is shown in the language of the interface (it is stored as "Untitled") */
  const shown = (name: string) => (name === "Untitled" ? t("Untitled") : name);
  const [view, setView] = useState<"main" | "boards">("main");
  const [list, setList] = useState<BoardMeta[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  /** what happened to the last file that was opened / saved */
  const [note, setNote] = useState<string | null>(null);

  const openBoards = () => {
    setList(boards());
    setEditing(null);
    setAsking(null);
    setNote(null);
    setView("boards");
  };
  const refresh = () => setList(boards());

  const big = `flex w-full items-center justify-center gap-2.5 rounded-full font-semibold transition disabled:opacity-50 ${compact ? "h-10 px-4 text-[13px]" : "h-12 px-6 text-[14px]"}`;
  const filled = `${big} bg-umber text-card hover:bg-ink`;
  const outline = `${big} border border-sand text-umber hover:bg-white/50`;

  return (
    <div data-ui dir={dirOf(lang)} className="menu-backdrop fixed inset-0 z-[60] bg-white/80 backdrop-blur-md">
      <div
        className="absolute inset-0 flex overflow-y-auto"
        style={{
          paddingTop: `max(${compact ? 12 : 24}px, env(safe-area-inset-top))`,
          paddingBottom: `max(${compact ? 12 : 24}px, env(safe-area-inset-bottom))`,
          paddingLeft: `max(${compact ? 12 : 24}px, env(safe-area-inset-left))`,
          paddingRight: `max(${compact ? 12 : 24}px, env(safe-area-inset-right))`,
        }}
      >
        {/* the card with the language button above its left edge and one sentence under it: they are centred together */}
        <div
          className="m-auto flex w-full max-w-[360px] shrink-0 flex-col"
          style={{ width: `min(${compact ? 316 : 360}px, 100%, max(220px, calc((100dvh - ${compact ? 150 : 200}px) * 0.766)))` }}
        >
          {/* the language: a small, quiet round button above the frame's left side (always the left, whatever the language reads).
              It shows the language it switches to. */}
          <div dir="ltr" className={`flex justify-start px-1 ${compact ? "mb-2" : "mb-3"}`}>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={fa ? t("Switch to English") : t("Switch to Farsi")}
              title={fa ? t("Switch to English") : t("Switch to Farsi")}
              className={`flex items-center justify-center rounded-full border border-umber/60 bg-white/60 text-umber opacity-50 transition hover:opacity-100 focus-visible:opacity-100 active:scale-95 ${compact ? "h-7 w-7" : "h-8 w-8"}`}
            >
              <span
                className="leading-none"
                style={fa ? { fontSize: 9.5, fontWeight: 500, letterSpacing: "0.02em", fontFamily: "Inter, sans-serif" } : { fontSize: 11, fontWeight: 300, fontFamily: "Estedad, Inter, sans-serif" }}
              >
                {fa ? "EN" : "فا"}
              </span>
            </button>
          </div>

      <div
        // (the frame has the same proportions on every screen — 360 × 470 — a phone just gets it a little narrower)
        className={`menu-panel rise flex aspect-[360/470] w-full shrink-0 flex-col items-center text-center ${compact ? "p-5" : "p-7 sm:p-9"}`}
        style={{
          borderRadius: 30,
          background: "#d8d5cc",
          boxShadow: "0 2px 4px rgba(71,68,64,0.18), 0 40px 80px -30px rgba(71,68,64,0.55)",
        }}
      >
        {/* the name and the slogan: one block, as wide as the frame's room, with both lines centred on the frame's own middle */}
        <div className="w-full text-center">
          <div dir="ltr" className={`font-semibold tracking-tight text-ink ${compact ? "text-[22px]" : "text-[26px]"}`}>cholo</div>
          <div className={`mt-1 text-umber ${compact ? "text-[12px]" : "text-[13px]"}`}>{t("watch your thoughts")}</div>
        </div>

        {error && <div className="mt-5 w-full rounded-2xl bg-umber px-4 py-3 text-start text-[12.5px] leading-[1.45] text-card">{t(error)}</div>}

        {view === "main" ? (
          <>
            {/* on a computer the two buttons sit under the title and the Airboard button at the bottom; on a phone, which has no
                Airboard button, the two buttons sit in the middle of the room that is left, with a good distance from the title */}
            <div className={`flex w-full flex-col items-center ${phone ? (compact ? "flex-1 justify-center pb-6 pt-8" : "flex-1 justify-center pb-10 pt-16") : compact ? "mt-8" : "mt-12"}`}>
              <button onClick={onNew} disabled={loading} className={filled}>
                {t("New board")}
              </button>
              <button onClick={openBoards} disabled={loading} className={`mt-3 ${outline}`}>
                {t("Load boards")}
              </button>
            </div>
            {/* The camera mode (computers only): a button like the others, at the bottom of the frame, floating very gently */}
            {!phone && (
              <>
                <div className="min-h-10 flex-1" />
                <button
                  onClick={onTry}
                  disabled={loading}
                  aria-label={t("Airboard — control the board with your hands")}
                  className="airboard-float flex min-h-12 w-full items-center justify-center rounded-full border border-sand px-3 py-2 text-center text-[11px] font-medium leading-snug text-umber transition-colors hover:bg-white/50 disabled:opacity-60"
                >
                  {loading ? (
                    <span className="flex items-center gap-2.5">
                      <span className="spinner" />
                      {status || t("Starting…")}
                    </span>
                  ) : (
                    t("Airboard - Control the board with your hands.")
                  )}
                </button>
              </>
            )}
          </>
        ) : (
          <div className="mt-9 w-full text-start">
            <div className="mb-2 flex items-center gap-2">
              <button onClick={() => setView("main")} aria-label={t("Back")} className="flex h-8 w-8 items-center justify-center rounded-full text-umber hover:bg-white/50 rtl:rotate-180">
                {ico(<path d="M15 5l-7 7 7 7" />)}
              </button>
              <div className="text-[14px] font-semibold text-ink">{t("Boards")}</div>
            </div>
            {/* a board lives on this device as a .md file: this opens one (a file saved earlier, or any Markdown note) */}
            <button
              onClick={() => {
                setNote(null);
                void onOpenFile().then((msg) => setNote(msg));
              }}
              className="mb-2 flex h-10 w-full items-center justify-center rounded-full border border-sand text-[12.5px] font-semibold text-umber transition hover:bg-white/50"
            >
              {t("Open a .md file")}
            </button>
            {note && <div className="mb-2 px-2 text-[11.5px] leading-snug text-umber">{t(note)}</div>}
            <div className="max-h-[44vh] overflow-y-auto rounded-2xl bg-white/60">
              {list.length === 0 && <div className="px-4 py-5 text-center text-[12.5px] text-umber">{t("No saved boards yet.")}</div>}
              {list.map((b, i) => (
                <div key={b.id} className="flex items-center gap-1 px-2 py-1.5" style={{ borderTop: i ? "1px solid rgba(71,68,64,0.1)" : "none" }}>
                  {editing === b.id ? (
                    <input
                      autoFocus
                      value={draft}
                      maxLength={40}
                      onChange={(e) => setDraft(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => {
                        onRename(b.id, draft);
                        setEditing(null);
                        refresh();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                        if (e.key === "Escape") setEditing(null);
                      }}
                      className="mx-2 h-9 min-w-0 flex-1 rounded-full border border-umber bg-transparent px-3 text-[13px] font-semibold text-ink outline-none"
                    />
                  ) : asking === b.id ? (
                    <>
                      <div className="min-w-0 flex-1 truncate px-3 text-[12.5px] font-semibold text-ink">{t("Delete “{name}”?", { name: shown(b.name) })}</div>
                      <button
                        aria-label={t("Delete")}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-umber text-card"
                        onClick={() => {
                          onRemove(b.id);
                          setAsking(null);
                          refresh();
                        }}
                      >
                        {ico(<path d="M5 12.5l4.5 4.5L19 7.5" />)}
                      </button>
                      <button aria-label={t("Keep")} className="flex h-8 w-8 items-center justify-center rounded-full text-umber hover:bg-white/60" onClick={() => setAsking(null)}>
                        {ico(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />)}
                      </button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => onLoad(b.id)} className="min-w-0 flex-1 rounded-xl px-3 py-1.5 text-start hover:bg-white/60">
                        <div className="truncate text-[13px] font-semibold text-ink">{shown(b.name)}</div>
                        <div className="text-[11px] text-umber">
                          {b.cards === 1 ? t("1 card") : t("{n} cards", { n: b.cards })} · {when(b.updated, fa)}
                        </div>
                      </button>
                      <button
                        aria-label={t("Save as .md file")}
                        title={t("Save as .md file")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-umber hover:bg-white/60"
                        onClick={() => {
                          setNote(null);
                          void onExport(b.id).then((msg) => setNote(msg));
                        }}
                      >
                        {ico(<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />)}
                      </button>
                      <button
                        aria-label={t("Rename")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-umber hover:bg-white/60"
                        onClick={() => {
                          setDraft(b.name);
                          setEditing(b.id);
                        }}
                      >
                        {ico(<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />)}
                      </button>
                      <button aria-label="Delete" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-umber hover:bg-white/60" onClick={() => setAsking(b.id)}>
                        {ico(<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" />)}
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

          {/* the whole idea, in one quiet sentence */}
          <p className={`mx-auto max-w-[320px] px-2 text-center leading-[1.6] text-umber opacity-55 ${compact ? "mt-3 text-[10.5px]" : "mt-5 text-[11px]"}`}>{t("Your boards are plain Markdown files that live on your device — no account, no cloud, no platform between you and your thoughts, inspired by Obsidian.")}</p>
        </div>
      </div>
    </div>
  );
}
