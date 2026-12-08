// Render an account plan to a real PDF, in the browser.
//
// This exists because iOS cannot print. In an installed PWA (display-mode
// standalone) window.print() is a silent no-op on iPhone and iPad, so the
// browser's own "print to PDF" path — which is how every other platform makes
// a PDF — simply does not exist on the device this app is mostly used on.
//
// Generating the file ourselves also beats printing a web page: the output is
// laid out for paper rather than scaled from a phone viewport, the text stays
// selectable and searchable, and the Blob can be handed straight to the share
// sheet, which is the only route from a PWA into Mail, Files or AirPrint.
//
// Input is the same Markdown the export already produces, so there is one
// source of truth for what a plan contains.

/**
 * jsPDF's built-in fonts use WinAnsi encoding, so anything outside Latin-1
 * renders as a wrong glyph or a blank. The plan text legitimately contains
 * typographic characters, so they are mapped rather than stripped — losing a
 * quotation mark around a filing quote would change its meaning.
 */
function winAnsi(s: string): string {
  return s
    .replace(/≈/g, "~").replace(/×/g, "x")
    .replace(/[→↗↓↑]/g, "->")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/[‒–]/g, "-")
    .replace(/ /g, " ")
    // Anything still outside Latin-1 (emoji, symbols) would print as a blank
    // box, which looks like a rendering bug rather than a missing character.
    .replace(/[^\x09\x0a\x20-\xff]/g, "");
}

type Block =
  | { t: "h1" | "h2" | "h3" | "p" | "quote" | "caption" | "rule"; text: string }
  | { t: "li"; text: string }
  | { t: "kv"; k: string; v: string };

/**
 * Parse the subset of Markdown the plan export emits. Deliberately not a
 * general Markdown parser — it only has to understand what buildPlanMarkdown
 * writes, and a dependency for that would be larger than this file.
 */
function parse(md: string): Block[] {
  const out: Block[] = [];
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;

    // Keep the destination of a source link: a citation nobody can follow is
    // not a citation. Same decision as the print stylesheet.
    const text = line
      .replace(/\[source\]\((https?:\/\/[^)]+)\)/g, "$1")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1 ($2)")
      .replace(/\*\*/g, "")
      .trim();

    if (/^\|\s*-{2,}/.test(line)) continue;                       // table divider
    if (/^\|/.test(line)) {
      const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
      if (cells.length >= 2 && !/^Measure$/i.test(cells[0])) out.push({ t: "kv", k: cells[0].replace(/\*\*/g, ""), v: cells[1].replace(/\*\*/g, "") });
      continue;
    }
    if (/^---+$/.test(line)) { out.push({ t: "rule", text: "" }); continue; }
    if (line.startsWith("### ")) { out.push({ t: "h3", text: text.slice(4) }); continue; }
    if (line.startsWith("## ")) { out.push({ t: "h2", text: text.slice(3) }); continue; }
    if (line.startsWith("# ")) { out.push({ t: "h1", text: text.slice(2) }); continue; }
    if (line.startsWith("> ")) { out.push({ t: "quote", text: text.slice(2) }); continue; }
    if (/^[-*] /.test(line)) { out.push({ t: "li", text: text.replace(/^[-*] /, "") }); continue; }
    if (/^\*.+\*$/.test(line)) { out.push({ t: "caption", text: text.replace(/^\*|\*$/g, "") }); continue; }
    out.push({ t: "p", text });
  }
  return out;
}

export async function renderPlanPdf(markdown: string): Promise<Blob> {
  // Imported on demand. jsPDF is far too large to sit in the bundle of an app
  // that is opened on a phone, for a button most sessions never press.
  const { jsPDF } = await import("jspdf");

  const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });
  const PAGE_W = doc.internal.pageSize.getWidth();
  const PAGE_H = doc.internal.pageSize.getHeight();
  const M = 54;                       // 0.75in margins
  const W = PAGE_W - M * 2;
  let y = M;

  const need = (h: number) => {
    if (y + h <= PAGE_H - M) return;
    doc.addPage();
    y = M;
  };

  const write = (text: string, opts: { size: number; style?: "normal" | "bold" | "italic"; color?: [number, number, number]; indent?: number; gap?: number; lead?: number }) => {
    const { size, style = "normal", color = [26, 26, 26], indent = 0, gap = 4, lead = 1.32 } = opts;
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(winAnsi(text), W - indent) as string[];
    const lh = size * lead;
    for (const ln of lines) {
      need(lh);
      doc.text(ln, M + indent, y + size);
      y += lh;
    }
    y += gap;
  };

  for (const b of parse(markdown)) {
    switch (b.t) {
      case "h1":
        write(b.text, { size: 19, style: "bold", gap: 2 });
        doc.setDrawColor(178, 58, 46);
        doc.setLineWidth(2);
        need(10);
        doc.line(M, y + 2, M + W, y + 2);
        y += 12;
        break;
      case "h2":
        // A heading alone at the foot of a page is worse than a short page.
        need(44);
        y += 8;
        write(b.text, { size: 13.5, style: "bold", color: [120, 40, 32], gap: 3 });
        break;
      case "h3":
        need(32);
        write(b.text, { size: 11.5, style: "bold", gap: 2 });
        break;
      case "quote":
        need(26);
        write(`"${b.text.replace(/^"|"$/g, "")}"`, { size: 9.5, style: "italic", color: [70, 70, 70], indent: 14, gap: 5 });
        break;
      case "li":
        write(`•  ${b.text}`, { size: 9.5, indent: 10, gap: 2 });
        break;
      case "kv":
        write(`${b.k}:  ${b.v}`, { size: 9.5, gap: 2 });
        break;
      case "caption":
        write(b.text, { size: 8.5, style: "italic", color: [120, 120, 120], gap: 5 });
        break;
      case "rule":
        need(14);
        doc.setDrawColor(220, 214, 203);
        doc.setLineWidth(0.6);
        doc.line(M, y + 4, M + W, y + 4);
        y += 14;
        break;
      default:
        write(b.text, { size: 9.5, gap: 6 });
    }
  }

  // Page numbers last, once the total is known.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(`${i} / ${pages}`, PAGE_W - M, PAGE_H - 24, { align: "right" });
  }

  return doc.output("blob");
}
