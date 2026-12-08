// Serialise an account plan to Markdown.
//
// Built on the server from the same objects the page renders, so the export
// cannot drift from the screen — a second copy of this logic in the browser
// would be a second place for a field name to go stale.
//
// Every claim keeps its source link, exactly as on screen. A plan that leaves
// the app loses the "source ↗" affordance, so the URL has to travel inline or
// the rep ends up quoting an unverifiable figure in a meeting.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type PlanData = {
  name: string;
  ticker?: string | null;
  tier?: string | null;
  hqState?: string | null;
  entityType?: string | null;
  employees?: number | null;
  preparedOn: string;
  period?: string | null;
  facts?: Record<string, number>;
  locus?: string | null;
  decisionNote?: string | null;
  decisionSource?: string | null;
  peer?: { name: string; ticker?: string | null; similarity: number } | null;
  people?: { name: string; title?: string | null; role_tag?: string | null }[];
  priorities?: any;
  risks?: any;
  dockets?: any;
  business?: any;
  hiring?: any;
  comp?: any;
  stack?: any;
  fleet?: any;
  muni?: any;
  inferred?: any;
};

const LOCUS_TEXT: Record<string, string> = {
  local: "Decisions are made locally",
  corporate: "Decisions run through the parent",
  mixed: "Split — local input, corporate approval",
};

const ROLE_TEXT: Record<string, string> = {
  economic_buyer: "Economic buyer", champion: "Champion", exec_sponsor: "Exec sponsor",
  influencer: "Influencer", end_user: "User", blocker: "Blocker",
};

const money = (v?: number | null) =>
  v == null ? null : `${v < 0 ? "-" : ""}$${Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(1) + "B" : Math.round(Math.abs(v)) + "M"}`;

