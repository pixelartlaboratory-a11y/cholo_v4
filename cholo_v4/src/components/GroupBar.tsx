import type { Engine } from "../lib/engine";
import { t, useLang } from "../lib/i18n";

interface Props {
  engine: Engine;
  onChange: () => void;
}

/**
 * The dark bar at the bottom of the page for a selected group (camera mode). Touch / mouse has no bar: the group's round buttons
 * (take the top card out · ungroup · up · down) sit under the deck, and tapping the deck brings the next card up.
 */
export default function GroupBar({ engine, onChange }: Props) {
  useLang();
  if (engine.touchUi) return null;
  const gid = engine.selectedGroup;
  const count = gid ? engine.membersOf(gid).length : 0;
  const open = !!gid && !engine.moving && engine.multi.size === 0 && !engine.typing;
  const expanded = engine.isExpanded(gid);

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
          <span className="max-w-[220px] truncate px-3 text-[12px] font-semibold tracking-tight">
            {t("{name} · {n} cards", { name: engine.groupName(gid) || t("Group"), n: count })}
          </span>
          {!expanded && (
            <>
              <button className="grp-btn" aria-label={t("Previous card")} onClick={act(() => gid && engine.cycle(gid, -1))}>
                ‹
              </button>
              <button className="grp-btn" aria-label={t("Next card")} onClick={act(() => gid && engine.cycle(gid, 1))}>
                ›
              </button>
            </>
          )}
          <button
            className="grp-btn"
            aria-label={expanded ? t("Close the group back into a deck") : t("Expand the group: see all its cards at once")}
            title={expanded ? t("Close the group back into a deck") : t("Expand the group: see all its cards at once")}
            aria-pressed={expanded}
            style={expanded ? { background: "#E3D1A5", color: "#171719" } : undefined}
            onClick={act(() => engine.toggleExpand(gid))}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          <button className="grp-btn grp-wide" onClick={act(() => engine.ungroup())}>
            {t("Ungroup")}
          </button>
          <button className="grp-btn" aria-label={t("Deselect group")} onClick={act(() => engine.clearSelection())}>
            ×
          </button>
        </div>
        <div className="hidden px-3 text-[10.5px] leading-snug text-sand sm:block">
          {t("Fist the deck again: next card · first button below: take the top card out · pinch, release, spread: ungroup")}
        </div>
      </div>
    </div>
  );
}
