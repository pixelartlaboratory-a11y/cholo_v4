import type { Engine } from "../lib/engine";
import { t, useLang } from "../lib/i18n";

interface Props {
  engine: Engine;
  onChange: () => void;
}

/**
 * Floating bar shown while several cards are selected with the hands (frame / second-hand fist). Touch / mouse has its own bar
 * at the bottom of the page — made of the round buttons — so this one is not shown there.
 */
export default function SelectionBar({ engine, onChange }: Props) {
  useLang();
  if (engine.touchUi) return null;
  const count = engine.multi.size;
  const open = count > 0 && !engine.moving && !engine.marquee && !engine.typing && !engine.confirm;

  const act = (fn: () => void) => () => {
    fn();
    onChange();
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-2"
      style={{
        opacity: open ? 1 : 0,
        transform: `translateY(${open ? 0 : 16}px)`,
        transition: "opacity .2s ease, transform .2s ease",
      }}
    >
      <div
        data-ui
        className="flex max-w-full flex-col items-center gap-2 px-3 pb-3 pt-2.5"
        style={{
          pointerEvents: open ? "auto" : "none",
          borderRadius: 26,
          background: "#474440",
          color: "#d8d5cc",
          boxShadow: "0 2px 4px rgba(71,68,64,0.25), 0 24px 44px -16px rgba(71,68,64,0.6)",
        }}
      >
        <div className="flex items-center gap-1.5">
          <span className="px-3 text-[12px] font-semibold tracking-tight">
            {count === 1 ? t("1 card selected") : t("{n} cards selected", { n: count })}
          </span>
          <button className="grp-btn grp-wide" onClick={act(() => engine.stackSelected())}>
            {t("Stack")}
          </button>
          <button className="grp-btn grp-wide" onClick={act(() => engine.deleteSelected())}>
            {t("Delete")}
          </button>
          <button className="grp-btn" aria-label={t("Deselect")} onClick={act(() => engine.clearAllSelection())}>
            ×
          </button>
        </div>
        <div className="hidden px-3 text-[10.5px] leading-snug text-sand sm:block">
          {t("Pinch a selected card to move all · buttons above act on all")}
        </div>
      </div>
    </div>
  );
}
