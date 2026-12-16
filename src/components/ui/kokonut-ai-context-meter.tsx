"use client";

/**
 * @author: @kokonutui
 * @description: AI Context Meter
 * @version: 1.0.0
 * @date: 2026-10-15
 * @license: MIT
 * @website: https://kokonutui.com
 * Adapted for Phobos: compact trigger + translucent popover, styled in composer.css (.ctx-*).
 * @github: https://github.com/kokonut-labs/kokonutui
 */

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { t, locale } from "@/state/i18n";
import { usePrefs } from "@/state/prefs";
import type { TurnUsage } from "@/state/chat";

export interface ContextSegment {
  id: string;
  label: string;
  tokens: number;
  /** A CSS color for the segment, such as `var(--accent)`. */
  color?: string;
}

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

export const formatTokens = (tokens: number) =>
  tokens >= 1000
    ? `${(tokens / 1000).toFixed(tokens >= 10_000 ? 0 : 1)}k`
    : `${Math.round(tokens)}`;

const percent = (value: number) => `${value.toFixed(1)}%`;

/** A number that counts to its new value, so compacting reads as tokens draining. */
function Tweened({ value, format }: { value: number; format: (value: number) => string }) {
  return <>{format(useTweened(value))}</>;
}

const level = (share: number, compactAt: number) =>
  share >= compactAt + (1 - compactAt) / 2 ? "high" : share >= compactAt - 0.1 ? "warn" : "ok";

function Ring({ share }: { share: number }) {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg aria-hidden="true" className="ctx-ring" fill="none" viewBox="0 0 18 18">
      <circle className="ctx-ring-track" cx="9" cy="9" r={radius} strokeWidth="2.5" />
      {/* No CSS transition: `share` is already tweened, and easing it twice made the ring trail the percentage beside it. */}
      <circle
        className="ctx-ring-value"
        cx="9"
        cy="9"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - Math.min(1, share))}
        strokeLinecap="round"
        strokeWidth="2.5"
      />
    </svg>
  );
}

function Breakdown({ segments, limit, compactAt, model, share, cacheMs }: { segments: ContextSegment[]; limit: number; compactAt: number; model: string; share: number; cacheMs?: number }) {
  const [active, setActive] = useState<string | null>(null);
  const used = segments.reduce((sum, segment) => sum + segment.tokens, 0);
  const free = Math.max(0, limit - used);
  const shownUsed = useTweened(used);
  const shownShare = useTweened(share);

  return (
    <div className="ctx-body">
      <div className="ctx-head">
        <span>{t("Context")}</span>
        <span className="ctx-model" title={model}>{model}</span>
      </div>
      <div className="ctx-figure">
        <strong>{Math.round(shownShare * 100)}%</strong>
        <span>{t("{0} of {1}", formatTokens(shownUsed), formatTokens(limit))}</span>
      </div>

      {/* One bar for the whole window, a segment per source. The tick marks the reference level. */}
      <div className="ctx-bar" onPointerLeave={() => setActive(null)}>
        <div className="ctx-track">
          {segments.map((segment) => (
            <span
              className="ctx-seg"
              data-dim={(active && active !== segment.id) || undefined}
              key={segment.id}
              onPointerEnter={() => setActive(segment.id)}
              style={{ width: `${(segment.tokens / limit) * 100}%`, background: segment.color }}
            />
          ))}
        </div>
        <span aria-hidden="true" className="ctx-tick" style={{ left: `${compactAt * 100}%` }} />
      </div>
      <p className="ctx-note">{t("Reference at {0}%", Math.round(compactAt * 100))}</p>

      <ul className="ctx-list">
        {segments.map((segment) =>
          segment.tokens > 0 ? (
            <li data-active={active === segment.id || undefined} key={segment.id} onPointerEnter={() => setActive(segment.id)} onPointerLeave={() => setActive(null)}>
              <i style={{ background: segment.color }} />
              <span>{segment.label}</span>
              <b><Tweened format={formatTokens} value={segment.tokens} /></b>
              <small><Tweened format={percent} value={(segment.tokens / limit) * 100} /></small>
            </li>
          ) : null
        )}
        <li data-free>
          <i />
          <span>{t("Free")}</span>
          <b><Tweened format={formatTokens} value={free} /></b>
          <small><Tweened format={percent} value={(free / limit) * 100} /></small>
        </li>
      </ul>
      {cacheMs !== undefined && <p className="ctx-cache" data-cold={cacheMs <= 0 || undefined}>{cacheMs > 0 ? t("Cache warm for {0} more min", Math.ceil(cacheMs / 60_000)) : t("Cache expired")}</p>}
    </div>
  );
}

// The CLI's aggregate turn count can span many model calls. Never use it as a window size.
export function AIContextMeter({ usage: { context, tokens }, model, cacheMs }: { usage: TurnUsage; model: string; cacheMs?: number }) {
  const { reduceMotion } = usePrefs();
  const rootRef = useRef<HTMLDivElement>(null);
  const segments: ContextSegment[] = context ? [
    { id: "input", label: t("Input"), tokens: context.input, color: "var(--ctx-input)" },
    { id: "cache", label: t("Cache"), tokens: context.cache, color: "var(--ctx-cache)" },
    { id: "output", label: t("Output"), tokens: context.output, color: "var(--accent)" },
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
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Focus inside the panel would be lost with it; hand it back.
      if (rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
      setOpen(false);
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
    <span className="context-meter ctx-trigger" data-static>
      <span>{context ? t("Context") : t("Last turn")}</span>
      <span className="tabular-nums">{count}</span>
    </span>
  );

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
      <div className="context-meter" ref={rootRef}>
        <button
          aria-controls={panelId}
          aria-expanded={open}
          aria-label={t("Context") + " · " + count + " · " + Math.round(share * 100) + "%"}
          className="ctx-trigger"
          data-level={level(share, compactAt)}
          onClick={() => setOpen((value) => !value)}
          ref={triggerRef}
          title={model}
          type="button"
        >
          <Ring share={shownShare} />
          <span className="tabular-nums">{Math.round(shownShare * 100)}%</span>
        </button>
        {/* After the trigger in the DOM, so Tab moves from it into the panel, which opens above and grows from the trigger. */}
        <AnimatePresence>
          {open && (
            <motion.div
              animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
              className="ctx-pop"
              exit={{ opacity: 0, scale: 0.96, y: 4, filter: "blur(4px)", transition: { duration: 0.12, ease: EASE_OUT } }}
              id={panelId}
              initial={{ opacity: 0, scale: 0.94, y: 6, filter: "blur(6px)" }}
              role="group"
              aria-label={t("Context")}
              transition={{ type: "spring", bounce: 0, duration: 0.3 }}
            >
              <Breakdown cacheMs={cacheMs} compactAt={compactAt} limit={limit} model={model} segments={segments} share={share} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
