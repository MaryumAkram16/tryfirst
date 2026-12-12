"use client";
// Copies a fixed command to the clipboard. The text is ours, never server output.
import { useState } from "react";

export default function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="copy"
      aria-label="Copy command"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch { /* clipboard blocked: the command is still selectable */ }
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}
