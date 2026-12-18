import { useEffect, useRef, useState, type ReactNode } from "react";
import { dirOf, t, useLang } from "../lib/i18n";

/**
 * The walkthrough: a short, animated tour of the controls. Every step is a little looping scene (a drawing that plays itself) with a
 * title and one line under it. There are two tours: touch & mouse, and the camera's hand gestures.
 * The scenes are SVG with SMIL animation, so they need no scripts, and they are still pictures when the system asks for less motion.
 */

type Mode = "pointer" | "hands";

const INK = "#474440";
const CARD = "#D8D5CC";
const GOLD = "#E3D1A5";
const SOFT = "rgba(71,68,64,0.4)";

/* ---------------------------------------------------------------------------------------------------------------------------
 * a tiny way to write timelines: a list of [time (0…1 of the loop), value]; the value glides from one key to the next
 * ------------------------------------------------------------------------------------------------------------------------- */

type K = [number, number | string][];

/** a timeline always starts at 0 and ends at 1 */
function norm(k: K): K {
  const a = k.slice();
  if (a[0][0] > 0) a.unshift([0, a[0][1]]);
  if (a[a.length - 1][0] < 1) a.push([1, a[a.length - 1][1]]);
  return a;
}

function An({ a, k, d, ease = true }: { a: string; k: K; d: number; ease?: boolean }) {
  const n = norm(k);
  return (
    <animate
      attributeName={a}
      values={n.map((p) => p[1]).join(";")}
      keyTimes={n.map((p) => p[0]).join(";")}
      dur={`${d}s`}
      repeatCount="indefinite"
      calcMode={ease ? "spline" : "linear"}
      keySplines={ease ? Array(n.length - 1).fill(".4 0 .2 1").join(";") : undefined}
    />
  );
}

function Tr({ type, k, d, ease = true }: { type: "translate" | "scale"; k: K; d: number; ease?: boolean }) {
  const n = norm(k);
  return (
    <animateTransform
      attributeName="transform"
      type={type}
      values={n.map((p) => p[1]).join(";")}
      keyTimes={n.map((p) => p[0]).join(";")}
      dur={`${d}s`}
      repeatCount="indefinite"
      calcMode={ease ? "spline" : "linear"}
      keySplines={ease ? Array(n.length - 1).fill(".4 0 .2 1").join(";") : undefined}
    />
  );
}

const Fade = ({ k, d, children }: { k: K; d: number; children: ReactNode }) => (
  <g opacity={norm(k)[0][1]}>
    <An a="opacity" k={k} d={d} ease={false} />
    {children}
  </g>
);

const Move = ({ k, d, children }: { k: K; d: number; children: ReactNode }) => (
  <g>
    <Tr type="translate" k={k} d={d} />
    {children}
  </g>
);

/** every scene fades in at the start of its loop and out at the end */
const Scene = ({ d, children }: { d: number; children: ReactNode }) => (
  <Fade d={d} k={[[0, 0], [0.025, 1], [0.94, 1], [1, 0]]}>{children}</Fade>
);

/* ---------------------------------------------------------------------------------------------------------------------------
 * the pieces the scenes are made of
 * ------------------------------------------------------------------------------------------------------------------------- */

const Card = ({ x, y, w = 84, h = 54, text = true }: { x: number; y: number; w?: number; h?: number; text?: boolean }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect y="2.5" width={w} height={h} rx="10" fill="rgba(71,68,64,0.16)" />
    <rect width={w} height={h} rx="10" fill={CARD} />
    {text && (
      <>
        <rect x="10" y="14" width={w * 0.55} height="4" rx="2" fill={SOFT} />
        <rect x="10" y="24" width={w * 0.4} height="4" rx="2" fill={SOFT} />
        {h > 56 && <rect x="10" y="34" width={w * 0.48} height="4" rx="2" fill={SOFT} />}
      </>
    )}
  </g>
);

/** a finger (or the mouse) on the screen */
function Touch({ d, show, path, press }: { d: number; show: K; path: K; press: K }) {
  return (
    <Fade d={d} k={show}>
      <Move d={d} k={path}>
        <g>
          <Tr type="scale" d={d} k={press} />
          <circle r="11" fill="rgba(71,68,64,0.13)" stroke={INK} strokeWidth="1.6" />
        </g>
      </Move>
    </Fade>
  );
}

/** the ring that opens when something is tapped */
const Ripple = ({ x, y, t, d }: { x: number; y: number; t: number; d: number }) => (
  <circle cx={x} cy={y} r="10" fill="none" stroke={INK} strokeWidth="1.5" opacity="0">
    <An a="r" d={d} ease={false} k={[[0, 10], [t, 10], [t + 0.1, 28]]} />
    <An a="opacity" d={d} ease={false} k={[[0, 0], [t, 0], [t + 0.01, 0.55], [t + 0.11, 0]]} />
  </circle>
);

/** the ring that grows while a press is held */
const HoldRing = ({ x, y, t0, t1, d }: { x: number; y: number; t0: number; t1: number; d: number }) => (
  <circle cx={x} cy={y} r="11" fill="none" stroke={INK} strokeWidth="2" opacity="0">
    <An a="r" d={d} ease={false} k={[[0, 11], [t0, 11], [t1, 36]]} />
    <An a="opacity" d={d} ease={false} k={[[0, 0], [t0, 0], [t0 + 0.02, 0.5], [t1, 0]]} />
  </circle>
);

