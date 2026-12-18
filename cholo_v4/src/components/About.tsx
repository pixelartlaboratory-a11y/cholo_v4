import { useEffect } from "react";
import { dirOf, t, useLang } from "../lib/i18n";

interface Props {
  open: boolean;
  onClose: () => void;
}

/** the opening line */
const LEAD = "cholo is a canvas for your thoughts: cards you can write on, group and link, saved as files that belong entirely to you.";

/** the sections: a title and a paragraph each (English texts: they are translated by `t`) */
const SECTIONS: { title: string; body: string }[] = [
  {
    title: "What is a Markdown file?",
    body: "Markdown (.md) is the simplest kind of text file. Any notes app, any code editor, even a phone can open it — no special program and no account needed. cholo saves each board as one: the title becomes the file's name, every card becomes a paragraph and every deck becomes a section. Positions, colours and links are kept in invisible comments, so the board comes back exactly as you left it. Any ordinary Markdown note can be opened as a board, too.",
  },
  {
    title: "Your files, your rules",
    body: "There is no cholo account and no cholo server that stores your boards. Your work lives on this device, and the files you save belong only to you. Keep them, move them, back them up, sync them with any service you like, or delete them. Nobody else holds a copy, and if cholo ever disappears, your notes stay readable.",
  },
  {
    title: "Privacy comes first",
    body: "Notes are some of the most personal things you will ever write: half-formed ideas, plans, worries. They should not depend on a company's servers, a subscription, or someone else's decision to keep an app running. Files you own outlast any app, and what never leaves your device cannot be read, sold or lost by anyone else.",
  },
  {
    title: "Inspired by Obsidian Canvas",
    body: "cholo is inspired by Obsidian Canvas — the infinite board where Obsidian turns notes into cards you can arrange and connect — and by Obsidian's philosophy of local-first, plain-text notes that belong to you. It is a practice project: a personal exercise in building something small, private and well made. It is independent and not affiliated with Obsidian.",
  },
];

const NOTE = "cholo never sends your boards anywhere. The only things that come from the internet are the hand-tracking model used by Airboard and, when you dictate, your browser's own speech recognition.";

/** The "about" page: what the .md files are, why they matter, and where the idea comes from. */
export default function About({ open, onClose }: Props) {
  const lang = useLang();

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div data-ui dir={dirOf(lang)} role="dialog" aria-label={t("About cholo")} className="menu-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-white/85 p-4 backdrop-blur-md" onClick={onClose}>
      <div
        className="menu-panel rise flex max-h-full w-full max-w-[520px] flex-col overflow-hidden"
        style={{ borderRadius: 30, background: "#d8d5cc", boxShadow: "0 2px 4px rgba(71,68,64,0.18), 0 40px 80px -30px rgba(71,68,64,0.55)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <div className="text-[18px] font-semibold tracking-tight text-ink">{t("About cholo")}</div>
          <button className="flex h-8 w-8 items-center justify-center rounded-full text-[20px] leading-none text-umber hover:bg-white/50" onClick={onClose} aria-label={t("Close about")}>
            ×
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-6 pb-5 pt-2">
          <p className="text-[14.5px] font-medium leading-[1.75] text-ink">{t(LEAD)}</p>
          {SECTIONS.map((s) => (
            // (a faint line above every part)
            <section key={s.title} className="border-t pt-4" style={{ borderColor: "rgba(71,68,64,0.13)" }}>
              <h3 className="mb-1 text-[13.5px] font-semibold text-ink">{t(s.title)}</h3>
              <p className="text-[13px] leading-[1.7] text-umber">{t(s.body)}</p>
            </section>
          ))}
          <p className="border-t pt-4 text-[11.5px] leading-[1.7] text-clay" style={{ borderColor: "rgba(71,68,64,0.13)" }}>{t(NOTE)}</p>
        </div>

        {/* who made it: small and quiet, at the bottom */}
        <div className="flex shrink-0 flex-col items-center gap-0.5 border-t px-6 pb-4 pt-3 text-center" style={{ borderColor: "rgba(71,68,64,0.13)" }}>
          <div className="text-[9.5px] font-medium uppercase tracking-[0.22em] text-clay opacity-70">{t("Designed & developed by")}</div>
          <div className="text-[13px] font-semibold tracking-[0.02em] text-ink">{t("Sohrab Asadi")}</div>
          <div dir="ltr" className="text-[11px] font-medium tracking-[0.06em] text-umber opacity-70">@sohrsadi</div>
        </div>
      </div>
    </div>
  );
}
