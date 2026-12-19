import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/components/Shell";
import { classifyFiling, SUGGESTED_MOVE } from "@/lib/signalTypes";
import DraftOutreach from "@/components/DraftOutreach";
import WhatChanged from "@/components/WhatChanged";
import RefreshNews from "./RefreshNews";

// Buying-signal feed (SPEC 7c): classified SEC events for the accounts in the
// book — earnings, exec changes, M&A, financings — each with a suggested move.
/* eslint-disable @typescript-eslint/no-explicit-any */
const fmtDay = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default async function SignalsPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  // Scoped server-side rather than hidden client-side, so "Mine" narrows the
  // queries themselves — the filing and news lookups are capped (50 events,
  // 400 stories), and filtering after the fact would let a teammate's busy
  // account push your own signals off the end of the list.
  const scope = (await searchParams).scope === "mine" ? "mine" : "all";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("users").select("tenant_id, role").eq("id", user.id).maybeSingle();
  const isAdmin = me?.role === "admin";

  const { data: list } = await supabase.from("account_lists")
    .select("id").eq("tenant_id", me?.tenant_id ?? "").order("created_at").limit(1).maybeSingle();
  const { data: accts } = await supabase.from("accounts")
    .select("id, entity_id, owner").eq("list_id", list?.id ?? "00000000-0000-0000-0000-000000000000");
  const inScope = ((accts ?? []) as any[]).filter((a) => scope === "all" || a.owner === user.id);
  const acctOf: Record<string, string> = {};
  for (const a of inScope) if (a.entity_id) acctOf[a.entity_id] = a.id;
  const entityIds = Object.keys(acctOf);
  const mineCount = ((accts ?? []) as any[]).filter((a) => a.owner === user.id).length;
  const allCount = ((accts ?? []) as any[]).length;

  const since = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const [{ data: events }, { data: news }, { data: bookEnts }, { data: lastSweep }] = await Promise.all([
    entityIds.length
      ? supabase.from("filing_events")
          .select("id, form, filed, items, label, accession, entity:entities(id, canonical_name, ticker, cik)")
          .in("entity_id", entityIds).gte("filed", since)
          .order("filed", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as any[] }),
    // High-volume now (daily per-account harvest): fetch a full month's worth;
    // the 30-day freshness filter below governs what's shown.
    supabase.from("news_items").select("*").order("created_at", { ascending: false }).limit(400),
    entityIds.length ? supabase.from("entities").select("id, canonical_name, ticker").in("id", entityIds) : Promise.resolve({ data: [] as any[] }),
    supabase.from("app_settings").select("value").eq("key", "news_sweep_last_run").maybeSingle(),
  ]);

  // Only show recent stories: by publish date when we have one, else by when
  // the sweep found it (old-published items linger in the table otherwise).
  const newsCut = Date.now() - 30 * 24 * 3600 * 1000;
  const freshNews = ((news ?? []) as any[]).filter((n) => {
    const d = n.published ? new Date(n.published + "T12:00:00") : new Date(n.created_at);
    return +d >= newsCut;
  });

  // Highlight industry stories that mention one of the book's accounts.
  // Keys keep their entity so a match can resolve back to the account (for
  // rate-case promotion + outreach drafting).
  const bookKeys = ((bookEnts ?? []) as any[]).flatMap((e) => {
    const words = String(e.canonical_name).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !["corp", "corporation", "company", "energy", "inc", "group", "holdings"].includes(w));
    return [...(e.ticker ? [String(e.ticker).toLowerCase()] : []), words.slice(0, 2).join(" ")]
      .filter((s) => s.length > 3).map((key) => ({ key, entityId: e.id as string }));
  });
  const matchBook = (n: any): string | null => {
    const hay = `${n.headline} ${n.companies || ""}`.toLowerCase();
    return bookKeys.find((b) => hay.includes(b.key))?.entityId ?? null;
  };
  const mentionsBook = (n: any) => matchBook(n) != null;
  // Rate cases naming a book account are account signals, not industry chatter —
  // promote them into "Your accounts" (and out of the industry list).
  const rateCases = freshNews.filter((n) => n.category === "rates" && mentionsBook(n));
  const industryNews = freshNews.filter((n) => !rateCases.includes(n));

  const CAT: Record<string, { label: string; icon: string; color: string }> = {
    capital_projects: { label: "Capital projects", icon: "🏗️", color: "#9A6700" },
    data_centers: { label: "Data centers", icon: "🖥️", color: "#6A3E8E" },
    regulatory: { label: "Regulatory", icon: "🏛️", color: "#0572CE" },
    rates: { label: "Rate case", icon: "⚖️", color: "#006B72" },
    ma: { label: "M&A", icon: "🤝", color: "#B23A2E" },
    grid: { label: "Grid", icon: "⚡", color: "#1B7A47" },
    competitor: { label: "Competitor", icon: "🥊", color: "#6A3E8E" },
    other: { label: "Industry", icon: "📰", color: "#8A7E6E" },
  };

  return (
    <Shell active="home" isAdmin={isAdmin}>
      <h1>Signal <span style={{ color: "var(--red)" }}>feed</span></h1>
      <p style={{ color: "var(--ink2)", fontSize: 13, marginTop: 0 }}>
        What's happening at your accounts — earnings, executive changes, deals, and financings from SEC filings, checked daily.
        Industry and per-account news is swept on demand{isAdmin ? "" : " by an admin"}, so it only costs when you ask for it.
      </p>
      {isAdmin && <RefreshNews lastRun={(lastSweep as any)?.value ?? null} />}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "4px 0 8px" }}>
        <div className="sigttl" style={{ margin: 0 }}>📁 {scope === "mine" ? "My accounts" : "Team book"} · {scope === "mine" ? mineCount : allCount}</div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <Link href="/signals" scroll={false} className="mini" style={{ fontWeight: 700, background: scope === "all" ? "var(--cream2)" : "#fff", textDecoration: "none" }}>All</Link>
          <Link href="/signals?scope=mine" scroll={false} className="mini" style={{ fontWeight: 700, background: scope === "mine" ? "var(--cream2)" : "#fff", textDecoration: "none" }}>Mine</Link>
        </div>
      </div>
      {rateCases.map((n: any) => {
        let domain = "";
        try { domain = new URL(n.source_url).hostname.replace(/^www\./, ""); } catch { /* keep empty */ }
        return (
          <div key={n.id} className="card" style={{ display: "flex", gap: 12, marginBottom: 8, padding: "13px 14px", outline: "2px solid var(--gold)" }}>
            <div style={{ fontSize: 22, lineHeight: 1 }}>⚖️</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <a href={n.source_url} target="_blank" rel="noreferrer" style={{ fontWeight: 700, fontSize: 14, color: "inherit" }}>{n.headline}</a>
              <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 3 }}>{n.summary}</div>
              <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 5 }}>
                <b style={{ color: "#006B72" }}>Rate case in play</b> — the capital program is under regulatory scrutiny; the O&amp;M-efficiency and capital-controls story lands best right now.
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 7, flexWrap: "wrap" }}>
                <span style={{ background: "#006B72", color: "#fff", fontSize: 10, fontWeight: 700, borderRadius: 4, padding: "2px 7px" }}>Rate case</span>
                <span style={{ background: "var(--gold)", color: "#fff", fontSize: 10, fontWeight: 700, borderRadius: 4, padding: "2px 7px" }}>★ your account</span>
                {n.published && <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>{fmtDay(n.published)}</span>}
                {domain && <span style={{ fontSize: 11, color: "var(--muted)" }}>{domain}</span>}
                {acctOf[matchBook(n) ?? ""] && <DraftOutreach accountId={acctOf[matchBook(n)!]} trigger={{ kind: "rate_case", title: n.headline, detail: n.summary, date: n.published || undefined, url: n.source_url }} />}
              </div>
            </div>
          </div>
        );
      })}
      {(events ?? []).length === 0 && rateCases.length === 0 && (
        <div className="card" style={{ background: "#FAF6EE", borderColor: "#E6CF94", color: "#7A5B12", fontSize: 13.5 }}>
          Nothing in the last 60 days from {scope === "mine" ? "your accounts" : "the team book"}.{scope === "mine" && allCount > mineCount ? " Try All to see the rest of the team's." : ""} The watcher checks daily — enable notifications on the <Link href="/">Me page</Link> to get pinged when something lands.
        </div>
      )}

      {(events ?? []).map((ev: any) => {
        const sig = classifyFiling(ev.form, ev.items) ?? { kind: "earnings" as const, label: ev.label || `${ev.form} filed`, icon: "📄" };
        const isEarnings = sig.kind === "earnings";
        const hubId = acctOf[ev.entity.id];
        const filingUrl = ev.accession && ev.entity.cik
          ? `https://www.sec.gov/Archives/edgar/data/${Number(ev.entity.cik)}/${String(ev.accession).replace(/-/g, "")}/`
          : null;
        return (
          <div key={ev.id} className="card" style={{ display: "flex", gap: 12, marginBottom: 8, padding: "13px 14px" }}>
            <div style={{ fontSize: 22, lineHeight: 1 }}>{sig.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{ev.entity.canonical_name}{ev.entity.ticker ? <span style={{ color: "var(--muted)", fontWeight: 600 }}> · {ev.entity.ticker}</span> : null}</span>
                <span style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 600, flexShrink: 0 }}>{fmtDay(ev.filed)}</span>
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 1 }}>
                {filingUrl
                  ? <a href={filingUrl} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>{ev.label || sig.label} <span style={{ color: "var(--blue)", fontSize: 12 }}>↗</span></a>
                  : (ev.label || sig.label)}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 3 }}>{SUGGESTED_MOVE[sig.kind]}</div>
              <div style={{ display: "flex", gap: 10, marginTop: 7, flexWrap: "wrap", alignItems: "center" }}>
                {isEarnings && (
                  <Link href={`/challenge/pulse?entity=${ev.entity.id}`} style={{ fontSize: 12.5, fontWeight: 700, color: "var(--red)" }}>Take the pulse →</Link>
                )}
                {isEarnings && <WhatChanged entityId={ev.entity.id} />}
                {hubId && <Link href={`/territory/account/${hubId}`} style={{ fontSize: 12.5, fontWeight: 700, color: "var(--blue)" }}>Open account →</Link>}
                {hubId && <DraftOutreach accountId={hubId} trigger={{ kind: "filing", title: ev.label || sig.label, detail: SUGGESTED_MOVE[sig.kind], date: ev.filed }} />}
              </div>
            </div>
          </div>
        );
      })}

      <div className="sigttl" style={{ marginTop: 26 }}>🏭 Across the industry</div>
      {industryNews.length === 0 && (
        <div className="card" style={{ fontSize: 13, color: "var(--ink2)" }}>
          The industry sweep — capital projects, data-center deals, regulatory moves — runs when you ask for it.{isAdmin ? " Press Refresh news above." : " Ask an admin to refresh."}
        </div>
      )}
      {industryNews.slice(0, 60).map((n: any) => {
        const cat = CAT[n.category] ?? CAT.other;
        const hot = mentionsBook(n);
        let domain = "";
        try { domain = new URL(n.source_url).hostname.replace(/^www\./, ""); } catch { /* keep empty */ }
        return (
          <div key={n.id} className="card" style={{ display: "flex", gap: 12, marginBottom: 8, padding: "13px 14px", outline: hot ? "2px solid var(--gold)" : "none" }}>
            <div style={{ fontSize: 20, lineHeight: 1 }}>{cat.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <a href={n.source_url} target="_blank" rel="noreferrer" style={{ fontWeight: 700, fontSize: 14, color: "inherit" }}>{n.headline}</a>
              <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 3 }}>{n.summary}</div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 7, flexWrap: "wrap" }}>
                <span style={{ background: cat.color, color: "#fff", fontSize: 10, fontWeight: 700, borderRadius: 4, padding: "2px 7px" }}>{cat.label}</span>
                {hot && <span style={{ background: "var(--gold)", color: "#fff", fontSize: 10, fontWeight: 700, borderRadius: 4, padding: "2px 7px" }}>★ mentions your account</span>}
                {n.published && <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>{fmtDay(n.published)}</span>}
                {domain && <span style={{ fontSize: 11, color: "var(--muted)" }}>{domain}</span>}
              </div>
            </div>
          </div>
        );
      })}

      {industryNews.length > 60 && (
        <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>Showing the 60 most recent · older items age out after 30 days.</p>
      )}
      <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 12 }}>
        Sources: SEC EDGAR filings (checked daily) + per-account news harvest and industry web sweep (on demand) · verify before acting.
      </p>
      <style>{`
        .sigttl{font-size:11px;font-weight:700;color:#8A7E6E;text-transform:uppercase;letter-spacing:.6px;margin:18px 0 8px}
        /* Matches the All/Mine control on the Accounts page — same size, same
           weight, same selected fill — so the two read as one idea. */
        .mini{border:1px solid var(--border);background:#fff;border-radius:6px;padding:5px 9px;font-size:12px;font-weight:700;color:var(--ink2);cursor:pointer;text-decoration:none;display:inline-block}
      `}</style>
    </Shell>
  );
}
