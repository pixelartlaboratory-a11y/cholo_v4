import { Fragment, useCallback, useEffect, useReducer, useRef, useState } from "react";
import CardView from "./components/CardView";
import ControlMenu from "./components/ControlMenu";
import DiagPanel from "./components/DiagPanel";
import GroupBar from "./components/GroupBar";
import HandOverlay from "./components/HandOverlay";
import About from "./components/About";
import Guide from "./components/Guide";
import TextMenu from "./components/TextMenu";
import SelectionBar from "./components/SelectionBar";
import StartScreen from "./components/StartScreen";
import VirtualKeyboard from "./components/VirtualKeyboard";
import ZoomControls from "./components/ZoomControls";
import VoiceHud from "./components/VoiceHud";
import VoiceInput from "./components/VoiceInput";
import Walkthrough from "./components/Walkthrough";
import WalkthroughOffer from "./components/WalkthroughOffer";
import { Engine, HOLD_MS, type Bubble, type Card, type MainHand } from "./lib/engine";
import { initAudio, playSfx, setSoundEnabled, soundEnabled } from "./lib/sound";
import { createVoice } from "./lib/voice";
import type { CaretLayout } from "./lib/caret";
import { HandTracker } from "./lib/tracker";
import { COLORS } from "./lib/theme";
import { textWidth } from "./lib/textWidth";
import { openMarkdown, saveMarkdown, writeFile, type FileHandleLike } from "./lib/files";
import { markdownToBoard } from "./lib/markdown";
import { t, useLang } from "./lib/i18n";
import { metrics, safe, useCompact, useMobileUi } from "./lib/ui";

type Phase = "intro" | "loading" | "running" | "mouse" | "touch";

interface Down {
  x: number;
  y: number;
  t: number;
  /** null = the press started on empty canvas (pan / frame) */
  card: Card | null;
  wasActive: boolean;
  /** Shift / Ctrl / Cmd held = "second hand" behaviour */
  second: boolean;
  /** the press was held (touch / mouse): it picked the card, or it is drawing a selection frame — it is not a click */
  held: boolean;
}

