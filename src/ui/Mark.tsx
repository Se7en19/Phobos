import { t } from "@/state/i18n";
import { useEffect, useId, useState } from "react";

// La órbita es una elipse inclinada. La luna comparte su proyección y cambia de plano en los extremos.
const REST = -0.72;
const RX = 47, RY = 25, TILT = -0.42;
const orbit = (angle: number) => {
  const x = RX * Math.cos(angle);
  return [56 + x, 52 + RY * Math.sin(angle) + TILT * x];
};
const projection = `matrix(1 ${TILT} 0 1 56 52)`;

// Dos arcos de distinto radio dan más peso al tramo que pasa frente al planeta.
const back = "M-47.5 0 A47.9 26 0 0 1 48.3 0 H45.7 A46.1 24 0 0 0 -46.5 0Z";
const front = "M48.3 0 A47.9 27.3 0 0 1 -47.5 0 H-46.5 A46.1 22.7 0 0 0 45.7 0Z";

function Scene({ angle, draw = 1, size }: { angle: number; draw?: number; size: number }) {
  const id = useId();
  const [mx, my] = orbit(angle);
  const behind = Math.sin(angle) < 0;
  const tiny = size < 28;
  const moon = (
    <g stroke="none" transform={`translate(${mx.toFixed(2)} ${my.toFixed(2)}) scale(${tiny ? 1.45 : 1})`}>
      <path d="M0 -8 7 -4V4L0 8 -7 4V-4Z" fill="var(--accent)" />
      <path d="M0 -8 7 -4 0 0 -7 -4Z" fill="#ffdbb1" />
      <path d="M-7 -4 0 0V8L-7 4Z" fill="#ff7826" />
    </g>
  );
  const ring = `url(#${id}-ring)`;
  function band(path: string) {
    return <path transform={projection} d={path} strokeLinejoin="round" fill={ring} stroke={ring} strokeWidth={Math.max(.32, 105 / size - 1.2)}
      mask={draw < 1 ? `url(#${id}-draw)` : undefined} />;
  }
  return (
    <>
      <defs>
        <linearGradient id={id + "-ring"} gradientUnits="userSpaceOnUse" x1={-RX} x2={RX}>
          <stop stopColor="var(--accent-hover)" />
          <stop offset=".4" stopColor="#ff7420" />
          <stop offset="1" stopColor="#ff893b" />
        </linearGradient>
        <radialGradient id={id + "-night"} cx=".62" cy=".65" r=".69">
          <stop stopColor="#080b12" />
          <stop offset=".58" stopColor="#101521" />
          <stop offset=".82" stopColor="#252c3c" />
          <stop offset="1" stopColor="#5b6371" />
        </radialGradient>
        <radialGradient id={id + "-ember"} cx=".36" cy=".29" r=".74">
          <stop offset=".74" stopColor="#de4b12" stopOpacity="0" />
          <stop offset=".88" stopColor="#ec5718" stopOpacity=".46" />
          <stop offset="1" stopColor="#ffad56" />
        </radialGradient>
        <linearGradient id={id + "-day"} x1=".15" y1=".1" x2=".58" y2=".68">
          <stop stopColor="#fff9ef" />
          <stop offset=".5" stopColor="#e5e2dd" />
          <stop offset="1" stopColor="#8791a4" />
        </linearGradient>
        {draw < 1 && (
          <mask id={id + "-draw"} maskUnits="userSpaceOnUse" x="-54" y="-32" width="108" height="64">
            <path d={`M-${RX} 0 A${RX} ${RY} 0 0 1 ${RX} 0 M${RX} 0 A${RX} ${RY} 0 0 1 -${RX} 0`}
              stroke="white" strokeWidth="10" pathLength={2} strokeDasharray={1} strokeDashoffset={1 - draw} />
          </mask>
        )}
      </defs>
      {band(back)}
      {behind && moon}
      <circle cx="55" cy="54" r="35" fill={`url(#${id}-night)`} />
      <circle cx="55" cy="54" r="35" fill={`url(#${id}-ember)`} />
      <path d={tiny ? "M25 72.03A35 35 0 0 1 75 25.28Q29 30 25 72.03" : "M27 75A35 35 0 0 1 72 23.405C43 17 16 47 27 75Z"}
        fill={`url(#${id}-day)`} />
      <circle cx="55" cy="54" r="35" stroke="var(--text-primary)" strokeOpacity=".15" strokeWidth={tiny ? 2.5 : .45} />
      {band(front)}
      {!behind && moon}
    </>
  );
}

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 -3 112 112" fill="none" aria-hidden="true">
      <Scene angle={REST} size={size} />
    </svg>
  );
}

// Al arrancar, la luna recorre tres cuartos de vuelta hasta la posición del logo estático.
export function SplashMark() {
  const [p, setP] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-reduce-motion") ? 1 : 0));
  useEffect(() => {
    if (p >= 1) return;
    const t0 = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const q = Math.min(1, (now - t0) / 1400);
      setP(q);
      if (q < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  const angle = REST - (1 - p) ** 3 * Math.PI * 1.5;
  return (
    <svg width="224" height="160" viewBox="-11.2 5 134.4 96" fill="none" aria-label={t("Phobos mark")}>
      <Scene angle={angle} draw={Math.min(1, p * 2)} size={224} />
    </svg>
  );
}
