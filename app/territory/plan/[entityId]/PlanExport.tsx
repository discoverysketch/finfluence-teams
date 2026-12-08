"use client";
import { useEffect, useState } from "react";

// Export the account plan out of the app.
//
// The PDF is GENERATED, not printed. iOS does not support window.print() in an
// installed PWA — in standalone mode it is a silent no-op, so a Print button
// sits there doing nothing on the device this app is mostly used on. Building
// the file ourselves works everywhere, keeps the text selectable, and produces
// a Blob the share sheet will accept, which is the only route from a PWA into
// Mail, Files or AirPrint.
//
// Print is still offered where printing genuinely exists, because a browser's
// own dialog gives paper-size and margin control we do not.
//
// Capabilities are detected after mount, never during render: `navigator` does
// not exist on the server, and branching on it while rendering would cause a
// hydration mismatch.
export default function PlanExport({ markdown, filename, accountName }: { markdown: string; filename: string; accountName: string }) {
  const [canShare, setCanShare] = useState(false);
  const [canPrint, setCanPrint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    setCanShare(typeof navigator.share === "function");
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    const isIos = /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    // Offer Print only where it does something. Everywhere except an installed
    // iOS app, window.print() opens a real dialog.
    setCanPrint(!(isIos && standalone));
  }, []);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 3200);
    return () => clearTimeout(t);
  }, [note]);

  const pdfName = filename.replace(/\.md$/, ".pdf");

  async function makePdf(): Promise<File | null> {
    const { renderPlanPdf } = await import("@/lib/planPdf");
    const blob = await renderPlanPdf(markdown);
    try {
      return new File([blob], pdfName, { type: "application/pdf" });
    } catch {
      // Older WebViews have no File constructor; fall back to the Blob.
      return blob as unknown as File;
    }
  }

  function save(file: Blob, name: string) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoking immediately cancels the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function pdf() {
    if (busy) return;
    setBusy(true); setNote("Building the PDF…");
    try {
      const file = await makePdf();
      if (!file) throw new Error("no file");
      // On a phone the share sheet is what reaches Mail, Files and AirPrint.
      // On desktop there is no sheet, so saving is the only sensible outcome.
      const shareable = typeof navigator.canShare === "function" && file instanceof File && navigator.canShare({ files: [file] });
      if (shareable) {
        try {
          await navigator.share({ files: [file as File], title: `${accountName} — Account Plan` });
          setNote("");
          return;
        } catch (e) {
          // A cancelled sheet is the rep changing their mind, not a failure.
          if ((e as Error)?.name === "AbortError") { setNote(""); return; }
        }
      }
      save(file, pdfName);
      setNote(`Saved ${pdfName}`);
    } catch {
      setNote("Couldn't build the PDF — use Copy or Download .md instead.");
    } finally { setBusy(false); }
  }

  async function shareText() {
    try {
      await navigator.share({ title: `${accountName} — Account Plan`, text: markdown });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setNote("Couldn't open the share sheet — try PDF instead.");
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

  return (
    <div className="noprint" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="xbtn xbtn-primary" onClick={pdf} disabled={busy}>
          {busy ? "Building…" : "📄 PDF"}
        </button>
        {canPrint && <button className="xbtn" onClick={() => window.print()}>🖨️ Print</button>}
        {canShare && <button className="xbtn" onClick={shareText}>📤 Share text</button>}
        <button className="xbtn" onClick={copy}>📋 Copy</button>
        <button className="xbtn" onClick={() => { save(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), filename); setNote(`Saved ${filename}`); }}>
          ⬇️ .md
        </button>
      </div>
      {note && <div style={{ fontSize: 12, color: "var(--ink2)", fontWeight: 600, marginTop: 6 }}>{note}</div>}
      <style>{`
        .xbtn{border:1px solid var(--border);background:#fff;border-radius:8px;padding:7px 11px;
              font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;font-family:inherit}
        .xbtn:active{background:var(--cream2)}
        .xbtn:disabled{opacity:.6;cursor:default}
        .xbtn-primary{background:var(--red);border-color:var(--red);color:#fff}
      `}</style>
    </div>
  );
}
