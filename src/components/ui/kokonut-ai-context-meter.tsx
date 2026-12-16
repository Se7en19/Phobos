"use client";

/**
 * @author: @kokonutui
 * @description: AI Context Meter
 * @version: 1.0.0
 * @date: 2026-10-15
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 */

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  type CSSProperties,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { t, locale } from "@/state/i18n";
import { usePrefs } from "@/state/prefs";
import type { TurnUsage } from "@/state/chat";
import { cn } from "@/lib/utils";

export interface ContextSegment {
  id: string;
  label: string;
  tokens: number;
  /** A Tailwind background class for the segment, such as `bg-sky-500`. */
  color?: string;
}

/** A 4×4 Bayer matrix: the order in which pixels switch on as density rises. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** An inline SVG of 1-bit pixels, used as a mask so any background color shows through. */
function pixelMask(
  columns: number,
  rows: number,
  densityAt: (row: number) => number,
  cell: number
): CSSProperties {
  let rects = "";
  for (let y = 0; y < rows; y++) {
    const on = Math.round(densityAt(y) * 16);
    for (let x = 0; x < columns; x++) {
      if (BAYER[(y % 4) * 4 + (x % 4)] < on) {
        rects += `<rect x='${x}' y='${y}' width='1' height='1'/>`;
      }
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${columns}' height='${rows}' shape-rendering='crispEdges'>${rects}</svg>`;
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  const size = `${columns * cell}px ${rows * cell}px`;
  return {
    maskImage: image,
    WebkitMaskImage: image,
    maskSize: size,
    WebkitMaskSize: size,
    maskPosition: "left bottom",
    WebkitMaskPosition: "left bottom",
  };
}

const FREE_DITHER = pixelMask(4, 4, () => 0.25, 2);
const LIMIT_DITHER = pixelMask(4, 4, () => 0.25, 2);
const FREE_SWATCH = pixelMask(4, 4, () => 0.5, 1);

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Eases a number toward its target, so counts roll instead of jumping. */
function useTweened(target: number, duration = 450) {
  const { reduceMotion } = usePrefs();
  const [value, setValue] = useState(target);
  const fromRef = useRef(target);
  const valueRef = useRef(target);

  useEffect(() => {
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduceMotion || reduce) {
      valueRef.current = target;
      setValue(target);
      return;
    }
    fromRef.current = valueRef.current;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      valueRef.current = fromRef.current + (target - fromRef.current) * eased;
      setValue(valueRef.current);
      if (t < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, reduceMotion]);

  return value;
}

const formatTokens = (tokens: number) =>
  tokens >= 1000
    ? `${(tokens / 1000).toFixed(tokens >= 10_000 ? 0 : 1)}k`
    : `${Math.round(tokens)}`;

const percent = (value: number) => `${value.toFixed(1)}%`;

/** A number that counts to its new value, so compacting reads as tokens draining. */
function Tweened({
  value,
  format,
}: {
  value: number;
  format: (value: number) => string;
}) {
  return <>{format(useTweened(value))}</>;
}

function levelColor(share: number, compactAt: number) {
  // Dark enough to read at 12px on the light bar (amber-500 was 2:1).
  if (share >= compactAt + (1 - compactAt) / 2) {
    return "text-red-600 dark:text-red-400";
  }
  if (share >= compactAt - 0.1) {
    return "text-orange-700 dark:text-orange-400";
  }
  return "text-zinc-900 dark:text-zinc-100";
}

function Ring({ share }: { share: number }) {
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0 -rotate-90"
      fill="none"
      viewBox="0 0 16 16"
    >
      <circle
        className="stroke-zinc-200 dark:stroke-zinc-700"
        cx="8"
        cy="8"
        r={radius}
        strokeWidth="2"
      />
      <circle
        // No CSS transition: `share` is already tweened, and easing it twice
        // made the ring trail the percentage beside it.
        className="stroke-current"
        cx="8"
        cy="8"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - Math.min(1, share))}
        strokeLinecap="round"
        strokeWidth="2"
      />
    </svg>
  );
}

