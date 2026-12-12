"use client";

import { useEffect, useState } from "react";
import StreamingMessage from "./streaming-message";

export const SAMPLE_STREAMING_MARKDOWN = [
  "Short answer: **debounce the writes, not the reads.** The editor already batches keystrokes, so the slow part is the `persist()` call that fires on every change.",
  "### What to change",
  "1. Wrap `persist` in a trailing debounce of about 400ms.\n2. Flush on `visibilitychange` so a closed tab never loses the last edit.\n3. Keep reads synchronous; the cache in `draftStore` is already warm.",
  '```ts\nimport { debounce } from "@/lib/timing";\n\nconst persistSoon = debounce(persist, 400);\n\neditor.on("change", (doc) => persistSoon(doc));\ndocument.addEventListener("visibilitychange", () => {\n  if (document.visibilityState === "hidden") persistSoon.flush();\n});\n```',
  "> On the Kestrel Mini test rig this cut write volume by **~92%** with no lost drafts across 1,200 forced tab closes.",
  "If you need cross-device sync later, the [fieldnotes.dev write-up](https://fieldnotes.dev/debounce-vs-throttle) compares this with a throttled queue.",
].join("\n\n");

const chunks = SAMPLE_STREAMING_MARKDOWN.match(/\s*\S{1,5}/g) ?? [];

export default function StreamingMessageDemo() {
  const [count, setCount] = useState(0);
  const done = count >= chunks.length;
  useEffect(() => {
    if (done) return;
    const timer = setTimeout(() => setCount((n) => n + 1), count ? 32 : 600);
    return () => clearTimeout(timer);
  }, [done, count]);
  return (
    <div className="flex w-full max-w-[600px] flex-col gap-6 p-6">
      <StreamingMessage role="user" content="Saving drafts makes typing feel sticky on slow laptops. What should I change?" />
      <StreamingMessage content={chunks.slice(0, count).join("")} streaming={!done} />
    </div>
  );
}