const Check = ({ x, y, t, d }: { x: number; y: number; t: number; d: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <g opacity="0">
      <An a="opacity" d={d} ease={false} k={[[0, 0], [t, 0], [t + 0.01, 1]]} />
      <Tr type="scale" d={d} k={[[0, 0], [t, 0], [t + 0.04, 1.25], [t + 0.08, 1]]} />
      <circle r="8" fill={INK} />
      <path d="M-3.5 0.3l2.5 2.5 4.5-5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </g>
);

const Outline = ({ x, y, w, h, t, d, off }: { x: number; y: number; w: number; h: number; t: number; d: number; off?: number }) => (
  <rect x={x - 4} y={y - 4} width={w + 8} height={h + 8} rx="14" fill="none" stroke={INK} strokeWidth="2.5" opacity="0">
    <An a="opacity" d={d} ease={false} k={off ? [[0, 0], [t, 0], [t + 0.04, 1], [off, 1], [off + 0.05, 0]] : [[0, 0], [t, 0], [t + 0.04, 1]]} />
  </rect>
);

/* ---------------------------------------------------------------------------------------------------------------------------
 * touch & mouse
 * ------------------------------------------------------------------------------------------------------------------------- */

/** double-tap on empty canvas: a card appears */
function PNew() {
  const D = 4.6;
  const cx = 150;
  const cy = 86;
  return (
    <Scene d={D}>
      <Touch d={D} show={[[0.05, 0], [0.1, 1], [0.44, 1], [0.54, 0]]} path={[[0, `${cx} ${cy}`]]} press={[[0, 1], [0.14, 1], [0.17, 0.76], [0.21, 1], [0.3, 1], [0.33, 0.76], [0.37, 1]]} />
      <Ripple x={cx} y={cy} t={0.17} d={D} />
      <Ripple x={cx} y={cy} t={0.32} d={D} />
      <g transform={`translate(${cx} ${cy})`}>
        <g opacity="0">
          <An a="opacity" d={D} ease={false} k={[[0, 0], [0.4, 0], [0.46, 1]]} />
          <Tr type="scale" d={D} k={[[0, 0.4], [0.4, 0.4], [0.52, 1]]} />
          <Card x={-42} y={-27} />
        </g>
      </g>
    </Scene>
  );
}

/** tap a card: it is selected and its buttons appear; tap its text: type */
function PSelect() {
  const D = 6;
  const X = 102;
  const Y = 46;
  const W = 96;
  const H = 62;
  const cx = X + W / 2;
  return (
    <Scene d={D}>
      <Card x={X} y={Y} w={W} h={H} text={false} />
      <Fade d={D} k={[[0, 0.35], [0.58, 0.35], [0.62, 0]]}>
        <rect x={X + 12} y={Y + 20} width="44" height="4" rx="2" fill={INK} />
      </Fade>
      <rect x={X + 12} y={Y + 20} height="4" rx="2" fill={INK} fillOpacity="0.5" width="0">
        <An a="width" d={D} k={[[0, 0], [0.6, 0], [0.76, 58]]} />
      </rect>
      <rect x={X + 12} y={Y + 33} height="4" rx="2" fill={INK} fillOpacity="0.5" width="0">
        <An a="width" d={D} k={[[0, 0], [0.76, 0], [0.88, 40]]} />
      </rect>
      {/* the cursor */}
      <Fade d={D} k={[[0, 0], [0.56, 0], [0.58, 1], [0.93, 1], [0.96, 0]]}>
        <g>
          <animate attributeName="opacity" values="1;0" calcMode="discrete" dur="0.9s" repeatCount="indefinite" />
          <rect width="2" height="11" rx="1" fill={INK}>
            <An a="x" d={D} k={[[0, X + 12], [0.6, X + 12], [0.76, X + 72], [0.77, X + 12], [0.88, X + 54]]} />
            <An a="y" d={D} k={[[0, Y + 17], [0.76, Y + 17], [0.77, Y + 30]]} ease={false} />
          </rect>
        </g>
      </Fade>
      <Outline x={X} y={Y} w={W} h={H} t={0.27} d={D} />
      <Touch
        d={D}
        show={[[0, 0], [0.04, 1], [0.62, 1], [0.68, 0]]}
        path={[[0, "236 142"], [0.05, "236 142"], [0.22, `${cx} 72`], [0.36, `${cx} 72`], [0.5, "128 86"]]}
        press={[[0, 1], [0.23, 1], [0.26, 0.76], [0.3, 1], [0.53, 1], [0.56, 0.76], [0.6, 1]]}
      />
      <Ripple x={cx} y={72} t={0.25} d={D} />
      <Ripple x={128} y={86} t={0.55} d={D} />
    </Scene>
  );
}

/** hold a card, then tap more: they are picked and a bar appears */
function PPick() {
  const D = 6.4;
  return (
    <Scene d={D}>
      <Card x={34} y={34} />
      <Card x={182} y={34} />
      <Outline x={34} y={34} w={84} h={54} t={0.34} d={D} />
      <Outline x={182} y={34} w={84} h={54} t={0.58} d={D} />
      <Check x={34} y={34} t={0.34} d={D} />
      <Check x={182} y={34} t={0.58} d={D} />
      <HoldRing x={76} y={62} t0={0.12} t1={0.34} d={D} />
      <Touch
        d={D}
        show={[[0, 0], [0.05, 1], [0.64, 1], [0.7, 0]]}
        path={[[0, "76 62"], [0.38, "76 62"], [0.52, "224 62"]]}
        press={[[0, 1], [0.11, 1], [0.14, 0.76], [0.35, 0.76], [0.38, 1], [0.55, 1], [0.58, 0.76], [0.62, 1]]}
      />
      <Ripple x={224} y={62} t={0.57} d={D} />
    </Scene>
  );
}

/** hold empty canvas, then drag a frame round two cards (they are far apart: even with their outlines there is room between them) */
function PFrame() {
  const D = 6.4;
  return (
    <Scene d={D}>
      <Card x={46} y={40} w={84} h={52} />
      <Card x={176} y={86} w={84} h={52} />
      <Outline x={46} y={40} w={84} h={52} t={0.48} d={D} />
      <Outline x={176} y={86} w={84} h={52} t={0.6} d={D} />
      <Check x={46} y={40} t={0.48} d={D} />
      <Check x={176} y={86} t={0.6} d={D} />
      <Fade d={D} k={[[0, 0], [0.31, 0], [0.33, 1], [0.64, 1], [0.7, 0]]}>
        <rect x="26" y="26" rx="6" fill="rgba(71,68,64,0.06)" stroke={INK} strokeWidth="1.6" strokeDasharray="5 4" width="0" height="0">
          <An a="width" d={D} k={[[0, 0], [0.32, 0], [0.62, 244]]} />
          <An a="height" d={D} k={[[0, 0], [0.32, 0], [0.62, 124]]} />
        </rect>
      </Fade>
      <HoldRing x={26} y={26} t0={0.1} t1={0.3} d={D} />
      <Touch
        d={D}
        show={[[0, 0], [0.05, 1], [0.66, 1], [0.72, 0]]}
        path={[[0, "26 26"], [0.32, "26 26"], [0.62, "270 150"]]}
        press={[[0, 1], [0.09, 1], [0.12, 0.76], [0.64, 0.76], [0.68, 1]]}
      />
    </Scene>
  );
}

/** group: two picked cards (with room between them) slide together and become one deck */
function PGroup() {
  const D = 6.4;
  const cw = 84;
  const ch = 54;
  return (
    <Scene d={D}>
      {/* the card that ends up behind … */}
      <Move d={D} k={[[0, "0 0"], [0.3, "0 0"], [0.5, "-64 10"]]}>
        <Card x={176} y={58} w={cw} h={ch} />
        <Fade d={D} k={[[0, 1], [0.3, 1], [0.38, 0]]}>
          <Outline x={176} y={58} w={cw} h={ch} t={0} d={D} />
          <Check x={176} y={58} t={0} d={D} />
        </Fade>
      </Move>
      {/* … and the one on top */}
      <Move d={D} k={[[0, "0 0"], [0.3, "0 0"], [0.5, "68 2"]]}>
        <Card x={36} y={52} w={cw} h={ch} />
        <Fade d={D} k={[[0, 1], [0.3, 1], [0.38, 0]]}>
          <Outline x={36} y={52} w={cw} h={ch} t={0} d={D} />
          <Check x={36} y={52} t={0} d={D} />
        </Fade>
      </Move>
    </Scene>
  );
}

/** link: a deck goes under another card */
function PLink() {
  const D = 7;
  const cw = 84;
  const ch = 54;
  return (
    <Scene d={D}>
      {/* the card the deck will go under */}
      <Card x={186} y={20} w={cw} h={ch} />
      {/* a deck: it glides to the other card and stops right under it */}
      <Move d={D} k={[[0, "0 0"], [0.3, "0 0"], [0.58, "150 4"]]}>
        <Card x={36} y={96} w={cw} h={ch} text={false} />
        <Card x={30} y={90} w={cw} h={ch} />
      </Move>
      {/* the link between them */}
      <Fade d={D} k={[[0, 0], [0.62, 0], [0.7, 1]]}>
        <path d="M228 74v14" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeDasharray="1 5" />
      </Fade>
    </Scene>
  );
}

/** pinch: the board zooms; pinch while typing: the text gets bigger */
function PZoom() {
  const D = 7.4;
  return (
    <Scene d={D}>
      {/* the board zooms */}
      <Fade d={D} k={[[0, 1], [0.44, 1], [0.5, 0]]}>
        <g transform="translate(150 85)">
          <g>
            <Tr type="scale" d={D} k={[[0, 1], [0.14, 1], [0.34, 1.4]]} />
            <Card x={-92} y={-34} w={76} h={46} />
            <Card x={12} y={-8} w={76} h={46} />
          </g>
        </g>
        <Touch d={D} show={[[0, 0], [0.04, 1], [0.38, 1], [0.44, 0]]} path={[[0, "122 85"], [0.14, "122 85"], [0.34, "78 85"]]} press={[[0, 1], [0.08, 1], [0.11, 0.8], [0.36, 0.8], [0.4, 1]]} />
        <Touch d={D} show={[[0, 0], [0.04, 1], [0.38, 1], [0.44, 0]]} path={[[0, "178 85"], [0.14, "178 85"], [0.34, "222 85"]]} press={[[0, 1], [0.08, 1], [0.11, 0.8], [0.36, 0.8], [0.4, 1]]} />
      </Fade>
      {/* the text of the typed card grows and shrinks */}
      <Fade d={D} k={[[0, 0], [0.5, 0], [0.55, 1]]}>
        <Card x={86} y={30} w={128} h={84} text={false} />
        <Outline x={86} y={30} w={128} h={84} t={0} d={D} />
        <text x="150" y="86" textAnchor="middle" fontWeight="600" fill={INK} fontFamily="inherit" fontSize="18">
          {t("Aa")}
          <An a="font-size" d={D} k={[[0, 18], [0.6, 18], [0.78, 40], [0.84, 40], [0.92, 22]]} />
        </text>
        <Touch d={D} show={[[0, 0], [0.56, 0], [0.58, 1], [0.94, 1], [0.97, 0]]} path={[[0, "122 142"], [0.6, "122 142"], [0.78, "82 142"], [0.84, "82 142"], [0.92, "112 142"]]} press={[[0, 1], [0.58, 1], [0.6, 0.8], [0.93, 0.8], [0.96, 1]]} />
        <Touch d={D} show={[[0, 0], [0.56, 0], [0.58, 1], [0.94, 1], [0.97, 0]]} path={[[0, "178 142"], [0.6, "178 142"], [0.78, "218 142"], [0.84, "218 142"], [0.92, "188 142"]]} press={[[0, 1], [0.58, 1], [0.6, 0.8], [0.93, 0.8], [0.96, 1]]} />
      </Fade>
    </Scene>
  );
}

/** the microphone: tap to dictate, hold to switch the language */
function PVoice() {
  const D = 6.6;
  const mx = 258;
  const my = 66;
  return (
    <Scene d={D}>
      <Card x={30} y={46} w={150} h={76} text={false} />
      {[0, 1, 2].map((i) => (
        <rect key={i} x={44} y={62 + i * 15} height="4" rx="2" fill={INK} fillOpacity="0.5" width="0">
          <An a="width" d={D} k={[[0, 0], [0.3 + i * 0.12, 0], [0.4 + i * 0.12, [112, 92, 62][i]]]} />
        </rect>
      ))}
      {/* the menu button, and the microphone under it */}
      <g transform="translate(258 26)">
        <circle r="13" fill="#fff" stroke={INK} strokeWidth="1.4" />
        <path d="M-5 -3.5h10M-5 0h10M-5 3.5h10" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      </g>
      {/* the sound waves while it listens */}
      <Fade d={D} k={[[0, 0], [0.26, 0], [0.28, 1], [0.62, 1], [0.66, 0]]}>
        {[0, 0.55].map((b) => (
          <circle key={b} cx={mx} cy={my} r="16" fill="none" stroke={GOLD} strokeWidth="2.5">
            <animate attributeName="r" values="16;34" dur="1.1s" begin={`${b}s`} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.8;0" dur="1.1s" begin={`${b}s`} repeatCount="indefinite" />
          </circle>
        ))}
      </Fade>
      <circle cx={mx} cy={my} r="16" fill={INK}>
        <An a="fill" d={D} ease={false} k={[[0, INK], [0.2, INK], [0.22, GOLD], [0.64, GOLD], [0.66, INK]]} />
      </circle>
      <g transform={`translate(${mx} ${my})`} fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <g stroke="#fff">
          <An a="stroke" d={D} ease={false} k={[[0, "#fff"], [0.2, "#fff"], [0.22, INK], [0.64, INK], [0.66, "#fff"]]} />
          <rect x="-3.2" y="-8.5" width="6.4" height="10.5" rx="3.2" />
          <path d="M-6.4 -1.2a6.4 6.4 0 0 0 12.8 0M0 5.2v3.6" />
        </g>
      </g>
      {/* the closing ring while the button is held */}
      <circle cx={mx} cy={my} r="21" fill="none" stroke={INK} strokeWidth="2.5" pathLength="100" strokeDasharray="100" strokeDashoffset="100" strokeLinecap="round" transform={`rotate(-90 ${mx} ${my})`}>
        <An a="stroke-dashoffset" d={D} ease={false} k={[[0, 100], [0.72, 100], [0.84, 0]]} />
        <An a="opacity" d={D} ease={false} k={[[0, 0], [0.71, 0], [0.72, 1], [0.86, 1], [0.88, 0]]} />
      </circle>
      {/* the language badge */}
      <g transform={`translate(${mx + 12} ${my + 12})`}>
        <circle r="8" fill="#fff" stroke={INK} strokeWidth="1.2" />
        <Fade d={D} k={[[0, 1], [0.83, 1], [0.85, 0]]}>
          <text y="2.6" fontSize="7" fontWeight="700" textAnchor="middle" fill={INK} fontFamily="inherit">
            EN
          </text>
        </Fade>
        <Fade d={D} k={[[0, 0], [0.83, 0], [0.85, 1]]}>
          <text y="2.8" fontSize="8" fontWeight="700" textAnchor="middle" fill={INK} fontFamily="Estedad, Inter, sans-serif">
            فا
          </text>
        </Fade>
      </g>
      <Touch
        d={D}
        show={[[0, 0], [0.05, 1], [0.3, 1], [0.34, 0], [0.68, 0], [0.7, 1], [0.9, 1], [0.94, 0]]}
        path={[[0, "200 120"], [0.06, "200 120"], [0.18, `${mx} ${my}`], [0.34, `${mx} ${my}`], [0.68, `${mx} ${my}`]]}
        press={[[0, 1], [0.19, 1], [0.22, 0.76], [0.26, 1], [0.7, 1], [0.72, 0.76], [0.88, 0.76], [0.92, 1]]}
      />
      <Ripple x={mx} y={my} t={0.21} d={D} />
    </Scene>
  );
}

/** the three round buttons at the top right: the moon (dark mode), the download arrow (a .md file) and the menu */
function PMenu() {
  const D = 6.6;
  const moon = "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z";
  const down = "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14";
  const icon = (d: string, stroke = INK) => (
    <g transform="translate(-6.2 -6.2) scale(0.52)" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </g>
  );
  return (
    <Scene d={D}>
      {/* the board goes dark */}
      <rect width="300" height="170" rx="18" fill="#1d1d20" opacity="0">
        <An a="opacity" d={D} ease={false} k={[[0, 0], [0.2, 0], [0.3, 1]]} />
      </rect>
      <Card x={36} y={64} w={76} h={48} />
      <Card x={128} y={88} w={76} h={48} />
      {/* the moon */}
      <g transform="translate(206 26)">
        <circle r="13" fill="#fff" stroke={INK} strokeWidth="1.4" />
        <circle r="13" fill={INK} opacity="0">
          <An a="opacity" d={D} ease={false} k={[[0, 0], [0.2, 0], [0.21, 1]]} />
        </circle>
        {icon(moon)}
        <g opacity="0">
          <An a="opacity" d={D} ease={false} k={[[0, 0], [0.2, 0], [0.21, 1]]} />
          {icon(moon, "#fff")}
        </g>
      </g>
      {/* the download arrow */}
      <g transform="translate(236 26)">
        <circle r="13" fill="#fff" stroke={INK} strokeWidth="1.4" />
        {icon(down)}
      </g>
      {/* the menu */}
      <g transform="translate(266 26)">
        <circle r="13" fill="#fff" stroke={INK} strokeWidth="1.4" />
        <path d="M-5 -3.5h10M-5 0h10M-5 3.5h10" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      </g>
      {/* the file that was saved */}
      <Move d={D} k={[[0, "0 14"], [0.6, "0 14"], [0.72, "0 0"]]}>
        <Fade d={D} k={[[0, 0], [0.6, 0], [0.7, 1]]}>
          <g transform="translate(24 124)">
            <rect y="2" width="82" height="32" rx="10" fill="rgba(71,68,64,0.14)" />
            <rect width="82" height="32" rx="10" fill="#fff" stroke="rgba(71,68,64,0.18)" />
            <path d="M14 8h8l5 5v13h-13z M22 8v5h5" fill="none" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
            <text x="36" y="20.5" fontSize="9" fontWeight="600" fill={INK} fontFamily="inherit">
              {t("board.md")}
            </text>
          </g>
        </Fade>
      </Move>
      <Touch
        d={D}
        show={[[0, 0], [0.05, 1], [0.78, 1], [0.84, 0]]}
        path={[[0, "176 134"], [0.06, "176 134"], [0.16, "206 26"], [0.38, "206 26"], [0.48, "236 26"], [0.78, "236 26"]]}
        press={[[0, 1], [0.17, 1], [0.2, 0.76], [0.24, 1], [0.49, 1], [0.52, 0.76], [0.56, 1]]}
      />
      <Ripple x={206} y={26} t={0.19} d={D} />
      <Ripple x={236} y={26} t={0.51} d={D} />
    </Scene>
  );
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * the camera: hands
 * ------------------------------------------------------------------------------------------------------------------------- */

type Pose = "point" | "pinch" | "fist" | "open" | "rock" | "phone";

/** a hand, drawn as a simple outline: the back of a right hand, the thumb on the left. The palm's centre is at 0 0. */
function Hand({ pose }: { pose: Pose }) {
  const xs = [-9.75, -3.25, 3.25, 9.75];
  const up: Record<Pose, boolean[]> = {
    point: [true, false, false, false],
    pinch: [false, false, false, false],
    fist: [false, false, false, false],
    open: [true, true, true, true],
    rock: [true, false, false, true],
    phone: [false, false, false, true],
  };
  const cap = (x1: number, y1: number, x2: number, y2: number, k: string) => (
    <g key={k} strokeLinecap="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth="6.6" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth="3.8" />
    </g>
  );
  const thumb: Record<Pose, [number, number, number, number]> = {
    point: [-11, 8, -4, 4],
    pinch: [-11, 8, -20, -14],
    fist: [-10, 4, 6, 2],
    open: [-11, 8, -25, -4],
    rock: [-10, 4, 5, 3],
    phone: [-11, 8, -26, -8],
  };
  const tipped = pose === "pinch";
  return (
    <g>
      {xs.map((x, i) => (up[pose][i] ? cap(x, -6, x, -27, `f${i}`) : null))}
      {tipped && cap(-9.75, -6, -19, -19, "idx")}
      {pose !== "fist" && pose !== "rock" && pose !== "point" && cap(...thumb[pose], "th")}
      <rect x="-13" y="-8" width="26" height="25" rx="9" fill="#fff" stroke={INK} strokeWidth="1.6" />
      {xs.map((x, i) => (!up[pose][i] && !(tipped && i === 0) ? <circle key={`k${i}`} cx={x} cy="-6" r="3.6" fill="#fff" stroke={INK} strokeWidth="1.3" /> : null))}
      {(pose === "fist" || pose === "rock" || pose === "point") && cap(...thumb[pose], "th2")}
      {tipped && <circle cx="-19.5" cy="-18" r="2.6" fill={GOLD} stroke={INK} strokeWidth="1" />}
    </g>
  );
}

const H = ({ x, y, s = 1.25, pose, children }: { x: number; y: number; s?: number; pose: Pose; children?: ReactNode }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <Hand pose={pose} />
    {children}
  </g>
);

const Label = ({ x, y, children }: { x: number; y: number; children: ReactNode }) => (
  <text x={x} y={y} fontSize="9" fontWeight="600" textAnchor="middle" fill={INK} fillOpacity="0.7" fontFamily="inherit">
    {children}
  </text>
);

/** the index finger held up on empty canvas: a ring fills, a card appears */
function HNew() {
  const D = 5.4;
  const tx = 150;
  const ty = 66;
  return (
    <Scene d={D}>
      <Fade d={D} k={[[0, 0], [0.06, 1], [0.6, 1], [0.7, 0]]}>
        <Move d={D} k={[[0, "0 14"], [0.1, "0 0"]]}>
          <H x={tx + 12} y={ty + 40} pose="point" />
        </Move>
      </Fade>
      <circle cx={tx} cy={ty} r="14" fill="none" stroke="rgba(71,68,64,0.2)" strokeWidth="2.5" />
      <circle cx={tx} cy={ty} r="14" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset="100" transform={`rotate(-90 ${tx} ${ty})`}>
        <An a="stroke-dashoffset" d={D} ease={false} k={[[0, 100], [0.14, 100], [0.56, 0]]} />
        <An a="opacity" d={D} ease={false} k={[[0, 1], [0.58, 1], [0.6, 0]]} />
      </circle>
      <g transform={`translate(${tx} ${ty + 12})`}>
        <g opacity="0">
          <An a="opacity" d={D} ease={false} k={[[0, 0], [0.6, 0], [0.66, 1]]} />
          <Tr type="scale" d={D} k={[[0, 0.4], [0.6, 0.4], [0.72, 1]]} />
          <Card x={-42} y={-27} />
        </g>
      </g>
      <Label x={150} y={160}>{t("hold your index finger up")}</Label>
    </Scene>
  );
}

/** pinch: move a card */
function HPinch() {
  const D = 6;
  return (
    <Scene d={D}>
      <Move d={D} k={[[0, "0 0"], [0.3, "0 0"], [0.7, "110 0"]]}>
        <Card x={36} y={50} w={84} h={54} />
        <Fade d={D} k={[[0, 0], [0.06, 1], [0.78, 1], [0.86, 0]]}>
          <Fade d={D} k={[[0, 1], [0.18, 1], [0.2, 0]]}>
            <H x={108} y={104} pose="open" />
          </Fade>
          <Fade d={D} k={[[0, 0], [0.2, 0], [0.22, 1]]}>
            <H x={108} y={104} pose="pinch" />
          </Fade>
        </Fade>
      </Move>
      <Label x={150} y={160}>{t("pinch to move · pinch the canvas to pan")}</Label>
    </Scene>
  );
}

/** a fist selects; a second fist shows the buttons */
function HFist() {
  const D = 6.4;
  const X = 104;
  const Y = 40;
  return (
    <Scene d={D}>
      <Card x={X} y={Y} w={92} h={58} />
      <Outline x={X} y={Y} w={92} h={58} t={0.32} d={D} />
      <Fade d={D} k={[[0, 0], [0.08, 1], [0.84, 1], [0.92, 0]]}>
        <Move d={D} k={[[0, "230 150"], [0.08, "230 150"], [0.26, "176 98"]]}>
          <g>
            <Tr type="scale" d={D} k={[[0, 1], [0.28, 1], [0.32, 0.88], [0.4, 1], [0.54, 1], [0.58, 0.88], [0.66, 1]]} />
            <Fade d={D} k={[[0, 1], [0.28, 1], [0.3, 0]]}>
              <Hand pose="open" />
            </Fade>
            <Fade d={D} k={[[0, 0], [0.28, 0], [0.3, 1]]}>
              <Hand pose="fist" />
            </Fade>
          </g>
        </Move>
      </Fade>
      <Label x={150} y={162}>{t("fist to select · again for its buttons")}</Label>
    </Scene>
  );
}

/** the second hand pinches empty canvas and drags a frame round two cards (far apart, so even their outlines do not touch) */
function HFrame() {
  const D = 6.4;
  return (
    <Scene d={D}>
      <Card x={46} y={38} w={84} h={52} />
      <Card x={176} y={84} w={84} h={52} />
      <Outline x={46} y={38} w={84} h={52} t={0.46} d={D} />
      <Outline x={176} y={84} w={84} h={52} t={0.62} d={D} />
      <Check x={46} y={38} t={0.46} d={D} />
      <Check x={176} y={84} t={0.62} d={D} />
      <Fade d={D} k={[[0, 0], [0.24, 0], [0.26, 1], [0.7, 1], [0.76, 0]]}>
        <rect x="26" y="30" rx="6" fill="rgba(71,68,64,0.06)" stroke={INK} strokeWidth="1.6" strokeDasharray="5 4" width="0" height="0">
          <An a="width" d={D} k={[[0, 0], [0.26, 0], [0.66, 244]]} />
          <An a="height" d={D} k={[[0, 0], [0.26, 0], [0.66, 120]]} />
        </rect>
      </Fade>
      <Fade d={D} k={[[0, 0], [0.06, 1], [0.78, 1], [0.86, 0]]}>
        <Move d={D} k={[[0, "0 0"], [0.26, "0 0"], [0.66, "244 120"]]}>
          <H x={50} y={52} pose="pinch" />
        </Move>
      </Fade>
      <Label x={150} y={16}>{t("second hand: pinch the canvas and drag")}</Label>
    </Scene>
  );
}

/** rock sign: keyboard; phone sign: voice */
function HType() {
  const D = 7;
  return (
    <Scene d={D}>
      <Fade d={D} k={[[0, 0], [0.04, 1], [0.44, 1], [0.5, 0]]}>
        <H x={74} y={92} s={1.5} pose="rock" />
        <Label x={74} y={152}>{t("rock sign")}</Label>
      </Fade>
      <Fade d={D} k={[[0, 0], [0.5, 0], [0.54, 1], [0.94, 1], [0.97, 0]]}>
        <H x={74} y={92} s={1.5} pose="phone" />
        <Label x={74} y={152}>{t("phone sign")}</Label>
      </Fade>
      {/* a keyboard */}
      <Move d={D} k={[[0, "0 10"], [0.2, "0 10"], [0.28, "0 0"]]}>
        <Fade d={D} k={[[0, 0], [0.2, 0], [0.28, 1], [0.44, 1], [0.5, 0]]}>
          <g transform="translate(150 54)">
            <rect y="2" width="130" height="66" rx="12" fill="rgba(71,68,64,0.14)" />
            <rect width="130" height="66" rx="12" fill="#fff" stroke="rgba(71,68,64,0.2)" />
            {[0, 1, 2].map((r) =>
              Array.from({ length: 8 - r }).map((_, c) => <rect key={`${r}${c}`} x={10 + c * 14 + r * 7} y={9 + r * 15} width="10" height="10" rx="3" fill={CARD} />),
            )}
            <rect x="26" y="54" width="78" height="8" rx="4" fill={CARD} />
          </g>
        </Fade>
      </Move>
      {/* the microphone */}
      <Fade d={D} k={[[0, 0], [0.68, 0], [0.74, 1], [0.94, 1], [0.97, 0]]}>
        <g transform="translate(212 84)">
          {[0, 0.55].map((b) => (
            <circle key={b} r="22" fill="none" stroke={GOLD} strokeWidth="3">
              <animate attributeName="r" values="22;44" dur="1.1s" begin={`${b}s`} repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.8;0" dur="1.1s" begin={`${b}s`} repeatCount="indefinite" />
            </circle>
          ))}
          <circle r="22" fill={GOLD} />
          <g fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round">
            <rect x="-4" y="-11" width="8" height="14" rx="4" />
            <path d="M-8.4 -1.5a8.4 8.4 0 0 0 16.8 0M0 7v5" />
          </g>
        </g>
      </Fade>
    </Scene>
  );
}

/** palms together: tidy up; both fists: dark mode */
function HBoard() {
  const D = 8;
  const pos: [number, number, number, number][] = [
    [18, 30, 14, 76],
    [118, 58, 86, 76],
    [200, 24, 158, 76],
    [66, 104, 230, 76],
  ];
  return (
    <Scene d={D}>
      <rect width="300" height="170" rx="18" fill="#1d1d20" opacity="0">
        <An a="opacity" d={D} ease={false} k={[[0, 0], [0.7, 0], [0.8, 1], [0.93, 1]]} />
      </rect>
      {pos.map(([x, y, tx, ty], i) => (
        <Move key={i} d={D} k={[[0, "0 0"], [0.4, "0 0"], [0.52, `${tx - x} ${ty - y}`]]}>
          <Card x={x} y={y} w={60} h={40} />
        </Move>
      ))}
      <Fade d={D} k={[[0, 0], [0.04, 1], [0.5, 1], [0.56, 0]]}>
        <Move d={D} k={[[0, "-78 0"], [0.04, "-78 0"], [0.3, "0 0"]]}>
          <g transform="translate(135 118) scale(1.15)">
            <Hand pose="open" />
          </g>
        </Move>
        <Move d={D} k={[[0, "78 0"], [0.04, "78 0"], [0.3, "0 0"]]}>
          <g transform="translate(165 118) scale(-1.15 1.15)">
            <Hand pose="open" />
          </g>
        </Move>
      </Fade>
      <Fade d={D} k={[[0, 0], [0.6, 0], [0.64, 1], [0.94, 1], [0.97, 0]]}>
        <H x={108} y={104} s={1.1} pose="fist" />
        <H x={192} y={104} s={1.1} pose="fist" />
      </Fade>
      <Label x={150} y={26}>
        <tspan>{t("palms together: tidy up")}</tspan>
        <An a="fill-opacity" d={D} ease={false} k={[[0, 0.7], [0.55, 0.7], [0.58, 0]]} />
      </Label>
      <text x="150" y="26" fontSize="9" fontWeight="600" textAnchor="middle" fill="#d8d5cc" fontFamily="inherit" opacity="0">
        {t("both fists: dark mode")}
        <An a="opacity" d={D} ease={false} k={[[0, 0], [0.62, 0], [0.66, 0.85]]} />
      </text>
    </Scene>
  );
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * the tours
 * ------------------------------------------------------------------------------------------------------------------------- */

interface Step {
  title: string;
  text: string;
  dur: number;
  scene: () => ReactNode;
}

const POINTER: Step[] = [
  { title: "New card", text: "Double-tap (or double-click) empty canvas.", dur: 4.6, scene: PNew },
  { title: "Select and type", text: "Tap a card to select it. Tap its text to type.", dur: 6, scene: PSelect },
  { title: "Pick several", text: "Hold a card, then tap more cards to pick them.", dur: 6.4, scene: PPick },
  { title: "Frame select", text: "Hold empty canvas, then drag around the cards.", dur: 6.4, scene: PFrame },
  { title: "Group", text: "Group the picked cards into one deck.", dur: 6.4, scene: PGroup },
  { title: "Link", text: "Link puts a card or a deck under another card.", dur: 7, scene: PLink },
  { title: "Zoom and text size", text: "Pinch to zoom, or use the buttons at the bottom right. Pinch while typing to size the text.", dur: 7.4, scene: PZoom },
  { title: "Voice", text: "Tap the mic to dictate. Hold it to switch language.", dur: 6.6, scene: PVoice },
  { title: "Menu and files", text: "Moon turns on dark mode, the arrow saves a .md file. The menu has the rest.", dur: 7, scene: PMenu },
];

const HANDS: Step[] = [
  { title: "New card", text: "Hold your index finger up on empty canvas.", dur: 5.4, scene: HNew },
  { title: "Move", text: "Pinch a card to move it, or the canvas to pan.", dur: 6, scene: HPinch },
  { title: "Select", text: "Make a fist over a card. Again: its buttons.", dur: 6.4, scene: HFist },
  { title: "Several cards", text: "With your second hand, pinch cards or drag a frame.", dur: 6.4, scene: HFrame },
  { title: "Type", text: "Rock sign opens the keyboard. Phone sign, voice.", dur: 7, scene: HType },
  { title: "Board", text: "Palms together: tidy up. Both fists: dark mode.", dur: 8, scene: HBoard },
];

/* ---------------------------------------------------------------------------------------------------------------------------
 * the window
 * ------------------------------------------------------------------------------------------------------------------------- */

interface Props {
  mode: Mode;
  onClose: () => void;
}

export default function Walkthrough({ mode, onClose }: Props) {
  const lang = useLang();
  const steps = mode === "hands" ? HANDS : POINTER;
  const [i, setI] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const step = steps[i];
  const last = i === steps.length - 1;
  const Draw = step.scene;

  const next = () => (last ? onClose() : setI((n) => n + 1));
  const back = () => setI((n) => Math.max(0, n - 1));

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setI((n) => Math.min(steps.length - 1, n + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setI((n) => Math.max(0, n - 1));
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose, steps.length]);

  // with "reduce motion" the scenes stand still, at a moment where most of what happens can be seen
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    svg.pauseAnimations();
    svg.setCurrentTime(step.dur * 0.62);
  }, [i, step.dur]);

  return (
    <div data-ui dir={dirOf(lang)} role="dialog" aria-label={t("Walkthrough")} className="menu-backdrop fixed inset-0 z-[72] flex items-center justify-center bg-white/75 p-4 backdrop-blur-md" onClick={onClose}>
      <div
        className="menu-panel rise flex w-full max-w-[380px] flex-col overflow-hidden pb-5"
        style={{ borderRadius: 30, background: "#d8d5cc", boxShadow: "0 2px 4px rgba(71,68,64,0.18), 0 40px 80px -30px rgba(71,68,64,0.55)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <div className="text-[12px] font-semibold tracking-[0.1em] text-clay" dir={lang === "fa" ? "rtl" : "ltr"}>
            {t("{a} / {b}", { a: i + 1, b: steps.length })}
          </div>
          <button className="flex h-8 w-8 items-center justify-center rounded-full text-[20px] leading-none text-umber hover:bg-white/50" onClick={onClose} aria-label={t("Close walkthrough")}>
            ×
          </button>
        </div>

        <div className="mx-5 overflow-hidden rounded-[20px]" style={{ background: "#fbfaf7" }}>
          <svg key={`${mode}${i}`} ref={svgRef} viewBox="0 0 300 170" className="block w-full" style={{ direction: "ltr" }} data-dur={step.dur} role="img" aria-label={`${t(step.title)}: ${t(step.text)}`}>
            <Draw />
          </svg>
        </div>

        <div className="px-6 pt-4">
          <div className="text-[17px] font-semibold tracking-tight text-ink">{t(step.title)}</div>
          <div className="mt-1 min-h-[36px] text-[13px] leading-snug text-umber">{t(step.text)}</div>
        </div>

        <div className="mt-2 flex items-center justify-between px-6">
          <div className="flex items-center gap-1.5" dir={lang === "fa" ? "rtl" : "ltr"} aria-hidden>
            {steps.map((_, n) => (
              <span key={n} className="h-1.5 rounded-full transition-all" style={{ width: n === i ? 18 : 6, background: n === i ? INK : "rgba(71,68,64,0.25)" }} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={i === 0 ? onClose : back} className="h-9 rounded-full px-4 text-[12.5px] font-medium text-umber hover:bg-white/50">
              {i === 0 ? t("Skip") : t("Back")}
            </button>
            <button onClick={next} className="h-9 rounded-full bg-umber px-5 text-[12.5px] font-semibold text-card hover:bg-ink">
              {last ? t("Done") : t("Next")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