function Breakdown({
  segments,
  limit,
  compactAt,
}: {
  segments: ContextSegment[];
  limit: number;
  compactAt: number;
}) {
  const [active, setActive] = useState<string | null>(null);
  const used = segments.reduce((sum, segment) => sum + segment.tokens, 0);
  const free = Math.max(0, limit - used);
  const shownUsed = useTweened(used);

  return (
    <div className="w-[288px] max-w-full p-3">
      <div className="mb-2.5 flex items-baseline justify-between">
        <p className="font-medium text-sm text-zinc-900 dark:text-zinc-100">
          {t("Context")}
        </p>
        <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
          {t("{0} of {1}", formatTokens(shownUsed), formatTokens(limit))}
        </p>
      </div>

      {/* One bar for the whole window, a segment per source. The tick marks
          the reference level. */}
      <div className="relative" onPointerLeave={() => setActive(null)}>
        {/* Free space and the zone past the compact line are dithered, so
            the solid segments read as what is actually used. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 rounded-l-full bg-zinc-400 dark:bg-zinc-500"
          style={{ ...FREE_DITHER, width: `${compactAt * 100}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 right-0 rounded-r-full bg-red-400 dark:bg-red-400"
          style={{ ...LIMIT_DITHER, width: `${(1 - compactAt) * 100}%` }}
        />
        <div className="relative flex h-2 overflow-hidden rounded-full">
          {segments.map((segment, index) => (
            <span
              className={cn(
                "h-full transition-[width,opacity] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                index > 0 && segment.tokens > 0 && "ml-px",
                segment.color,
                active && active !== segment.id && "opacity-30"
              )}
              key={segment.id}
              onPointerEnter={() => setActive(segment.id)}
              style={{ width: `${(segment.tokens / limit) * 100}%` }}
            />
          ))}
        </div>
        <span
          aria-hidden="true"
          className="absolute -top-1 -bottom-1 w-px bg-zinc-400 dark:bg-zinc-500"
          style={{ left: `${compactAt * 100}%` }}
        />
      </div>
      <p className="mt-1.5 text-right text-[11px] text-zinc-400 dark:text-zinc-500">
        {t("Reference at {0}%", Math.round(compactAt * 100))}
      </p>

      <ul className="mt-2 space-y-0.5">
        {segments.map((segment) =>
          segment.tokens > 0 ? (
            <li
              className={cn(
                "flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs transition-colors duration-150",
                active === segment.id && "bg-zinc-100 dark:bg-white/5"
              )}
              key={segment.id}
              onPointerEnter={() => setActive(segment.id)}
              onPointerLeave={() => setActive(null)}
            >
              <span className={cn("size-2 rounded-[3px]", segment.color)} />
              <span className="text-zinc-700 dark:text-zinc-300">
                {segment.label}
              </span>
              <span className="ml-auto text-zinc-500 tabular-nums dark:text-zinc-400">
                <Tweened format={formatTokens} value={segment.tokens} />
              </span>
              <span className="w-9 text-right text-zinc-400 tabular-nums dark:text-zinc-500">
                <Tweened
                  format={percent}
                  value={(segment.tokens / limit) * 100}
                />
              </span>
            </li>
          ) : null
        )}
        <li className="flex items-center gap-2 px-1.5 py-1 text-xs">
          <span
            className="size-2 bg-zinc-400 dark:bg-zinc-500"
            style={FREE_SWATCH}
          />
          <span className="text-zinc-500 dark:text-zinc-400">{t("Free")}</span>
          <span className="ml-auto text-zinc-500 tabular-nums dark:text-zinc-400">
            <Tweened format={formatTokens} value={free} />
          </span>
          <span className="w-9 text-right text-zinc-400 tabular-nums dark:text-zinc-500">
            <Tweened format={percent} value={(free / limit) * 100} />
          </span>
        </li>
      </ul>
    </div>
  );
}

// The CLI's aggregate turn count can span many model calls. Never use it as a window size.
export function AIContextMeter({ usage: { context, tokens }, model }: { usage: TurnUsage; model: string }) {
  const { reduceMotion } = usePrefs();
  const rootRef = useRef<HTMLDivElement>(null);
  const segments = context ? [
    { id: "input", label: t("Input"), tokens: context.input, color: "bg-violet-400" },
    { id: "cache", label: t("Cache"), tokens: context.cache, color: "bg-orange-400" },
    { id: "output", label: t("Output"), tokens: context.output, color: "bg-sky-500 dark:bg-sky-400" },
  ] : [];
  const limit = context?.limit;
  const compactAt = 0.8;
  const used = context ? context.input + context.cache + context.output : tokens;
  const share = limit && used != null ? used / limit : 0;
  const shownShare = useTweened(share);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Closes on Escape or a press outside, like any popover.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Focus inside the panel would be lost with it; hand it back.
        if (rootRef.current?.contains(document.activeElement)) {
          triggerRef.current?.focus();
        }
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (used == null) return null;
  const count = t("{0} tokens", used.toLocaleString(locale()));
  if (!limit) return (
    <span className="context-meter flex h-11 items-center justify-between gap-2 rounded-full bg-black/5 px-4 text-xs text-zinc-600 dark:bg-white/5 dark:text-zinc-300">
      <span className="truncate">{context ? t("Context") : t("Last turn")}</span>
      <span className="shrink-0 tabular-nums">{count}</span>
    </span>
  );

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
      <div className="context-meter" ref={rootRef}>
        <div className="relative flex h-11 items-center justify-between rounded-full bg-black/5 pr-1.5 pl-4 dark:bg-white/5">
          <span className="truncate text-xs text-zinc-600 dark:text-zinc-300">
            {model}
          </span>
          <button
            aria-controls={panelId}
            aria-expanded={open}
            aria-label={t("Context") + " · " + count + " · " + Math.round(share * 100) + "%"}
            className={cn(
              "context-trigger flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs outline-hidden transition-colors duration-150 hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-zinc-400/50 dark:hover:bg-white/10",
              open && "bg-black/5 dark:bg-white/10",
              levelColor(share, compactAt)
            )}
            onClick={() => setOpen((value) => !value)}
            ref={triggerRef}
            type="button"
          >
            <Ring share={shownShare} />
            <span className="font-medium tabular-nums">
              {Math.round(shownShare * 100)}%
            </span>
          </button>
          {/* After the trigger in the DOM, so Tab moves from it into the
            panel, which still opens above. */}
          <AnimatePresence>
            {open && (
              <motion.div
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="absolute right-0 bottom-full z-10 max-w-[calc(100cqw-24px)] mb-2 origin-bottom-right rounded-2xl bg-white shadow-[0_8px_24px_-8px_rgb(0_0_0/0.18)] ring-1 ring-black/10 dark:bg-zinc-900 dark:ring-white/10"
                exit={{
                  opacity: 0,
                  scale: 0.97,
                  y: 4,
                  transition: { duration: 0.12, ease: EASE_OUT },
                }}
                id={panelId}
                initial={{ opacity: 0, scale: 0.97, y: 4 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
              >
                <Breakdown
                  compactAt={compactAt}
                  limit={limit}
                  segments={segments}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
