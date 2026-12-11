import { useEffect, useState } from "react";

// Marca de Phobos, reconstruida con el motor de Hairline: un tambor para el planeta,
// una órbita inclinada y una luna facetada que se oculta tras el planeta al pasar por detrás.
// Proyección isométrica 2:1 (la cámara de Hairline): x = (X-Y)·cos45·S, y = (X+Y)·sin45·0.5·S − Z·S.
const S = 0.8, CX = 56, CY = 62, RP = 34, HP = 10, RO = 62, ZC = 13, TILT = 0.3, MOON = 6.5;
const REST = (-35 * Math.PI) / 180;
const pt = (x: number, y: number, z: number): [number, number] => [
  CX + (x - y) * 0.7071 * S,
  CY + (x + y) * 0.35355 * S - z * S,
];
const lift = (t: number) => ZC + (TILT * RO * (Math.cos(t) - Math.sin(t))) / Math.SQRT2;
const onTrack = (t: number) => pt(RO * Math.cos(t), RO * Math.sin(t), lift(t));
const arc = (a0: number) =>
  Array.from({ length: 41 }, (_, i) => onTrack(a0 + (i / 40) * Math.PI).map((n) => n.toFixed(2)).join(" "))
    .map((p, i) => (i ? "L" : "M") + p)
    .join("");
const HEX = Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 3) * i + Math.PI / 6;
  return [MOON * Math.cos(a), MOON * Math.sin(a) * 1.0] as const;
});
const HEX_PTS = HEX.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");

const ease = (p: number) => 1 - (1 - p) ** 3;

// El frente de la órbita es la mitad cuyo x+y es mayor (más cerca de la cámara).
function Scene({ angle, draw = 1, animated = false, k = 1 }: { angle: number; draw?: number; animated?: boolean; k?: number }) {
  const [mx, my] = onTrack(angle);
  const behind = Math.cos(angle) + Math.sin(angle) < 0;
  const moon = (
    <g transform={`translate(${mx.toFixed(2)} ${my.toFixed(2)})`}>
      <polygon points={HEX_PTS} fill="var(--accent)" />
      <path d={`M${HEX[1][0]} ${HEX[1][1]} L0 0 L${HEX[3][0]} ${HEX[3][1]} M0 0 L${HEX[5][0]} ${HEX[5][1]}`} stroke="var(--bg)" strokeWidth="0.8" opacity="0.5" fill="none" />
    </g>
  );
  const track = { stroke: "var(--accent)", strokeWidth: 1.25 * k, fill: "none" };
  const dash = animated ? { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - draw } : {};
  return (
    <>
      <path d={arc((135 * Math.PI) / 180)} {...track} {...dash} />
      {behind && moon}
      <g stroke="var(--border-strong)" strokeWidth={1.5 * k} fill="var(--bg)" strokeLinejoin="round">
        <ellipse cx={CX} cy={CY + HP * S} rx={RP * S} ry={RP * S * 0.5} />
        <path d={`M${CX - RP * S} ${CY} V${CY + HP * S} M${CX + RP * S} ${CY} V${CY + HP * S}`} />
        <ellipse cx={CX} cy={CY} rx={RP * S} ry={RP * S * 0.5} />
      </g>
      <path d={arc((-45 * Math.PI) / 180)} {...track} {...dash} />
      {!behind && moon}
    </>
  );
}

export function Mark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 -3 112 112" fill="none" aria-hidden="true">
      <Scene angle={REST} k={Math.max(1, 112 / size / 1.6)} />
    </svg>
  );
}

// Arranque (1.5 s): la órbita se dibuja y la luna entra por detrás, da tres cuartos de vuelta y se queda en su sitio.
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
  const angle = REST - (1 - ease(p)) * Math.PI * 1.5;
  return (
    <svg width="224" height="160" viewBox="0 14 112 80" fill="none" aria-label="Phobos mark">
      <Scene angle={angle} draw={Math.min(1, p * 2)} animated />
    </svg>
  );
}