export default function App() {
  const [engine] = useState(() => new Engine(window.innerWidth, window.innerHeight));
  const lang = useLang();
  const fa = lang === "fa";
  const u = metrics(useCompact());
  const mobile = useMobileUi();
  const sa = safe(u.edge);
  const [, force] = useReducer((n: number) => n + 1, 0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const downRef = useRef<Down | null>(null);

  const [phase, setPhase] = useState<Phase>("intro");
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const [about, setAbout] = useState(false);
  const guideRef = useRef(false);
  guideRef.current = guide;
  const lastHands = useRef(0);
  // touch / mouse mode: the fingers that are down, a pinch in progress, the last tap (for double-tap), a press being held
  const touchPts = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ d: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const lastTouchUp = useRef(0);
  // a phone / tablet: a card that is selected does not pop the device keyboard up by itself (tap its text to type)
  const [coarse] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
  // touch / mouse: no camera at all (the guide, the menu and the buttons are made for that)
  const pointerMode = phase === "touch" || phase === "mouse";
  const pointerRef = useRef(false);
  pointerRef.current = pointerMode;
  const holdTimer = useRef(0);
  /** touch / mouse: the little rings that open where an empty place of the board was tapped or clicked */
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const rippleId = useRef(0);
  const addRipple = (x: number, y: number) => {
    const id = ++rippleId.current;
    setRipples((r) => [...r.slice(-5), { id, x, y }]);
    window.setTimeout(() => setRipples((r) => r.filter((q) => q.id !== id)), 520);
  };
  const [holdMark, setHoldMark] = useState<{ x: number; y: number; k: number } | null>(null);
  // a phone: a hidden text box that takes the keyboard focus the moment a new card is made (see onPointerUp), and the keyboard's top edge
  const proxyRef = useRef<HTMLTextAreaElement>(null);
  const [kbTop, setKbTop] = useState<number | null>(null);
  // a phone: the card / group name is being typed in (or about to be) but the keyboard has not shown up yet
  const [kbGrace, setKbGrace] = useState(false);
  /**
   * The group whose title is a text box right now (null = none). It is the title itself that turns into the text box, where it sits —
   * when the group has just been made, and whenever its title is tapped afterwards. Same size, same line, same corners as the title.
   */
  const [editGid, setEditGid] = useState<string | null>(null);
  // the first time: an offer of a walkthrough of the controls
  const [walk, setWalk] = useState(false);
  // the walkthrough itself (it is played from the offer, or from the menu)
  const [tour, setTour] = useState(false);
  // the sound effects (they can be turned off in the menu)
  const [soundOn, setSoundOn] = useState(() => soundEnabled());
  // the board's title box at the top of the screen
  const titleRef = useRef<HTMLInputElement>(null);
  const [titleFocus, setTitleFocus] = useState(false);
  /** counts the boards made with "New board": the title box takes the focus (on a computer) so that the title can be typed at once */
  const [titleAsk, setTitleAsk] = useState(0);
  /** the .md file each board is linked to (a file the person chose): it is written to again, quietly, whenever the board is saved */
  const fileHandles = useRef(new Map<string, FileHandleLike>());
  const [mainHand, setMainHand] = useState<MainHand>(engine.mainHand);
  const [diag, setDiag] = useState(engine.diag.on);

  /* main loop: camera -> engine -> render ------------------------------ */
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const tr = trackerRef.current;
      const rep = tr ? tr.poll(now) : null;
      const t0 = performance.now();
      const changed = engine.step(now, rep?.hands ?? null, tr?.aspect ?? 4 / 3);
      const stepMs = performance.now() - t0;
      engine.recordFrame(now, {
        detMs: tr?.detectMs ?? 0,
        ageMs: tr?.ageMs ?? 0,
        stepMs,
        hands: engine.tracks.length,
        cam: tr?.frames ?? 0,
        skipped: tr?.skipped ?? 0,
        rvfc: tr?.rvfc ?? false,
        delegate: tr?.delegate ?? "—",
        live: !!tr,
      });
      if (changed || lastHands.current !== engine.tracks.length) {
        lastHands.current = engine.tracks.length;
        force();
      }
    };
    raf = requestAnimationFrame(loop);
    const save = window.setInterval(() => engine.flush(), 1500);
    const onResize = () => {
      engine.resize(window.innerWidth, window.innerHeight);
      force();
    };
    const onUnload = () => engine.flush();
    const onKey = (e: KeyboardEvent) => {
      // the delete question comes first: Enter says yes, Esc says no, and nothing is typed meanwhile
      if (engine.confirm) {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          engine.answerDelete(e.key === "Enter");
          force();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
        return;
      }
      // touch / mouse, a computer: Enter on a selected deck goes into writing mode (its top card is typed in), like holding the deck
      if (e.key === "Enter" && pointerRef.current && engine.selectedGroup && !engine.activeId && !engine.multi.size && !guideRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const f = document.activeElement as HTMLElement | null;
        if (!(f && (f.tagName === "INPUT" || f.tagName === "TEXTAREA" || f.tagName === "BUTTON" || f.isContentEditable))) {
          e.preventDefault();
          if (engine.typeInGroup()) force();
          return;
        }
      }
      // A selected card can always be typed into with the device's own keyboard: when its text box has lost the focus
      // (a click on a button, a card that has just appeared …) the next typing key brings the focus back to it.
      const act = engine.activeId ? document.querySelector<HTMLTextAreaElement>(`[data-card="${engine.activeId}"] textarea`) : null;
      const ae = document.activeElement as HTMLElement | null;
      const inOtherField = !!ae && (ae.tagName === "INPUT" || ae.isContentEditable || (ae.tagName === "TEXTAREA" && ae !== act));
      const k = e.key;
      const typingKey =
        !e.ctrlKey && !e.metaKey && !e.altKey && (k.length === 1 || k === "Enter" || k === "Backspace" || k === "Delete" || k.startsWith("Arrow") || k === "Home" || k === "End");
      if (act && !act.readOnly && ae !== act && !inOtherField && !guideRef.current && typingKey) act.focus({ preventScroll: true });
      const tag = document.activeElement?.tagName;
      const typing = tag === "TEXTAREA" || tag === "INPUT";
      if (e.key === "Escape") {
        engine.restoreAll();
        engine.clearAllSelection();
        setGuide(false);
        force();
      } else if ((e.key === "d" || e.key === "D") && !typing && !pointerRef.current && !e.metaKey && !e.ctrlKey && !e.altKey) {
        engine.diag.on = !engine.diag.on;
        setDiag(engine.diag.on);
        force();
      } else if ((e.key === "Delete" || e.key === "Backspace") && engine.multi.size && !typing) {
        e.preventDefault();
        engine.deleteSelected();
        force();
      } else if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        engine.selectedGroup &&
        !typing
      ) {
        engine.cycle(engine.selectedGroup, e.key === "ArrowRight" ? 1 : -1);
        force();
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(save);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("keydown", onKey);
    };
  }, [engine]);

  useEffect(() => () => trackerRef.current?.stop(), []);

  /* touch / mouse mode: the engine shows a card's buttons at once, makes them smaller and puts the multi-selection's bar at the bottom */
  useEffect(() => {
    engine.touchUi = pointerMode;
    if (pointerMode && engine.diag.on) {
      engine.diag.on = false; // (the diagnostics are about the camera)
      setDiag(false);
    }
    if (pointerMode) {
      // (the camera's on-screen keyboard and its voice panel are not part of this mode)
      if (engine.kbOpen) engine.closeKeyboard(false);
      if (engine.voiceOn) engine.stopVoice();
    } else {
      engine.linkFrom = null;
    }
    engine.dirty = true;
  }, [engine, pointerMode]);

  /* a phone / tablet: the device's own Copy / Paste is used for the text of a card — the board has no such menu there, only a Highlight button */
  useEffect(() => {
    engine.nativeText = pointerMode && mobile;
    if (engine.nativeText) engine.closeMenu();
    engine.dirty = true;
  }, [engine, pointerMode, mobile]);

  /* a phone's own keyboard: where its top edge is, so that the microphone rides on it and the card stays in sight above it */
  useEffect(() => {
    const vv = window.visualViewport;
    if (!coarse || !vv) return;
    const upd = () => {
      const bottom = vv.offsetTop + vv.height;
      setKbTop(window.innerHeight - bottom > 110 ? bottom : null);
    };
    upd();
    vv.addEventListener("resize", upd);
    vv.addEventListener("scroll", upd);
    return () => {
      vv.removeEventListener("resize", upd);
      vv.removeEventListener("scroll", upd);
    };
  }, [coarse]);
  /* a phone: the moment a card's text (or a group's title) takes the focus the keyboard is on its way — the board starts to slide at once */
  useEffect(() => {
    if (!pointerMode || !coarse) return;
    let timer = 0;
    const typingTarget = (el: Element | null) =>
      !!el && ((el.tagName === "TEXTAREA" && !!el.closest("[data-card]")) || (el.tagName === "INPUT" && el.getAttribute("aria-label") === "Group name"));
    const onIn = (e: FocusEvent) => {
      if (!typingTarget(e.target as Element)) return;
      setKbGrace(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setKbGrace(false), 1400);
    };
    document.addEventListener("focusin", onIn);
    return () => {
      document.removeEventListener("focusin", onIn);
      window.clearTimeout(timer);
    };
  }, [pointerMode, coarse]);
  const typingNow = kbTop !== null || kbGrace;
  /* a phone: when a card is selected the board is panned (at once; no zoom, no gliding, and it stays there afterwards) so that the card
     is in the middle of the room above the keyboard, a bit above the centre of the screen. Where the keyboard's top edge will be is
     guessed at first; when it has come up the card is moved a little further only if it turns out to be hidden. */
  const activeNow = engine.activeId;
  useEffect(() => {
    if (!pointerMode || !coarse || !activeNow) return;
    engine.centerCard(Math.round(window.innerHeight * 0.66), true);
  }, [engine, pointerMode, coarse, activeNow]);
  useEffect(() => {
    if (!pointerMode || !coarse || !activeNow || kbTop === null) return;
    engine.centerCard(kbTop, false);
  }, [engine, pointerMode, coarse, activeNow, kbTop]);
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  /* the engine wants a group's title to become a text box: the group has just been made, or the title was pointed at with a hand */
  useEffect(() => {
    if (!engine.nameWant) return;
    engine.nameWant = null;
    const gid = engine.selectedGroup;
    if (!gid) return;
    setEditGid(gid);
    force();
  });

  /* a new board asks for its title */
  useEffect(() => {
    if (!titleAsk || !pointerMode || coarse) return;
    const t = window.setTimeout(() => {
      titleRef.current?.focus({ preventScroll: true });
      setTitleAsk(0); // (once: opening a board later on does not ask again)
    }, 80);
    return () => window.clearTimeout(t);
  }, [titleAsk, pointerMode, coarse]);

  /* the board's .md file: a file that was chosen is written again, a moment after the board has been saved */
  useEffect(() => {
    const timers = new Map<string, number>();
    engine.onFlush = () => {
      const id = engine.boardId;
      const h = fileHandles.current.get(id);
      if (!h) return;
      const md = engine.markdown(); // (the board as it is now, even if another one is opened before the timer is up)
      window.clearTimeout(timers.get(id));
      timers.set(
        id,
        window.setTimeout(async () => {
          timers.delete(id);
          try {
            await writeFile(h, md);
          } catch {
            fileHandles.current.delete(id);
            engine.toast(t("The .md file could not be updated — save it again"));
          }
        }, 600),
      );
    };
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      engine.onFlush = null;
    };
  }, [engine]);

  /* the walkthrough is offered once, a moment after a board has been opened */
  useEffect(() => {
    if (phase !== "running" && phase !== "touch" && phase !== "mouse") return;
    try {
      if (localStorage.getItem("cholo:walkthrough") === "seen") return;
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(() => setWalk(true), 900);
    return () => window.clearTimeout(t);
  }, [phase]);
  const closeWalk = () => {
    setWalk(false);
    try {
      localStorage.setItem("cholo:walkthrough", "seen");
    } catch {
      /* ignore */
    }
  };

  const onLine = useCallback((id: string, y: number) => engine.setLineY(id, y), [engine]);
  const onFit = useCallback((id: string, h: number) => { if (engine.setCardHeight(id, h)) force(); }, [engine]);
  const onLayout = useCallback((l: CaretLayout) => engine.setCaretLayout(l), [engine]);

  /* dark mode: the page behind the board follows */
  useEffect(() => {
    const r = document.documentElement;
    r.style.background = engine.dark ? "#171719" : "#ffffff";
    r.style.colorScheme = engine.dark ? "dark" : "light";
    r.classList.toggle("dark-ui", engine.dark);
  }, [engine.dark]);

  /* voice capture: the recogniser reports back into the engine */
  useEffect(() => {
    engine.voiceCtl = createVoice({
      state: (s, note) => engine.voiceStatus(s, note),
      interim: (t) => engine.voiceInterimText(t),
      final: (t) => engine.voiceFinal(t),
      hearing: (h) => engine.voiceHeard(h),
    });
    return () => {
      engine.stopVoice();
      engine.voiceCtl = null;
    };
  }, [engine]);

  /* the system clipboard: Copy / Cut write to it, Paste reads from it (only after a permission when the browser asks) */
  useEffect(() => {
    engine.clipboard = {
      write: (text) => {
        navigator.clipboard?.writeText(text).catch(() => {
          /* the board's own clipboard still has it */
        });
      },
      read: async (prompt) => {
        const cb = navigator.clipboard;
        if (!cb?.readText) return null;
        if (!prompt) {
          // quietly: only when the user has allowed it before
          try {
            const st = await navigator.permissions.query({ name: "clipboard-read" as PermissionName });
            if (st.state !== "granted") return null;
          } catch {
            return null;
          }
        }
        return (await cb.readText()) || null;
      },
    };
    return () => {
      engine.clipboard = null;
    };
  }, [engine]);

  /* typing sounds: the browser only lets us make sound after a user gesture */
  useEffect(() => {
    engine.sound = playSfx;
    const wake = () => initAudio();
    window.addEventListener("pointerdown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      engine.sound = null;
    };
  }, [engine]);

  /* camera -------------------------------------------------------------- */
  const startCamera = async () => {
    // a real click: only a click may start a download, so this is where the offline voice packs are fetched
    engine.voiceCtl?.preload(["en", "fa"]);
    const video = videoRef.current;
    if (!video) return;
    initAudio();
    setPhase("loading");
    setError(null);
    setStatus("Starting…");
    const tracker = new HandTracker();
    try {
      await tracker.start(video, setStatus);
      trackerRef.current = tracker;
      setPhase("running");
    } catch (e) {
      tracker.stop();
      const err = e as Error & { name?: string };
      let msg = err.message || "Could not start the camera.";
      if (err.name === "NotAllowedError") msg = "Camera permission was denied. Allow camera access in your browser and try again, or start a new board.";
      else if (err.name === "NotFoundError") msg = "No camera was found on this device. You can start a new board instead.";
      else if (/fetch|network|load|wasm/i.test(msg)) msg = "The hand-tracking model could not be downloaded. Check your connection and try again, or start a new board.";
      setError(msg);
      setPhase("intro");
    }
  };

  /* the board's .md file ------------------------------------------------------ */
  const saveFile = async () => {
    engine.flush();
    const r = await saveMarkdown(engine.boardName, engine.markdown(), fileHandles.current.get(engine.boardId));
    if (!r) return;
    if (r.handle) fileHandles.current.set(engine.boardId, r.handle);
    engine.toast(r.how === "file" ? `Saved · ${r.name} · it updates as you work` : `Saved to your downloads · ${r.name}`);
    force();
  };
  /** the main menu: choose a .md file and open it as a board. Resolves to a message when that did not work. */
  const openFile = async (): Promise<string | null> => {
    let f;
    try {
      f = await openMarkdown();
    } catch {
      return "That file could not be opened.";
    }
    if (!f) return null;
    const r = markdownToBoard(f.text, f.name);
    if (!r) return "There is nothing to load in that file — it needs some text.";
    engine.importBoard(r.title, r.data);
    // (a file made by cholo keeps being updated; an ordinary note is only read: it is never written over)
    if (f.handle && !r.plain) fileHandles.current.set(engine.boardId, f.handle);
    startPointer();
    engine.toast(r.plain ? `Opened · ${f.name} · each paragraph is a card` : `Opened · ${f.name}`);
    return null;
  };
  /** the main menu: a saved board's .md file onto the device */
  const exportBoard = async (id: string): Promise<string | null> => {
    const m = engine.markdownOf(id);
    if (!m) return "That board could not be read.";
    const r = await saveMarkdown(m.name, m.md); // (a copy: it is not linked to the board)
    if (!r) return null;
    return r.how === "file" ? `Saved · ${r.name}` : `Saved to your downloads · ${r.name}`;
  };

  /* a board in touch / mouse mode, and the way back to the main menu --------- */
  const startPointer = () => {
    engine.voiceCtl?.preload(["en", "fa"]);
    initAudio();
    trackerRef.current?.stop();
    trackerRef.current = null;
    setError(null);
    setPhase("touch");
    force();
  };
  const goMenu = () => {
    trackerRef.current?.stop();
    trackerRef.current = null;
    engine.flush();
    setPhase("intro");
  };

  /* pinching while a card is typed in changes the size of its text ---------- */
  /** the selected card is in type mode: its text box has the focus */
  const typingInCard = () => {
    const a = document.activeElement as HTMLElement | null;
    return !!engine.activeId && a?.tagName === "TEXTAREA" && !!a.closest(`[data-card="${engine.activeId}"]`);
  };
  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const inUi = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("[data-ui]");
    // A pinch on a trackpad arrives as a wheel event with Ctrl held (so does Ctrl + the wheel of a mouse). The page itself must not zoom.
    const onPinchWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || inUi(e.target)) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const f = Math.exp(-dy * (Math.abs(dy) >= 40 ? 0.0012 : 0.01)); // (a trackpad sends small steps, the notch of a wheel a big one)
      if (typingInCard()) engine.pinchFont(f);
      else engine.zoomAt(e.clientX, e.clientY, f);
      force();
    };
    // Safari on a computer reports a trackpad pinch as gesture events. (On a phone the two fingers are handled by the board itself.)
    const desktop = !window.matchMedia?.("(pointer: coarse)").matches;
    let last = 1;
    const gStart = (e: Event) => {
      if (inUi(e.target)) return;
      e.preventDefault();
      last = 1;
    };
    const gChange = (e: Event) => {
      if (inUi(e.target)) return;
      e.preventDefault();
      const g = e as unknown as { scale: number; clientX?: number; clientY?: number };
      const f = g.scale / last;
      last = g.scale;
      if (typingInCard()) engine.pinchFont(f);
      else engine.zoomAt(g.clientX ?? window.innerWidth / 2, g.clientY ?? window.innerHeight / 2, f);
      force();
    };
    el.addEventListener("wheel", onPinchWheel, { passive: false });
    if (desktop) {
      el.addEventListener("gesturestart", gStart);
      el.addEventListener("gesturechange", gChange);
    }
    return () => {
      el.removeEventListener("wheel", onPinchWheel);
      el.removeEventListener("gesturestart", gStart);
      el.removeEventListener("gesturechange", gChange);
    };
  }, [engine]);

  /* mouse / touch fallback ---------------------------------------------- */
  const clearHold = () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    holdTimer.current = 0;
  };
  /**
   * Touch / mouse: a press that is held still becomes a "pick". On a card or deck it is picked for the multi-selection (tap more to
   * add); on empty canvas the drag that follows draws a frame, and everything the frame touches is picked.
   */
  const armHold = () => {
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = 0;
      const d = downRef.current;
      if (!d || d.held || pinchRef.current) return;
      if (d.card) {
        // a held press on the selected deck: its top card is typed in (a phone opens its keyboard for it); anywhere else it picks
        if (engine.holdType(d.card)) {
          if (coarse) proxyRef.current?.focus({ preventScroll: true });
        } else if (!engine.holdPick(d.card)) return;
      } else engine.holdFrame(d.x, d.y, performance.now());
      d.held = true;
      lastTap.current = null;
      navigator.vibrate?.(14);
      setHoldMark({ x: d.x, y: d.y, k: performance.now() });
      force();
    }, HOLD_MS);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest("[data-ui]")) return;
    // the delete question is open: a click anywhere else says no
    if (engine.confirm) {
      engine.answerDelete(false);
      force();
      return;
    }
    // (a finger on the text of a card is for the text — a caret, a selection — but a SECOND finger makes it a pinch, wherever it is)
    const onText = !!el.closest("textarea");
    // a second finger: pinch to zoom, drag with two fingers to pan. What the first finger had begun is dropped.
    if (e.pointerType === "touch") {
      touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPts.current.size === 2) {
        clearHold();
        engine.cancelMouse();
        downRef.current = null;
        lastTap.current = null;
        const [a, b] = [...touchPts.current.values()];
        pinchRef.current = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        force();
        return;
      }
      if (touchPts.current.size > 2) return;
    }
    if (onText) return;
    // Shift / Ctrl / Cmd = the "second hand": frame-select on empty canvas, multi-select on a card
    // (touch / mouse mode: holding the press does the same — see armHold)
    const second = e.shiftKey || e.ctrlKey || e.metaKey;
    const r = engine.pointerDown(e.clientX, e.clientY, performance.now(), second);
    // an empty place was pressed (not a card, not a button, not a text): a ring opens under the finger / the mouse, at once
    if (pointerMode && !(r && r.type === "card")) addRipple(e.clientX, e.clientY);
    const base = { x: e.clientX, y: e.clientY, t: performance.now(), second, held: false };
    downRef.current =
      r && r.type === "card"
        ? { ...base, card: r.card, wasActive: r.wasActive }
        : { ...base, card: null, wasActive: false };
    if (pointerMode && !second && !engine.linkFrom) armHold();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    force();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" && touchPts.current.has(e.pointerId)) {
      touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pr = pinchRef.current;
      if (pr && touchPts.current.size >= 2) {
        const [a, b] = [...touchPts.current.values()];
        const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        // while a card is typed in the pinch is for its text (fingers apart = bigger); otherwise it zooms around where the fingers were …
        if (typingInCard()) engine.pinchFont(d / pr.d);
        else engine.zoomAt(pr.cx, pr.cy, d / pr.d);
        engine.panBy(cx - pr.cx, cy - pr.cy); // … and follow them as they move
        pr.d = d;
        pr.cx = cx;
        pr.cy = cy;
        force();
        return;
      }
    }
    const d = downRef.current;
    if (!d) return;
    // moving the finger / mouse: it is a drag (move a card, pan), not a hold
    if (holdTimer.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) clearHold();
    engine.pointerMove(e.clientX, e.clientY, performance.now());
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearHold();
    if (e.pointerType === "touch") {
      lastTouchUp.current = performance.now();
      touchPts.current.delete(e.pointerId);
      if (pinchRef.current) {
        // a pinch is over (or one of its two fingers lifted): nothing is selected, tapped or moved by it
        if (touchPts.current.size < 2) pinchRef.current = null;
        downRef.current = null;
        force();
        return;
      }
    }
    const d = downRef.current;
    downRef.current = null;
    engine.pointerUp();
    // (a held press has done its work already: it picked the card / drew the frame)
    if (d && !d.held) {
      const click = Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && performance.now() - d.t < 600;
      if (click) {
        if (!d.card) {
          engine.clearAllSelection(); // plain click on empty canvas
          // a double tap on empty canvas makes a card (a phone has no double-click)
          if (e.pointerType === "touch") {
            const now = performance.now();
            const lt = lastTap.current;
            if (lt && now - lt.t < 380 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 32) {
              const c = engine.addCard(e.clientX, e.clientY);
              // a phone opens its keyboard for the new card: a text box can only be focused inside the tap itself, and the card's own
              // one is not on the screen yet — so a hidden one takes the focus now and hands it over to the card
              if (c && coarse && pointerMode) {
                engine.kbWant = c.id;
                proxyRef.current?.focus({ preventScroll: true });
              }
              lastTap.current = null;
            } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
          }
        } else if (engine.linkFrom) engine.linkTo(d.card); // the link button was pressed: this is the card it goes under
        else if (d.second || (pointerMode && engine.multi.size > 0)) engine.toggleMulti(d.card); // several are being picked: a tap adds / removes
        else engine.clickCard(d.card, d.wasActive);
      }
    }
    force();
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // (a double tap on a touch screen was handled by the taps themselves)
    if (performance.now() - lastTouchUp.current < 700) return;
    const el = e.target as HTMLElement;
    // (a double-click on a card's text selects a word, as in any text box: that stays)
    if (el.closest("[data-ui]") || el.closest("textarea") || engine.confirm) return;
    // Hit-test in the engine: after a press on a card the pointer is captured by the board, so the browser
    // reports the board (not the card) as the target of this event.
    const w = engine.worldOf(e.clientX, e.clientY);
    // a double-click on a card is the mouse's "double selection": the buttons around it show up. (Only empty canvas makes a card.)
    const onCard = engine.hitTest(w.x, w.y, { margin: 4 });
    if (onCard) {
      if (!engine.linkFrom && !(pointerMode && engine.multi.size > 0)) engine.showControls(onCard.card);
      force();
      return;
    }
    engine.addCard(e.clientX, e.clientY);
    force();
  };
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) return; // (a pinch: see the listener above)
    if ((e.target as HTMLElement).closest("[data-ui]")) return;
    engine.wheel(e.clientX, e.clientY, e.deltaY);
    force();
  };

  /* render --------------------------------------------------------------- */
  const v = engine.view;
  const order = engine.order();
  const bubbles = engine.cardBubbles();
  const pile = engine.pileRect();
  const bubbleHot = (b: { kind: string; color?: string }) =>
    engine.tracks.some((t) => {
      const h = engine.bubbleAt(t.cur.x, t.cur.y);
      return !!h && h.kind === b.kind && h.color === b.color;
    });
  const rise = engine.titleRise();
  const framed = new Set<string>();
  // the board's title box: as wide as its words, under "cholo" at the top left, within the room before the menu buttons (on the right)
  const boardShown = engine.boardName === "Untitled" ? t("Untitled") : engine.boardName;
  const slashW = 8;
  // the room the title may have: from where it starts to the round buttons at the right
  const titleRoom = Math.min(300, engine.W - 2 * u.edge - u.btn - 14 - slashW);
  const titleText = textWidth(boardShown || t("Untitled"), 12.5, fa) + 8;
  const titleInputW = Math.max(40, Math.min(Math.max(titleText, titleFocus ? 140 : 0), titleRoom));
  // a phone with its keyboard up: the card (deck) being typed in is the only one at full strength
  const dimOthers = pointerMode && coarse && typingNow && (!!engine.activeId || !!engine.selectedGroup);
  /** what a card's title is: the reading title, or the title itself as a text box (it is only ever the front card of a deck that has one) */
  const titleMode = (c: Card): "tag" | "edit" => (c.stack === 0 && !!c.groupId && editGid === c.groupId ? "edit" : "tag");
  // touch / mouse: the multi-selection's buttons sit on a pill at the bottom of the page
  const barParts = pointerMode && engine.multi.size > 0 ? bubbles.filter((b) => b.kind !== "swatch") : [];
  const pill = barParts.length
    ? {
        left: Math.min(...barParts.map((b) => b.x - b.r)) - 9,
        right: Math.max(...barParts.map((b) => b.x + b.r)) + 9,
        top: Math.min(...barParts.map((b) => b.y - b.r)) - 7,
        bottom: Math.max(...barParts.map((b) => b.y + b.r)) + 7,
      }
    : null;
  const bubbleLabel = (b: Bubble) =>
    t(
      b.kind === "trash" ? "Delete"
      : b.kind === "color" ? "Change colour"
      : b.kind === "yes" ? "Confirm delete"
      : b.kind === "up" ? "Send to the background"
      : b.kind === "down" ? "Bring to the foreground"
      : b.kind === "group" ? "Make a group of the selected cards"
      : b.kind === "out" ? "Take the top card out of the group"
      : b.kind === "link" ? (engine.linkFrom ? "Cancel the link" : "Link: put this under another card")
      : b.kind === "ungroup" ? "Ungroup"
      : b.kind === "expand" ? (engine.isExpanded(engine.selectedGroup) ? "Close the group back into a deck" : "Expand the group: see all its cards at once")
      : b.kind === "highlight" ? (engine.selCovered() ? "Remove the highlight" : "Highlight the selected text")
      : "Cancel",
    );
  // the round buttons around cards are see-through with a thin solid line; the group-name field has a dashed one
  const ink = engine.dark ? COLORS.card : COLORS.umber;
  const ring = (hot: boolean): React.CSSProperties => ({
    background: hot ? (engine.dark ? "rgba(227,209,165,0.14)" : "rgba(227,209,165,0.4)") : "transparent",
    color: hot ? (engine.dark ? COLORS.gold : COLORS.ink) : ink,
    borderStyle: "solid",
    borderWidth: 1.5,
    borderColor: hot ? (engine.dark ? COLORS.gold : "#b8892b") : ink,
  });

  return (
    <div
      ref={boardRef}
      className="fixed inset-0 touch-none select-none overflow-hidden"
      style={{
        // dark mode: only the white background turns into the colour of the text; cards keep their colours
        background: engine.dark ? "#171719" : "#ffffff",
        transition: "background .45s ease",
      }}
      onPointerDown={onPointerDown}
      // (a press on the bare board must not take the keyboard focus away from the card that is being typed in — the phone's keyboard
      // would close. The engine itself lets go of the focus when a card is deselected.)
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest("textarea, input, [data-ui]")) {
          e.preventDefault();
          // A click on the bare board must let go of whatever was holding the focus: a button (so that the next Enter is not
          // swallowed), the board's title, or a group's title. The text of a card keeps it — the phone's keyboard stays open.
          const f = document.activeElement as HTMLElement | null;
          const typingInCard = f?.tagName === "TEXTAREA" && !!f.closest("[data-card]");
          if (f && !typingInCard) f.blur();
        }
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onWheel={onWheel}
    >
      {/* world */}
      <div
        className="absolute left-0 top-0"
        style={{
          transform: `translate(${v.panX}px, ${v.panY}px) scale(${v.zoom})`,
          transformOrigin: "0 0",
        }}
      >
        {order.map((c, i) => {
          // an expanded group: its frame is drawn right under the first of its cards (above everything that is behind the group)
          let frame: React.ReactNode = null;
          if (c.groupId && !framed.has(c.groupId)) {
            framed.add(c.groupId);
            const f = engine.expFrame(c.groupId);
            if (f) {
              const sel = engine.selectedGroup === c.groupId;
              const bw = Math.max(1.5, 1.5 / v.zoom);
              frame = (
                <div
                  key={`frame-${c.groupId}`}
                  aria-hidden
                  className="pointer-events-none absolute"
                  style={{
                    left: f.x,
                    top: f.y,
                    width: f.w,
                    height: f.h,
                    zIndex: i,
                    opacity: Math.min(1, f.e * 1.8),
                    boxSizing: "border-box",
                    borderRadius: 26 * (c.s || 1),
                    border: sel ? `${bw * 1.4}px dashed ${engine.dark ? COLORS.gold : COLORS.clay}` : `${bw}px solid ${engine.dark ? "rgba(216,213,204,0.34)" : "rgba(71,68,64,0.3)"}`,
                    background: engine.dark ? "rgba(216,213,204,0.05)" : "rgba(71,68,64,0.04)",
                    transition: "border-color .2s, background-color .2s",
                  }}
                />
              );
            }
          }
          const pl = engine.place(c);
          // the selected group's title rises to the row of the link button: its centre is `rise` screen px above the card's top edge
          // (the tag is 22 px high on the card, and everything on the card is drawn at zoom × the card's own scale)
          const kk = v.zoom * pl.s;
          const raised = rise !== null && !!c.groupId && c.stack === 0 && c.groupId === engine.selectedGroup;
          return (
          <Fragment key={c.id}>
          {frame}
          <CardView
            card={c}
            place={pl}
            titleLift={raised ? { lift: (rise as number) / kk - 11, reserve: pointerMode ? 38 / kk : 0 } : undefined}
            z={i + 1}
            active={engine.activeId === c.id}
            selected={!!c.groupId && c.stack === 0 && engine.selectedGroup === c.groupId && !engine.isExpanded(c.groupId)}
            openness={engine.expAmt(c.groupId)}
            titleUp={engine.titleUp(c)}
            boardBg={engine.dark ? "#171719" : "#ffffff"}
            nativeSelect={engine.nativeText}
            picked={engine.multi.has(c.id) && (!c.groupId || c.stack === 0)}
            sel={c.id === engine.activeId ? engine.selRange() : null}
            marked={engine.marqueeHits.has(c.id) && (!c.groupId || c.stack === 0)}
            caret={engine.caretOf(c.id)}
            onLayout={onLayout}
            onLine={onLine}
            onSelect={(id, a, b) => { engine.setNativeSelection(id, a, b); force(); }}
            onSelectEnd={(id, a, b) => { engine.nativeSelectEnd(id, a, b); force(); }}
            onFit={onFit}
            autoFocus={!coarse || engine.kbWant === c.id}
            dim={dimOthers && !(c.id === engine.activeId || (!!c.groupId && c.groupId === engine.selectedGroup))}
            relating={engine.relateRole(c.id)}
            groupName={
              c.stack === 0 && c.groupId && !engine.isStashed(c)
                ? titleMode(c) === "edit"
                  ? engine.groupNames[c.groupId] ?? "" // (as it is while typing, spaces included)
                  : engine.groupName(c.groupId)
                : ""
            }
            titleMode={titleMode(c)}
            titleInk={ink}
            onRename={() => {
              // after the group has been made, the ONLY way in is a tap exactly on its title: the title becomes a text box where it is
              setEditGid(c.groupId);
              force();
            }}
            onRenameEnd={() => {
              setEditGid((g) => (g === c.groupId ? null : g));
              // (a title that was erased goes back to the default: there is always a reading title)
              if (!(engine.groupNames[c.groupId as string] ?? "").trim()) engine.setGroupName(c.groupId as string, "Untitled");
              force();
            }}
            onTitle={(t) => { engine.setGroupName(c.groupId as string, t); force(); }}
            count={c.stack === 0 && c.groupId ? engine.membersOf(c.groupId).length : 1}
            onText={(id, t, caret) => { engine.setText(id, t, caret); force(); }}
          />
          </Fragment>
          );
        })}
        {/* snapping: thin guide lines (very faint) show what the dragged card has snapped to */}
        {engine.guides && engine.moving && (
          <>
            {engine.guides.v.map((g, i) => (
              <div
                key={`gv${i}`}
                aria-hidden
                className="pointer-events-none absolute"
                style={{ left: g.x - 0.5 / v.zoom, top: g.y0 - 14 / v.zoom, width: 1 / v.zoom, height: g.y1 - g.y0 + 28 / v.zoom, zIndex: order.length + 3, background: engine.dark ? COLORS.card : COLORS.umber, opacity: 0.22 }}
              />
            ))}
            {engine.guides.h.map((g, i) => (
              <div
                key={`gh${i}`}
                aria-hidden
                className="pointer-events-none absolute"
                style={{ top: g.y - 0.5 / v.zoom, left: g.x0 - 14 / v.zoom, height: 1 / v.zoom, width: g.x1 - g.x0 + 28 / v.zoom, zIndex: order.length + 3, background: engine.dark ? COLORS.card : COLORS.umber, opacity: 0.22 }}
              />
            ))}
          </>
        )}
      </div>

      {/* chrome: top-left — "cholo" is the way back to the main menu */}
      {(phase === "running" || pointerMode) && (
        <button
          type="button"
          data-ui
          onClick={goMenu}
          aria-label={t("Main menu")}
          title={t("Main menu")}
          className={`fixed z-30 cursor-pointer rounded-2xl p-1.5 text-left transition active:scale-95 ${engine.dark ? "hover:bg-white/10" : "hover:bg-black/5"}`}
          style={{ left: `calc(${sa.left} - 6px)`, top: `calc(${sa.top} - 6px)` }}
        >
          <div dir="ltr" className={`font-semibold leading-none tracking-tight ${engine.dark ? "text-card" : "text-ink"}`} style={{ fontSize: u.btn < 40 ? 14 : 15 }}>cholo</div>
        </button>
      )}

      {/* the board's title: just its name, written as "/name" — no box, no line. A phone: under "cholo"; a wider screen: at the top, in the
          middle. "Untitled" until it is changed; it is also the name of the .md file */}
      {(phase === "running" || pointerMode) && (
        <label
          data-ui
          dir="ltr"
          className="fixed z-40 flex cursor-text items-center rounded-lg px-1.5"
          style={{
            height: 24,
            left: `calc(${sa.left} - 6px)`,
            top: `calc(${sa.top} + 19px)`,
            color: ink,
            background: titleFocus ? (engine.dark ? "rgba(216,213,204,0.1)" : "rgba(71,68,64,0.07)") : "transparent",
            transition: "background-color .15s ease",
          }}
        >
          <span aria-hidden className="select-none text-[12.5px] font-semibold opacity-45" style={{ width: slashW }}>/</span>
          <input
            ref={titleRef}
            aria-label={t("Board title")}
            title={t("Board title")}
            dir="auto"
            autoComplete="off"
            spellCheck={false}
            maxLength={60}
            placeholder={t("Untitled")}
            value={boardShown}
            onChange={(e) => { engine.setBoardName(e.target.value); force(); }}
            onFocus={(e) => {
              e.currentTarget.select();
              setTitleFocus(true);
              engine.clearAllSelection(); // (typing a title is not typing into a card)
              force();
            }}
            onBlur={() => {
              setTitleFocus(false);
              engine.setBoardName(engine.boardName.trim() || "Untitled");
              force();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              }
              e.stopPropagation(); // (the board's own keys — Delete, Enter, D … — are not for this box)
            }}
            className="min-w-0 border-0 bg-transparent p-0 text-[12.5px] font-semibold outline-none placeholder:opacity-50"
            style={{ width: titleInputW, color: ink, textAlign: "left" }}
          />
        </label>
      )}

      {/* chrome: top-right — one circular button; everything the top bar used to hold is in its drop-down */}
      {(phase === "running" || pointerMode) && (
      <ControlMenu
        engine={engine}
        phase={phase}
        diag={diag}
        onDiag={() => { engine.diag.on = !engine.diag.on; setDiag(engine.diag.on); }}
        onGuide={() => setGuide((g) => !g)}
        onAbout={() => setAbout(true)}
        onSave={saveFile}
        sound={soundOn}
        onSound={() => {
          const on = !soundOn;
          setSoundEnabled(on);
          setSoundOn(on);
          if (on) playSfx("shift"); // (a tick, so that it can be heard that they are on)
        }}
        file={fileHandles.current.get(engine.boardId)?.name ?? null}
        onChange={force}
      />
      )}

      <About open={about} onClose={() => setAbout(false)} />

      <Guide
        open={guide}
        onClose={() => setGuide(false)}
        onTour={() => { setGuide(false); setTour(true); }}
        mode={pointerMode ? "pointer" : phase === "running" ? "hands" : "all"}
        mainHand={mainHand}
        onMainHand={(h) => { engine.setMainHand(h); setMainHand(h); force(); }}
        onClear={() => { engine.clearAll(); force(); }}
      />

      {/* The round buttons are ONE line, next to each other, sized to fit inside the width of what they belong to, with the icons
          scaled to match: right under the card (once it has been selected twice) and right under the group (selected once), and at the
          TOP-CENTRE of the screen for a multi-selection (second-hand pinches, a frame, shift-clicks) — whatever is selected.
            card:  bin · colours (a drop) · up (to the background) · down (to the foreground)
            group: take the top card out · up · down
            several cards: bin · colours · up · down · make a group — each acts on every selected card together
          While the delete question is open the first two are ✓ and ✕; the small colour circles are a second line under the buttons.
          Nothing here moves or animates, and there are no words. */}
      {pill && !tour && (
        <div
          data-ui
          className="fixed z-[33] rounded-full"
          style={{
            left: pill.left,
            top: pill.top,
            width: pill.right - pill.left,
            height: pill.bottom - pill.top,
            background: engine.dark ? "#26262a" : "#ffffff",
            border: `1px solid ${engine.dark ? "rgba(216,213,204,0.22)" : "rgba(71,68,64,0.16)"}`,
            boxShadow: "0 2px 6px rgba(71,68,64,0.14), 0 14px 28px -14px rgba(71,68,64,0.45)",
          }}
        />
      )}
      {(tour ? [] : bubbles).map((b) => {
        const hot = bubbleHot(b);
        if (b.kind === "swatch") {
          return (
            <button
              key={b.color}
              data-ui
              aria-label={t("Colour {color}", { color: b.color ?? "" })}
              onClick={() => { engine.pressBubble(b); force(); }}
              onMouseDown={(e) => e.preventDefault()}
              className={`fixed z-[34] rounded-full ${pointerMode ? "hit-pad" : ""}`}
              style={{
                left: b.x - b.r,
                top: b.y - b.r,
                width: b.r * 2,
                height: b.r * 2,
                background: b.color,
                boxShadow: `inset 0 0 0 1px rgba(71,68,64,0.35), 0 0 0 ${engine.selectionColor() === b.color ? 3 : 2}px ${hot ? COLORS.gold : engine.dark ? "#171719" : "#ffffff"}`,
              }}
            />
          );
        }
        const label = bubbleLabel(b);
        // the icon grows and shrinks with its button (24 px in a 46 px button)
        const ic = (k: number) => Math.max(12, Math.round(b.r * 1.04 * k));
        const sw = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;
        return (
          <button
            key={b.kind}
            data-ui
            aria-label={label}
            title={label}
            disabled={b.off}
            onClick={() => { engine.pressBubble(b); force(); }}
            onMouseDown={(e) => e.preventDefault()}
            className={`fixed z-[34] flex items-center justify-center rounded-full ${pointerMode ? "hit-pad" : ""}`}
            style={{
              left: b.x - b.r,
              top: b.y - b.r,
              width: b.r * 2,
              height: b.r * 2,
              opacity: b.off ? 0.32 : 1,
              ...ring((hot && !b.off) || (b.kind === "color" && engine.paletteOpen) || (b.kind === "link" && !!engine.linkFrom) || (b.kind === "expand" && engine.isExpanded(engine.selectedGroup)) || (b.kind === "highlight" && engine.selCovered())),
              ...(pointerMode ? { borderWidth: 1.3 } : null),
            }}
          >
            {b.kind === "trash" && (
              <svg width={ic(1)} height={ic(1)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" />
              </svg>
            )}
            {b.kind === "color" && (
              /* a drop */
              <svg width={ic(1)} height={ic(1)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="M12 3.2c3.5 4.3 5.8 7.4 5.8 10.4a5.8 5.8 0 0 1-11.6 0c0-3 2.3-6.1 5.8-10.4z" />
              </svg>
            )}
            {b.kind === "yes" && (
              <svg width={ic(1.1)} height={ic(1.1)} viewBox="0 0 24 24" {...sw} strokeWidth="2.2" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
            {b.kind === "no" && (
              <svg width={ic(0.92)} height={ic(0.92)} viewBox="0 0 24 24" {...sw} strokeWidth="2.2" aria-hidden>
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            )}
            {b.kind === "up" && (
              <svg width={ic(1)} height={ic(1)} viewBox="0 0 24 24" {...sw} strokeWidth="2" aria-hidden>
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            )}
            {b.kind === "down" && (
              <svg width={ic(1)} height={ic(1)} viewBox="0 0 24 24" {...sw} strokeWidth="2" aria-hidden>
                <path d="M12 5v14M6 13l6 6 6-6" />
              </svg>
            )}
            {b.kind === "group" && (
              /* two upright cards, one stacked on the other */
              <svg width={ic(1.1)} height={ic(1.1)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <defs>
                  <mask id="group-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
                    <rect width="24" height="24" fill="white" />
                    <rect x="2.6" y="7.6" width="12.8" height="15.8" rx="3.4" fill="black" />
                  </mask>
                </defs>
                <g mask="url(#group-mask)">
                  <rect x="8.5" y="2.5" width="11" height="13" rx="2.2" />
                </g>
                <rect x="4" y="9" width="11" height="12.5" rx="2.2" />
              </svg>
            )}
            {b.kind === "out" && (
              /* the top card of a deck, pulled part of the way out: most of the card behind is still in the deck */
              <svg width={ic(1.1)} height={ic(1.1)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <defs>
                  <mask id="card-out-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
                    <rect width="24" height="24" fill="white" />
                    <rect x="2.6" y="8.1" width="13.8" height="15.8" rx="3.4" fill="black" />
                  </mask>
                </defs>
                <g mask="url(#card-out-mask)">
                  <rect x="7.4" y="3.2" width="10.6" height="13.2" rx="2" transform="rotate(14 12.7 9.8)" />
                </g>
                <rect x="4" y="9.6" width="11" height="12.4" rx="2.2" />
              </svg>
            )}
            {b.kind === "link" && (
              /* two chain links */
              <svg width={ic(1.05)} height={ic(1.05)} viewBox="0 0 24 24" {...sw} strokeWidth="2" aria-hidden>
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            )}
            {b.kind === "expand" && (
              /* an eye */
              <svg width={ic(1.1)} height={ic(1.1)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
            {b.kind === "highlight" && (
              /* a highlighter pen */
              <svg width={ic(1.05)} height={ic(1.05)} viewBox="0 0 24 24" {...sw} strokeWidth="1.8" aria-hidden>
                <path d="m9 11-6 6v3h9l3-3" />
                <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
              </svg>
            )}
            {b.kind === "ungroup" && (
              /* a cross inside a circle */
              <svg width={ic(1.05)} height={ic(1.05)} viewBox="0 0 24 24" {...sw} strokeWidth="1.9" aria-hidden>
                <circle cx="12" cy="12" r="8.6" />
                <path d="M9.1 9.1l5.8 5.8M14.9 9.1l-5.8 5.8" />
              </svg>
            )}
          </button>
        );
      })}

      {/* every card put away (covered face): the tiny pile on the left. Click it (or fist / pinch it) to bring them back */}
      {pile && (
        <button
          data-ui
          aria-label={t("Bring the cards back")}
          onClick={() => { engine.restoreAll(); force(); }}
          className="fixed z-[34] rounded-2xl transition hover:bg-black/5"
          style={{ left: pile.x, top: pile.y, width: pile.w, height: pile.h }}
        >
          <span className="kbd absolute left-1/2 top-full mt-1 -translate-x-1/2">
            {pile.count === 1 ? t("1 card") : t("{n} cards", { n: pile.count })}
          </span>
        </button>
      )}
      {/* touch / mouse: a little ripple under every tap / click on an empty place of the board */}
      {pointerMode &&
        ripples.map((r) => (
          <span
            key={r.id}
            aria-hidden
            className="tap-ripple pointer-events-none fixed z-[36]"
            style={{ left: r.x, top: r.y, color: engine.dark ? COLORS.gold : COLORS.umber }}
          />
        ))}
      {/* touch / mouse: a ring opens where a press was held (a card was picked, or the next drag draws a frame) */}
      {holdMark && pointerMode && (
        <div
          key={holdMark.k}
          aria-hidden
          className="hold-pop pointer-events-none fixed z-[35] h-16 w-16 rounded-full"
          style={{ left: holdMark.x, top: holdMark.y, border: `2px solid ${engine.dark ? COLORS.gold : COLORS.umber}` }}
        />
      )}
      {/* zoom: at the bottom right, in line with the buttons at the top right. (Not while the multi-selection's bar is at the bottom, the
          delete question is open, the camera's keyboard is up or the walkthrough is playing.) */}
      {(phase === "running" || pointerMode) && !tour && !engine.kbOpen && !pill && !engine.confirm && <ZoomControls engine={engine} onChange={force} />}
      <GroupBar engine={engine} onChange={force} />
      <DiagPanel engine={engine} />
      <SelectionBar engine={engine} onChange={force} />
      <VirtualKeyboard engine={engine} onChange={force} />
      {pointerMode ? <VoiceInput engine={engine} onChange={force} /> : <VoiceHud engine={engine} onChange={force} />}
      <TextMenu engine={engine} onChange={force} />
      {/* a phone: this hidden text box takes the keyboard focus inside the tap that makes a card, then hands it to the card's own */}
      <textarea
        ref={proxyRef}
        aria-hidden
        tabIndex={-1}
        className="pointer-events-none fixed bottom-0 left-0 h-px w-px resize-none opacity-0"
        style={{ fontSize: 16 }}
      />
      {/* the camera feed is only used for tracking and is never displayed */}
      <video
        ref={videoRef}
        className="pointer-events-none fixed left-0 top-0 h-px w-px opacity-0"
        playsInline
        muted
      />
      <HandOverlay engine={engine} />

      {(phase === "intro" || phase === "loading") && (
        <StartScreen
          loading={phase === "loading"}
          status={status}
          error={error}
          onNew={() => { engine.newBoard(); setTitleAsk((n) => n + 1); startPointer(); }}
          onLoad={(id) => { engine.openBoard(id); startPointer(); }}
          onTry={startCamera}
          boards={() => engine.boards()}
          onRename={(id, name) => engine.renameBoard(id, name)}
          onRemove={(id) => engine.removeBoard(id)}
          onOpenFile={openFile}
          onExport={exportBoard}
        />
      )}

      {walk && phase !== "intro" && phase !== "loading" && (
        <WalkthroughOffer
          onStart={() => { closeWalk(); setTour(true); }}
          onSkip={closeWalk}
        />
      )}

      {tour && <Walkthrough mode={phase === "running" ? "hands" : "pointer"} onClose={() => setTour(false)} />}
    </div>
  );
}
