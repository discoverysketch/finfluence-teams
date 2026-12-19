"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

// Manual trigger for the industry-news sweep. This used to be a daily cron
// that billed the API whether or not anyone opened the app; now nothing runs
// until someone presses this. Admin-only, and the button states its price
// before you press it — spending is a decision, not a side effect.
export default function RefreshNews({ lastRun }: { lastRun: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [elapsed, setElapsed] = useState(0);

  async function run() {
    setState("loading"); setMsg(""); setElapsed(0);
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    try {
      const r = await fetch("/api/cron/industry-news", { method: "POST" });
      const j = await r.json().catch(() => null);
      if (!r.ok || j?.error) { setMsg(j?.error || "Refresh failed."); setState("error"); return; }
      const acct = j.accountNews?.kept ?? 0;
      const cost = typeof j.cost === "number" ? ` · $${j.cost.toFixed(2)}` : "";
      setMsg(`${j.inserted ?? 0} industry ${j.inserted === 1 ? "story" : "stories"} + ${acct} account ${acct === 1 ? "story" : "stories"}${cost}`);
      setState("idle");
      router.refresh();
    } catch { setMsg("Network error."); setState("error"); }
    finally { clearInterval(timer); }
  }

  const ago = (() => {
    if (!lastRun) return "never run";
    const h = Math.floor((Date.now() - +new Date(lastRun)) / 3600_000);
    if (h < 1) return "updated just now";
    if (h < 24) return `updated ${h}h ago`;
    const d = Math.floor(h / 24);
    return `updated ${d} day${d === 1 ? "" : "s"} ago`;
  })();

  return (
    <div style={{ margin: "2px 0 14px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button className="mini" disabled={state === "loading"} onClick={run}
          style={{ cursor: state === "loading" ? "default" : "pointer", opacity: state === "loading" ? 0.7 : 1 }}>
          {state === "loading" ? `Sweeping the web… ${elapsed}s (~60s)` : "🔄 Refresh news"}
        </button>
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
          {ago} · costs about $0.30 a run
        </span>
      </div>
      {msg && (
        <div style={{ fontSize: 12.5, marginTop: 6, color: state === "error" ? "var(--red)" : "var(--ink2)" }}>
          {state === "error" ? msg : `✓ ${msg}`}
        </div>
      )}
    </div>
  );
}
