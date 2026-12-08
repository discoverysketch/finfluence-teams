"use client";
import { useEffect, useState } from "react";

// Export the account plan out of the app.
//
// Four routes, because no single one works everywhere this runs. In an
// installed PWA on a phone, Share is the native gesture and the only thing
// that reaches Mail, Slack or Files; on desktop there is no share sheet at all,
// so Print/PDF and Download are the real paths. Clipboard is the one that works
// when a rep just wants to paste the plan into an email.
//
// Every capability is detected after mount, never during render: `navigator`
// does not exist on the server, and branching on it while rendering would
// produce a hydration mismatch.
export default function PlanExport({ markdown, filename, accountName }: { markdown: string; filename: string; accountName: string }) {
  const [canShare, setCanShare] = useState(false);
  const [canShareFile, setCanShareFile] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    setCanShare(typeof navigator.share === "function");
    try {
      // canShare throws in some browsers rather than returning false, and a
      // File constructor is itself missing on older WebViews.
      const f = new File([markdown], filename, { type: "text/markdown" });
      setCanShareFile(typeof navigator.canShare === "function" && navigator.canShare({ files: [f] }));
    } catch { setCanShareFile(false); }
  }, [markdown, filename]);

  // Clear the confirmation on its own so it never sits there looking like state.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 2600);
    return () => clearTimeout(t);
  }, [note]);

  async function share() {
    try {
      if (canShareFile) {
        const f = new File([markdown], filename, { type: "text/markdown" });
        await navigator.share({ files: [f], title: `${accountName} — Account Plan` });
      } else {
        await navigator.share({ title: `${accountName} — Account Plan`, text: markdown });
      }
    } catch (e) {
      // A cancelled share sheet rejects with AbortError. That is the rep
      // changing their mind, not a failure, so it must not show an error.
      if ((e as Error)?.name !== "AbortError") setNote("Couldn't open the share sheet — try Download instead.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setNote("Copied as Markdown");
    } catch {
      setNote("Clipboard blocked by the browser — use Download instead.");
    }
  }

  function download() {
    try {
      const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoking immediately can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote(`Saved ${filename}`);
    } catch {
      setNote("Download failed — try Copy instead.");
    }
  }

  return (
    <div className="noprint" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="xbtn" onClick={() => window.print()}>🖨️ Print / PDF</button>
        {canShare && <button className="xbtn" onClick={share}>📤 Share</button>}
        <button className="xbtn" onClick={copy}>📋 Copy</button>
        <button className="xbtn" onClick={download}>⬇️ Download .md</button>
      </div>
      {note && <div style={{ fontSize: 12, color: "var(--ink2)", fontWeight: 600, marginTop: 6 }}>{note}</div>}
      <style>{`
        .xbtn{border:1px solid var(--border);background:#fff;border-radius:8px;padding:7px 11px;
              font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;font-family:inherit}
        .xbtn:active{background:var(--cream2)}
      `}</style>
    </div>
  );
}
