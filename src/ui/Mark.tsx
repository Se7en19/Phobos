import { useEffect, useId, useState } from "react";

// La órbita es una elipse inclinada. La luna comparte su proyección y cambia de plano en los extremos.
const REST = -0.72;
const RX = 47, RY = 27, TILT = -0.42;
const orbit = (angle: number) => {
  const x = RX * Math.cos(angle);
  return [56 + x, 52 + RY * Math.sin(angle) + TILT * x];
};
const back = `M-${RX} 0 A${RX} ${RY} 0 0 1 ${RX} 0`;
const front = `M${RX} 0 A${RX} ${RY} 0 0 1 -${RX} 0`;
const projection = `matrix(1 ${TILT} 0 1 56 52)`;

function Scene({ angle, draw, size }: { angle: number; draw?: number; size: number }) {
  const id = useId();
  const [mx, my] = orbit(angle);
  const behind = Math.sin(angle) < 0;
  const tiny = size < 28;
  const weight = Math.max(4, 134 / size);
  const moon = (
    <g stroke="none" transform={`translate(${mx.toFixed(2)} ${my.toFixed(2)}) scale(${tiny ? 1.16 : 1})`}>
      <path d="M0 -10 8.66 -5V5L0 10 -8.66 5V-5Z" fill={tiny ? "var(--accent-hover)" : "var(--accent)"} />
      {!tiny && <>
        <path d="M0 -10 8.66 -5 0 0 -8.66 -5Z" fill="#ffebd1" opacity=".70" />
        <path d="M-8.66 -5 0 0V10L-8.66 5Z" fill="#ffce9d" opacity=".38" />
      </>}
    </g>
  );
  const dash = draw === undefined ? {} : { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - draw };
  return (
    <>
      <defs>
        <linearGradient id={id + "-ring"} gradientUnits="userSpaceOnUse" x1={-RX} x2={RX}>
          <stop stopColor="var(--accent)" />
          <stop offset=".56" stopColor="var(--accent-hover)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--accent-hover) 55%, #ffbc71)" />
        </linearGradient>
        <radialGradient id={id + "-sphere"} cx=".30" cy=".235" r=".845">
          <stop stopColor="#f4f7ff" />
          <stop offset=".32" stopColor="#c3cedf" />
          <stop offset=".62" stopColor="#8191aa" />
          <stop offset=".84" stopColor="#39455d" />
          <stop offset="1" stopColor="#253048" />
        </radialGradient>
        <radialGradient id={id + "-rim"} cx=".5" cy=".5" r=".5">
          <stop offset=".79" stopColor="#f5ac7b" stopOpacity="0" />
          <stop offset=".94" stopColor="#f5ac7b" stopOpacity=".10" />
          <stop offset="1" stopColor="#ffd2a6" stopOpacity=".4" />
        </radialGradient>
        <clipPath id={id + "-planet"}><circle cx="56" cy="52" r="32" /></clipPath>
      </defs>
      <g strokeLinecap="round" strokeWidth={weight} stroke={`url(#${id}-ring)`}>
        <path transform={projection} d={back} {...dash} />
        {behind && moon}
        <g stroke="none" clipPath={`url(#${id}-planet)`}>
          <rect x="24" y="20" width="64" height="64" fill={`url(#${id}-sphere)`} />
          <rect x="24" y="20" width="64" height="64" fill={`url(#${id}-rim)`} />
          <path transform={`translate(0 2) ${projection}`} d={front} {...dash} stroke="#0b0d11" opacity=".42" />
        </g>
        <path transform={projection} d={front} {...dash} />
      </g>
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
  const [p, setP] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0));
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
    <svg width="224" height="160" viewBox="-11.2 5 134.4 96" fill="none" aria-label="Phobos mark">
      <Scene angle={angle} draw={Math.min(1, p * 2)} size={224} />
    </svg>
  );
}