/** A source as a Markdown link, or nothing. Never emits a bare "source". */
const src = (url?: string | null) => (url && /^https?:\/\//.test(url) ? ` ([source](${url}))` : "");

/** Collapse whitespace so a quote pulled from a filing cannot break the list. */
const flat = (s?: string | null) => (s ? String(s).replace(/\s+/g, " ").trim() : "");

/**
 * An `as_of` is written for a caption, not a heading. Ameren's is 90 characters
 * ("Q1 2026 (three months ended March 31, 2026); MD&A covers fiscal year ended
 * December 31, 2025"), which makes an unreadable Markdown heading, so headings
 * take the first clause only. The full value still appears in the body.
 */
const asOf = (v?: string | null) => {
  const t = flat(v).split(/[;(]/)[0].trim();
  return t ? ` · ${t.length > 44 ? t.slice(0, 44).trimEnd() + "…" : t}` : "";
};

export function buildPlanMarkdown(d: PlanData): string {
  const L: string[] = [];
  const h2 = (t: string) => { L.push("", `## ${t}`, ""); };

  // ---- header
  const subtitle = [d.ticker, d.tier ? `Tier ${d.tier}` : null, d.hqState, d.entityType]
    .filter(Boolean).join(" · ");
  L.push(`# ${d.name} — Account Plan`);
  if (subtitle) L.push("", `*${subtitle}*`);
  L.push("", `Prepared ${d.preparedOn}`);

  // ---- snapshot
  const f = d.facts ?? {};
  const rows: [string, string | null][] = [
    ["Revenue", money(f.revenue)],
    ["Net income", money(f.net_income)],
    ["Assets", money(f.assets)],
    ["Debt", money(f.debt)],
    ["Cash", money(f.cash)],
    ["Capex", money(f.capex)],
    ["Employees", d.employees ? `~${Number(d.employees).toLocaleString()}` : null],
  ].filter((r) => r[1]) as [string, string][];
  if (rows.length) {
    h2(`Snapshot${d.period ? ` · ${d.period}` : ""}`);
    L.push("| Measure | Value |", "| --- | --- |");
    for (const [k, v] of rows) L.push(`| ${k} | ${v} |`);
  }

  // ---- decision authority
  if (d.locus) {
    h2("Where decisions get made");
    L.push(`**${LOCUS_TEXT[d.locus] ?? d.locus}**`);
    if (d.decisionNote) L.push("", flat(d.decisionNote) + src(d.decisionSource));
  }

  // ---- leadership priorities
  const prio = d.priorities;
  if (prio?.priorities?.length) {
    h2(`What leadership is saying${asOf(prio.as_of)}`);
    if (prio.as_of) L.push(`*As of ${flat(prio.as_of)}*`, "");
    if (prio.summary) L.push(flat(prio.summary), "");
    for (const p of prio.priorities) {
      L.push(`### ${flat(p.theme)}`);
      if (p.detail) L.push(flat(p.detail));
      if (p.quote) L.push("", `> "${flat(p.quote)}"${p.who ? ` — ${flat(p.who)}` : ""}`);
      if (p.angle) L.push("", `**Our angle:** ${flat(p.angle)}${src(p.source)}`);
      else if (p.source) L.push("", flat(src(p.source)).trim());
      L.push("");
    }
  }

  // ---- the business (non-filers)
  const biz = d.business;
  if (biz?.developments?.length || biz?.scale?.length || biz?.systems?.length) {
    h2(`The business${asOf(biz.as_of)}`);
    if (biz.summary) L.push(flat(biz.summary), "");
    if (biz.what_they_do) L.push(flat(biz.what_they_do), "");
    for (const s of biz.scale ?? []) L.push(`- **${flat(s.label)}:** ${flat(s.value)}${src(s.source)}`);
    if (biz.systems?.length) {
      L.push("", "**Systems seen**");
      for (const s of biz.systems) L.push(`- **${flat(s.name)}** — ${flat(s.evidence)}${src(s.source)}`);
    }
    for (const x of biz.developments ?? []) {
      L.push("", `### ${flat(x.headline)}${x.date ? ` · ${flat(x.date)}` : ""}`);
      if (x.detail) L.push(flat(x.detail));
      if (x.angle) L.push("", `**Our angle:** ${flat(x.angle)}${src(x.source)}`);
    }
    if (biz.how_they_decide) L.push("", `**How they decide:** ${flat(biz.how_they_decide)}`);
  }

  // ---- rate cases
  const dock = d.dockets;
  if (dock?.cases?.length) {
    h2(`What they're asking regulators for${asOf(dock.as_of)}`);
    if (dock.summary) L.push(flat(dock.summary), "");
    for (const c of dock.cases) {
      L.push(`### ${flat(c.docket)} · ${flat(c.commission)}`);
      if (c.ask) L.push(`**Asking ${flat(c.ask)}**`);
      if (c.drivers) L.push(flat(c.drivers));
      const meta = [c.filed ? `Filed ${flat(c.filed)}` : null, c.status ? flat(c.status) : null].filter(Boolean).join(" · ");
      if (meta) L.push("", `*${meta}*`);
      if (c.systems?.length) L.push("", `**Systems named:** ${c.systems.map(flat).join(" · ")}`);
      if (c.angle) L.push("", `**Our angle:** ${flat(c.angle)}${src(c.source)}`);
      L.push("");
    }
  }

  // ---- risk factors
  const risk = d.risks;
  if (risk?.risks?.length) {
    h2(`Where they say they're exposed${risk.as_of ? ` · 10-K Item 1A, FY${risk.as_of}` : ""}`);
    if (risk.summary) L.push(flat(risk.summary), "");
    for (const r of risk.risks) {
      L.push(`### ${flat(r.theme)}${r.exposure ? ` · ${flat(r.exposure)}` : ""}`);
      if (r.detail) L.push(flat(r.detail));
      if (r.quote) L.push("", `> "${flat(r.quote)}"`);
      if (r.angle) L.push("", `**Our angle:** ${flat(r.angle)}${src(r.source)}`);
      L.push("");
    }
  }

  // ---- deep intel
  const intel: string[] = [];
  if (d.stack?.systems?.length || d.stack?.summary) {
    intel.push(`**What they run today**${d.stack.incumbent && d.stack.incumbent !== "unclear" ? ` · ${flat(d.stack.incumbent)}` : ""}`);
    if (d.stack.summary) intel.push(flat(d.stack.summary));
    for (const sy of d.stack.systems ?? []) {
      intel.push(`- **${flat(sy.vendor)}${sy.product ? ` ${flat(sy.product)}` : ""}** · ${flat(sy.area)} · ${flat(sy.confidence)} confidence — ${flat(sy.evidence)}${src(sy.source)}`);
    }
    for (const a of d.stack.angles ?? []) intel.push(`- *${flat(a.headline)}* — ${flat(a.detail)}`);
    intel.push("");
  }
  if (d.comp?.summary || d.comp?.metrics?.length) {
    intel.push("**What leadership is paid to hit**");
    if (d.comp.summary) intel.push(flat(d.comp.summary));
    for (const m of (d.comp.metrics ?? []).slice(0, 6)) {
      intel.push(`- **${flat(m.metric)}**${m.detail ? ` — ${flat(m.detail)}` : ""}${m.angle ? ` · *Angle:* ${flat(m.angle)}` : ""}`);
    }
    if (d.comp.source) intel.push(`${src(d.comp.source).trim()}`);
    intel.push("");
  }
  if (d.hiring?.summary || d.hiring?.roles?.length) {
    intel.push(`**Hiring signals**${d.hiring.signal ? ` · ${String(d.hiring.signal).toUpperCase()}` : ""}`);
    if (d.hiring.summary) intel.push(flat(d.hiring.summary));
    for (const r of (d.hiring.roles ?? []).slice(0, 6)) {
      intel.push(`- **${flat(r.title)}**${r.why ? ` — ${flat(r.why)}` : ""}${src(r.source)}`);
    }
    if (d.hiring.vendors?.length) {
      intel.push(`- Systems named in postings: ${d.hiring.vendors.map((v: any) => `${flat(v.vendor)} ×${v.mentions}`).join(" · ")}`);
    }
    intel.push("");
  }
  if (d.fleet?.total_mw != null) {
    intel.push("**Generation fleet**");
    if (d.fleet.total_mw > 0) intel.push(`≈ ${Number(d.fleet.total_mw).toLocaleString()} MW capacity`);
    if (d.fleet.mix?.length) intel.push(d.fleet.mix.map((x: any) => `${flat(x.fuel)} ${Math.round(x.share_pct)}%`).join(" · "));
    for (const n of (d.fleet.notable ?? []).slice(0, 4)) intel.push(`- ${flat(n)}`);
    if (d.fleet.source) intel.push(`${src(d.fleet.source).trim()}`);
    intel.push("");
  }
  if (d.muni && (d.muni.revenue_musd != null || d.muni.customers != null)) {
    intel.push("**Municipal financials**");
    if (d.muni.summary) intel.push(flat(d.muni.summary));
    const bits = [
      d.muni.revenue_musd != null ? `Revenue ${money(d.muni.revenue_musd)}` : null,
      d.muni.customers != null ? `${Number(d.muni.customers).toLocaleString()} customers` : null,
    ].filter(Boolean);
    if (bits.length) intel.push(bits.join(" · "));
    intel.push("");
  }
  if (intel.length) { h2("Deep intel"); L.push(...intel); }

  // ---- inferred read, kept clearly labelled as inference
  if (d.inferred?.areas?.length) {
    h2("Informed read · no public filings");
    L.push("> This company files nothing public. The following is a PATTERN for companies of its type, not reported fact.", "");
    if (d.inferred.profile) L.push(`**${flat(d.inferred.profile)}**`, "");
    if (d.inferred.basis?.length) L.push(`**What we actually know:** ${d.inferred.basis.map(flat).join(" · ")}`, "");
    for (const a of d.inferred.areas) {
      L.push(`- **${flat(a.area ?? a.theme ?? "")}** — ${flat(a.typical ?? a.detail ?? "")}${a.confirm ? ` *Confirm by:* ${flat(a.confirm)}` : ""}`);
    }
    if (d.inferred.caution) L.push("", `**Could be wrong if:** ${flat(d.inferred.caution)}`);
  }

  // ---- peer + people
  if (d.peer) {
    h2("Closest peer");
    L.push(`**${flat(d.peer.name)}**${d.peer.ticker ? ` (${d.peer.ticker})` : ""} — ${d.peer.similarity}% similar on reported financials`);
  }
  if (d.people?.length) {
    h2("Key people");
    for (const p of d.people) {
      const role = p.role_tag ? ` [${ROLE_TEXT[p.role_tag] ?? p.role_tag}]` : "";
      L.push(`- **${flat(p.name)}**${p.title ? ` — ${flat(p.title)}` : ""}${role}`);
    }
  }

  L.push(
    "",
    "---",
    "",
    "Financials from SEC EDGAR; operations from EIA/FERC; researched sections from public web sources, each linked above.",
    "All public data — verify against the source before relying on it. Educational tool, not investment advice.",
  );

  return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** A filename-safe slug: "AMEREN CORP" -> "ameren-corp-account-plan-2026-12-08.md" */
export function planFilename(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "account";
  return `${slug}-account-plan-${new Date().toISOString().slice(0, 10)}.md`;
}
