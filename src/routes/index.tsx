import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart, Bar, ScatterChart, Scatter, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
  ResponsiveContainer, Cell, ComposedChart,
} from "recharts";
import {
  CHANNELS, MONTHLY_BUDGET, buildModels, optimizeAllocation,
  projectAllocation, CHANNEL_STRATEGY, ROLE_LABEL,
  type DailyRow, type ChannelModel, type AllocationResult,
} from "@/lib/mmo-analytics";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mix · Marketing Allocation Intelligence" },
      { name: "description", content: "₹50 lakh/month across 10 channels — a strategic, scalability-aware marketing mix optimizer." },
    ],
  }),
  component: Index,
});

const API_BASE = "https://mosaicfellowship.in/api/data/marketing/daily";
const PAGES_TOTAL = 110;
const DAYS_IN_MONTH = 30;

const CHANNEL_COLORS: Record<string, string> = {
  "Meta Ads": "#1f5a6e", "Google Search": "#b8893d", "Google Display": "#9d2a2a",
  "YouTube": "#c45a3d", "Instagram Reels": "#5a2a4a", "Email": "#2f5a3d",
  "SMS": "#7a8c4f", "Influencer": "#8a4a8a", "Affiliate": "#3d6b8a", "Organic Social": "#8a6428",
};

const fmtINR = (n: number) => {
  if (n == null || isNaN(n)) return "—";
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  if (Math.abs(n) >= 1e3) return `₹${(n / 1e3).toFixed(1)}K`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
};
const fmtRoas = (n: number) => (n == null || isNaN(n) ? "—" : `${n.toFixed(2)}×`);
const fmtNum = (n: number) => (n == null || isNaN(n) ? "—" : Math.round(n).toLocaleString("en-IN"));

function Index() {
  const [data, setData] = useState<DailyRow[] | null>(null);
  const [progress, setProgress] = useState({ loaded: 0, total: PAGES_TOTAL, rows: 0 });
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Try the live API first (full 3-year dataset)
        const all: DailyRow[] = [];
        const BATCH = 8;
        let apiOk = true;
        try {
          for (let start = 1; start <= PAGES_TOTAL; start += BATCH) {
            const pages: number[] = [];
            for (let p = start; p < start + BATCH && p <= PAGES_TOTAL; p++) pages.push(p);
            const results = await Promise.all(
              pages.map((p) => fetch(`${API_BASE}?page=${p}&limit=100`).then((r) => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
              }))
            );
            if (cancelled) return;
            results.forEach((r: any) => { if (r?.data) all.push(...r.data); });
            setProgress({ loaded: Math.min(start + BATCH - 1, PAGES_TOTAL), total: PAGES_TOTAL, rows: all.length });
          }
        } catch {
          apiOk = false;
        }
        if (!apiOk || all.length < 100) {
          // Fallback to local sample
          const r = await fetch("/mossaic_dataset.json");
          const j = await r.json();
          if (!cancelled) {
            setData(j.data || j);
            setProgress({ loaded: PAGES_TOTAL, total: PAGES_TOTAL, rows: (j.data || j).length });
          }
          return;
        }
        if (!cancelled) setData(all);
      } catch (e: any) {
        if (!cancelled) setError(e.message || "Failed to load data");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const models = useMemo(() => (data ? buildModels(data) : null), [data]);
  const optimal = useMemo(() => (models ? optimizeAllocation(models) : null), [models]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-8">
        <div className="text-center">
          <div className="font-serif text-2xl mb-2">Couldn't load data</div>
          <div className="text-muted-foreground">{error}</div>
        </div>
      </div>
    );
  }
  if (!data || !models || !optimal) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <div className="font-serif text-3xl tracking-tight mb-6">
            Mix<span className="text-amber-700 italic">.</span>
          </div>
          <div className="w-64 h-1 bg-muted overflow-hidden mx-auto rounded">
            <div className="h-full bg-amber-700 animate-pulse" style={{ width: `${(progress.loaded / progress.total) * 100}%` }} />
          </div>
          <div className="text-xs text-muted-foreground mt-4 font-mono">
            Loading {progress.loaded}/{progress.total} · {fmtNum(progress.rows)} rows
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfbf8] text-[#1a1815]">
      <Masthead data={data} />
      <Tabs active={tab} onChange={setTab} />
      <main className="max-w-[1280px] mx-auto px-6 pb-24">
        {tab === "overview" && <OverviewTab data={data} optimal={optimal} />}
        {tab === "channels" && <ChannelsTab models={models} />}
        {tab === "curves" && <CurvesTab data={data} models={models} />}
        {tab === "seasonality" && <SeasonalityTab models={models} />}
        {tab === "optimizer" && <OptimizerTab models={models} optimal={optimal} />}
      </main>
      <Footer data={data} />
    </div>
  );
}

function Masthead({ data }: { data: DailyRow[] }) {
  const dates = useMemo(() => [...new Set(data.map((d) => d.date))].sort(), [data]);
  return (
    <header className="border-b border-[#1a1815] bg-[#fcfbf8]">
      <div className="max-w-[1280px] mx-auto px-6 pt-8 pb-4">
        <div className="flex items-baseline justify-between text-xs font-mono uppercase tracking-widest text-[#807a70]">
          <div>Vol. I · Issue 01<br />Strategy Quarterly</div>
          <div className="text-right">Marketing Allocation<br />Intelligence · ₹50L/mo</div>
        </div>
        <h1 className="font-serif text-center text-[120px] md:text-[180px] leading-none tracking-tighter my-2">
          Mix<span className="text-[#b8893d] italic">.</span>
        </h1>
        <div className="flex flex-wrap justify-between gap-3 text-[11px] font-mono uppercase tracking-widest text-[#807a70] border-t border-[#1a1815] pt-3">
          <span>The Allocation Question</span>
          <span>{data.length.toLocaleString("en-IN")} observations</span>
          <span>{dates[0]} — {dates[dates.length - 1]}</span>
          <span>10 channels · {dates.length} days</span>
        </div>
      </div>
    </header>
  );
}

function Tabs({ active, onChange }: { active: string; onChange: (s: string) => void }) {
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "channels", label: "Channel Ledger" },
    { id: "curves", label: "Response Curves" },
    { id: "seasonality", label: "Day-of-Week" },
    { id: "optimizer", label: "Allocation Tool" },
  ];
  return (
    <nav className="border-b border-[#e6dfcf] sticky top-0 bg-[#fcfbf8] z-10">
      <div className="max-w-[1280px] mx-auto px-6 flex flex-wrap gap-1 overflow-x-auto">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={`px-4 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              active === t.id ? "border-[#1a1815] text-[#1a1815]" : "border-transparent text-[#807a70] hover:text-[#1a1815]"
            }`}
          >
            <span className="font-mono text-[10px] mr-2 text-[#b8893d]">{String(i + 1).padStart(2, "0")}</span>
            {t.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

function OverviewTab({ data, optimal }: { data: DailyRow[]; optimal: AllocationResult }) {
  const totals = useMemo(() => {
    const totalSpend = data.reduce((a, b) => a + b.spend, 0);
    const totalRevenue = data.reduce((a, b) => a + b.revenue, 0);
    const totalNew = data.reduce((a, b) => a + b.new_customers, 0);
    const dates = [...new Set(data.map((d) => d.date))];
    const monthlyHistorical = (totalSpend / dates.length) * DAYS_IN_MONTH;
    return {
      totalSpend, totalRevenue,
      blendedRoas: totalRevenue / totalSpend,
      blendedCpa: totalSpend / totalNew,
      monthlyHistorical,
      monthlyHistoricalRevenue: (totalRevenue / dates.length) * DAYS_IN_MONTH,
      days: dates.length,
    };
  }, [data]);

  const baselineRev = totals.monthlyHistoricalRevenue * (MONTHLY_BUDGET / totals.monthlyHistorical);
  const uplift = optimal.totalRevenue - baselineRev;
  const upliftPct = uplift / baselineRev;

  return (
    <div className="pt-8">
      <section className="grid md:grid-cols-2 gap-12 mb-12">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#807a70] mb-4">The Headline</div>
          <h2 className="font-serif text-4xl md:text-5xl leading-[1.1] tracking-tight">
            Reallocating ₹50 lakh a month could lift revenue by{" "}
            <em className="text-[#b8893d]">{(upliftPct * 100).toFixed(1)}%</em> — without spending an extra rupee.
          </h2>
          <div className="text-xs font-mono uppercase tracking-widest text-[#807a70] mt-6">
            By the Numbers · {data.length.toLocaleString("en-IN")} daily observations across 10 channels
          </div>
        </div>
        <div className="text-[15px] leading-relaxed text-[#4a463f] md:pt-12">
          Three years of daily channel data reveal a portfolio that is over-weighted toward
          high-volume but low-efficiency channels. The model recommends a strategically balanced
          rebalancing — respecting capacity caps on retention channels, leaning into scalable
          acquisition — that compounds into meaningful gains.
        </div>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-4 border-y border-[#1a1815] divide-x divide-[#e6dfcf] mb-12">
        <Stat label="Historical Spend" value={fmtINR(totals.totalSpend)} foot={`over ${totals.days} days`} />
        <Stat label="Historical Revenue" value={fmtINR(totals.totalRevenue)} foot="attributable" />
        <Stat label="Blended ROAS" value={`${totals.blendedRoas.toFixed(2)}×`} foot="portfolio average" />
        <Stat label="Blended CPA" value={fmtINR(totals.blendedCpa)} foot="per new customer" />
      </div>

      <section>
        <SectionHead num="I." title="The recommended allocation" sub="Strategic optimizer · capacity-aware caps · saturation-adjusted curves" />
        <div className="grid lg:grid-cols-[1fr_320px] gap-6">
          <RecommendedAllocationTable optimal={optimal} />
          <div className="bg-[#1a1815] text-[#f5f0e6] p-6 rounded">
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787] mb-1">Projected Monthly Revenue</div>
            <div className="text-4xl font-serif">{fmtINR(optimal.totalRevenue)}</div>
            <div className="text-sm text-[#7fb88a] mt-2">▲ {fmtINR(uplift)} vs current pacing ({(upliftPct * 100).toFixed(1)}%)</div>
            <hr className="my-4 border-[#3a3530]" />
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787] mb-1">Projected Blended ROAS</div>
            <div className="text-3xl font-serif">{optimal.blendedRoas.toFixed(2)}×</div>
            <hr className="my-4 border-[#3a3530]" />
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787] mb-2">Methodology</div>
            <p className="text-[13px] text-[#d8cfbb] leading-relaxed">
              Each channel's daily revenue is fitted to a power-law curve <span className="font-mono">R = a·S^b</span>,
              then bent further down past historical p75 spend to reflect saturation.
              Channels are tagged <em>scalable acquisition</em>, <em>retention</em>, or <em>brand</em>
              {" "}with role-specific share caps. The optimizer equalizes <em>saturation-adjusted</em> marginal
              revenue across channels — maximizing blended portfolio ROAS, not isolated channel ROAS.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, foot }: { label: string; value: string; foot: string }) {
  return (
    <div className="p-5">
      <div className="text-[10px] font-mono uppercase tracking-widest text-[#807a70]">{label}</div>
      <div className="text-2xl font-serif mt-1">{value}</div>
      <div className="text-[11px] text-[#807a70] mt-1">{foot}</div>
    </div>
  );
}

function SectionHead({ num, title, sub }: { num: string; title: string; sub?: string }) {
  return (
    <div className="flex items-baseline gap-4 border-b border-[#1a1815] pb-3 mb-6">
      <span className="font-serif text-2xl text-[#b8893d]">{num}</span>
      <h3 className="font-serif text-2xl flex-1">{title}</h3>
      {sub && <span className="text-[11px] font-mono uppercase tracking-widest text-[#807a70] hidden md:block">{sub}</span>}
    </div>
  );
}

function RecommendedAllocationTable({ optimal }: { optimal: AllocationResult }) {
  const rows = CHANNELS.map((ch) => ({
    channel: ch,
    spend: optimal.perChannel[ch].monthlySpend,
    revenue: optimal.perChannel[ch].monthlyRev,
    roas: optimal.perChannel[ch].projectedRoas,
    pct: (optimal.perChannel[ch].monthlySpend / MONTHLY_BUDGET) * 100,
  })).sort((a, b) => b.spend - a.spend);

  return (
    <div className="border border-[#e6dfcf] rounded overflow-x-auto bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#1a1815]">
            <th className="text-left p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">#</th>
            <th className="text-left p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Channel</th>
            <th className="text-left p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Role</th>
            <th className="text-right p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Allocation</th>
            <th className="text-right p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Share</th>
            <th className="text-left p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Distribution</th>
            <th className="text-right p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Proj. Rev</th>
            <th className="text-right p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">ROAS</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const role = CHANNEL_STRATEGY[r.channel].role;
            const roleColor = role === "acquisition" ? "#1f5a6e" : role === "retention" ? "#2f5a3d" : "#8a6428";
            return (
              <tr key={r.channel} className="border-b border-[#f0ebe0] last:border-0">
                <td className="p-3 font-mono text-xs text-[#807a70]">{String(i + 1).padStart(2, "0")}</td>
                <td className="p-3 font-medium">
                  <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: CHANNEL_COLORS[r.channel] }} />
                  {r.channel}
                </td>
                <td className="p-3 font-mono text-[10px] uppercase tracking-wider" style={{ color: roleColor }}>
                  {ROLE_LABEL[role]}
                </td>
                <td className="p-3 text-right font-mono">{fmtINR(r.spend)}</td>
                <td className="p-3 text-right font-mono">{r.pct.toFixed(1)}%</td>
                <td className="p-3 w-32">
                  <div className="h-2 bg-[#f0ebe0] rounded">
                    <div className="h-full rounded" style={{ width: `${(r.pct / 25) * 100}%`, background: CHANNEL_COLORS[r.channel] }} />
                  </div>
                </td>
                <td className="p-3 text-right font-mono">{fmtINR(r.revenue)}</td>
                <td className="p-3 text-right font-mono font-semibold">{fmtRoas(r.roas)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ChannelsTab({ models }: { models: Record<string, ChannelModel> }) {
  const [sortBy, setSortBy] = useState<"weightedRoas" | "totalRevenue" | "totalSpend">("weightedRoas");
  const rows = useMemo(
    () => CHANNELS.map((ch) => ({ ch, ...models[ch] })).sort((a, b) => ((b as any)[sortBy] || 0) - ((a as any)[sortBy] || 0)),
    [models, sortBy]
  );
  const maxRoas = Math.max(...rows.map((r) => r.weightedRoas));

  return (
    <div className="pt-8">
      <SectionHead num="II." title="Channel performance, ranked" />
      <div className="flex gap-2 mb-4 text-xs font-mono uppercase tracking-wider">
        <span className="text-[#807a70] py-1">Sort by:</span>
        {(["weightedRoas", "totalRevenue", "totalSpend"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setSortBy(k)}
            className={`px-2 py-1 border ${sortBy === k ? "bg-[#1a1815] text-white border-[#1a1815]" : "border-[#e6dfcf] text-[#4a463f]"}`}
          >
            {k === "weightedRoas" ? "ROAS" : k === "totalRevenue" ? "Revenue" : "Spend"}
          </button>
        ))}
      </div>

      <div className="border border-[#e6dfcf] rounded overflow-x-auto bg-white mb-12">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#1a1815]">
              {["#", "Channel", "ROAS", "Performance", "Total Spend", "Total Revenue", "CPA", "Trend", "Curve b"].map((h) => (
                <th key={h} className="p-3 font-mono text-[10px] uppercase tracking-widest text-[#807a70] text-left">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const cls = r.weightedRoas >= 4 ? "#2f5a3d" : r.weightedRoas >= 2 ? "#b8893d" : "#9d2a2a";
              return (
                <tr key={r.ch} className="border-b border-[#f0ebe0] last:border-0">
                  <td className="p-3 font-mono text-xs text-[#807a70]">{String(i + 1).padStart(2, "0")}</td>
                  <td className="p-3 font-medium">
                    <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: cls }} />
                    {r.ch}
                  </td>
                  <td className="p-3 font-mono font-semibold">{fmtRoas(r.weightedRoas)}</td>
                  <td className="p-3 w-32">
                    <div className="h-2 bg-[#f0ebe0] rounded">
                      <div className="h-full rounded" style={{ width: `${(r.weightedRoas / maxRoas) * 100}%`, background: cls }} />
                    </div>
                  </td>
                  <td className="p-3 font-mono">{fmtINR(r.totalSpend)}</td>
                  <td className="p-3 font-mono">{fmtINR(r.totalRevenue)}</td>
                  <td className="p-3 font-mono">{fmtINR(r.blendedCpa)}</td>
                  <td className="p-3 font-mono" style={{ color: r.trend > 0 ? "#2f5a3d" : "#9d2a2a" }}>
                    {r.trend > 0 ? "▲" : "▼"} {(Math.abs(r.trend) * 100).toFixed(1)}%
                  </td>
                  <td className="p-3 font-mono">{r.model.b.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SectionHead num="III." title="ROAS distribution" />
      <div className="border border-[#e6dfcf] rounded p-6 bg-white">
        <ResponsiveContainer width="100%" height={400}>
          <BarChart data={rows} margin={{ top: 20, right: 20, left: 20, bottom: 80 }}>
            <CartesianGrid stroke="#e6dfcf" vertical={false} />
            <XAxis dataKey="ch" angle={-35} textAnchor="end" interval={0} height={80} stroke="#807a70" />
            <YAxis stroke="#807a70" />
            <Tooltip formatter={(v: number) => v.toFixed(2) + "×"} />
            <Bar dataKey="weightedRoas">
              {rows.map((r) => <Cell key={r.ch} fill={CHANNEL_COLORS[r.ch]} />)}
            </Bar>
            <ReferenceLine y={1} stroke="#9d2a2a" strokeDasharray="3 3" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function CurvesTab({ data, models }: { data: DailyRow[]; models: Record<string, ChannelModel> }) {
  const [sel, setSel] = useState("Meta Ads");
  const m = models[sel];
  const channelData = useMemo(() => data.filter((d) => d.channel === sel), [data, sel]);
  const curve = useMemo(() => {
    if (!m) return [];
    const out: { spend: number; fitted: number }[] = [];
    const minS = m.spendQuartiles.min, maxS = m.spendQuartiles.max;
    for (let i = 0; i <= 50; i++) {
      const s = minS + ((maxS - minS) * i) / 50;
      out.push({ spend: s, fitted: m.model.a * Math.pow(s, m.model.b) });
    }
    return out;
  }, [m]);
  const merged = [...channelData.map((d) => ({ spend: d.spend, revenue: d.revenue })), ...curve];

  return (
    <div className="pt-8">
      <SectionHead num="IV." title="Response curves & diminishing returns" sub="Power-law fit · revenue = a·spend^b" />
      <div className="flex gap-1 flex-wrap mb-6">
        {CHANNELS.map((ch) => (
          <button
            key={ch}
            onClick={() => setSel(ch)}
            className={`px-3 py-1.5 text-xs border ${sel === ch ? "bg-[#1a1815] text-white border-[#1a1815]" : "border-[#e6dfcf] text-[#4a463f]"}`}
          >
            {ch}
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[1fr_300px] gap-6">
        <div className="border border-[#e6dfcf] rounded p-6 bg-white">
          <ResponsiveContainer width="100%" height={420}>
            <ComposedChart data={merged} margin={{ top: 20, right: 20, left: 40, bottom: 40 }}>
              <CartesianGrid stroke="#e6dfcf" />
              <XAxis dataKey="spend" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v) => `${(v / 1e5).toFixed(0)}L`} stroke="#807a70" />
              <YAxis tickFormatter={(v) => `${(v / 1e5).toFixed(0)}L`} stroke="#807a70" />
              <Tooltip formatter={(v: number, n: string) => [fmtINR(v), n]} labelFormatter={(v: number) => `Spend: ${fmtINR(v)}`} />
              <Scatter dataKey="revenue" fill={CHANNEL_COLORS[sel]} fillOpacity={0.5} />
              <Line dataKey="fitted" stroke="#1a1815" dot={false} strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="space-y-4">
          <div className="border border-[#e6dfcf] rounded p-5 bg-white">
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#b8893d] mb-3">{sel} · Fit Statistics</div>
            <CurveStat label="Exponent (b)" value={m.model.b.toFixed(3)} hint={
              m.model.b < 0.7 ? "Strong diminishing returns"
              : m.model.b < 0.9 ? "Moderate diminishing returns"
              : m.model.b < 1.05 ? "Near-linear scaling" : "Increasing returns"
            } />
            <CurveStat label="R²" value={m.model.r2.toFixed(3)} />
            <CurveStat label="Observations" value={m.n.toString()} />
            <CurveStat label="Spend range" value={`${fmtINR(m.spendQuartiles.min)} → ${fmtINR(m.spendQuartiles.max)}`} />
          </div>
          <div className="border border-[#e6dfcf] rounded p-5 bg-white text-sm leading-relaxed">
            On low-spend days, realized ROAS averages <strong className="font-mono">{m.lowSpendRoas.toFixed(2)}×</strong>;
            on high-spend days it changes to <strong className="font-mono">{m.highSpendRoas.toFixed(2)}×</strong> —
            an efficiency change of{" "}
            <strong style={{ color: m.drStrength > 0 ? "#9d2a2a" : "#2f5a3d" }}>
              {m.drStrength > 0 ? "−" : "+"}{(Math.abs(m.drStrength) * 100).toFixed(0)}%
            </strong>.
          </div>
        </div>
      </div>
    </div>
  );
}

function CurveStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="mb-3 pb-3 border-b border-[#f0ebe0] last:border-0 last:pb-0 last:mb-0">
      <div className="font-mono text-[10px] uppercase tracking-widest text-[#807a70]">{label}</div>
      <div className="font-mono text-lg">{value}</div>
      {hint && <div className="text-xs text-[#4a463f] italic">{hint}</div>}
    </div>
  );
}

function SeasonalityTab({ models }: { models: Record<string, ChannelModel> }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <div className="pt-8">
      <SectionHead num="V." title="Day-of-week seasonality" sub="Heatmap · index relative to channel median" />
      <div className="border border-[#e6dfcf] rounded p-4 bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#1a1815]">
              <th className="text-left p-2 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">Channel</th>
              {days.map((d) => (
                <th key={d} className="text-center p-2 font-mono text-[10px] uppercase tracking-widest text-[#807a70]">{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CHANNELS.map((ch) => (
              <tr key={ch}>
                <td className="p-2 font-medium">{ch}</td>
                {days.map((d) => {
                  const v = models[ch].dowIndex[d];
                  let bg = "#f0e7d0", text = "#1a1815";
                  if (v >= 1.1) { bg = "#b8893d"; text = "#fff"; }
                  else if (v >= 1.0) { bg = "#e0c890"; }
                  else if (v >= 0.9) { bg = "#f0e7d0"; }
                  else if (v >= 0.8) { bg = "#e8d4cc"; }
                  else { bg = "#d8a89c"; }
                  return (
                    <td key={d} className="p-0 text-center">
                      <div className="py-3 font-mono text-sm" style={{ background: bg, color: text }}>{v.toFixed(2)}</div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OptimizerTab({ models, optimal }: { models: Record<string, ChannelModel>; optimal: AllocationResult }) {
  const [strategy, setStrategy] = useState("optimized");
  const [allocation, setAllocation] = useState<Record<string, number>>(() => ({ ...optimal.allocation }));

  useEffect(() => {
    if (strategy === "optimized") setAllocation({ ...optimal.allocation });
    else if (strategy === "equal") {
      const eq: Record<string, number> = {};
      CHANNELS.forEach((ch) => { eq[ch] = MONTHLY_BUDGET / CHANNELS.length; });
      setAllocation(eq);
    } else if (strategy === "roas-weighted") {
      const tot = CHANNELS.reduce((a, ch) => a + (models[ch]?.weightedRoas || 0), 0);
      const w: Record<string, number> = {};
      CHANNELS.forEach((ch) => { w[ch] = (models[ch].weightedRoas / tot) * MONTHLY_BUDGET; });
      setAllocation(w);
    } else if (strategy === "historical") {
      const tot = CHANNELS.reduce((a, ch) => a + models[ch].totalSpend, 0);
      const h: Record<string, number> = {};
      CHANNELS.forEach((ch) => { h[ch] = (models[ch].totalSpend / tot) * MONTHLY_BUDGET; });
      setAllocation(h);
    }
  }, [strategy, optimal, models]);

  const projection = useMemo(() => projectAllocation(models, allocation), [models, allocation]);
  const totalSpend = useMemo(() => Object.values(allocation).reduce((a, b) => a + b, 0), [allocation]);
  const blendedRoas = totalSpend ? projection.totalRevenue / totalSpend : 0;

  const baselineRev = useMemo(() => {
    const tot = CHANNELS.reduce((a, ch) => a + models[ch].totalSpend, 0);
    const h: Record<string, number> = {};
    CHANNELS.forEach((ch) => { h[ch] = (models[ch].totalSpend / tot) * MONTHLY_BUDGET; });
    return projectAllocation(models, h).totalRevenue;
  }, [models]);

  const handleSlider = (ch: string, v: string) => {
    setStrategy("custom");
    const newVal = Number(v);
    const others = Object.entries(allocation).filter(([k]) => k !== ch);
    const remaining = MONTHLY_BUDGET - newVal;
    const sumOthers = others.reduce((a, [, x]) => a + x, 0);
    const next: Record<string, number> = { [ch]: newVal };
    others.forEach(([k, x]) => {
      next[k] = sumOthers > 0 ? (x / sumOthers) * remaining : remaining / others.length;
    });
    setAllocation(next);
  };

  const uplift = projection.totalRevenue - baselineRev;
  const upliftPct = baselineRev > 0 ? uplift / baselineRev : 0;

  const strategies: { id: string; label: string }[] = [
    { id: "optimized", label: "★ Model-Optimized" },
    { id: "historical", label: "Historical Pacing" },
    { id: "roas-weighted", label: "ROAS-Weighted" },
    { id: "equal", label: "Equal Split" },
    { id: "custom", label: "Custom" },
  ];

  return (
    <div className="pt-8">
      <SectionHead num="VI." title="The allocation tool" sub="Drag any slider · others rebalance proportionally" />
      <div className="flex gap-2 flex-wrap mb-6">
        {strategies.map((s) => (
          <button
            key={s.id}
            onClick={() => setStrategy(s.id)}
            className={`px-3 py-1.5 text-xs border ${strategy === s.id ? "bg-[#1a1815] text-white border-[#1a1815]" : "border-[#e6dfcf] text-[#4a463f]"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[1fr_320px] gap-6">
        <div className="space-y-3">
          {CHANNELS.map((ch) => {
            const val = allocation[ch] || 0;
            const pct = (val / MONTHLY_BUDGET) * 100;
            const proj = projection.perChannel[ch];
            return (
              <div key={ch} className="border border-[#e6dfcf] rounded p-4 bg-white">
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-2 font-medium">
                    <span className="inline-block w-2 h-2 rounded-full" style={{ background: CHANNEL_COLORS[ch] }} />
                    {ch}
                  </div>
                  <span className="font-mono text-sm">{fmtINR(val)}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={MONTHLY_BUDGET * 0.4}
                  step="10000"
                  value={val}
                  onChange={(e) => handleSlider(ch, e.target.value)}
                  className="w-full accent-[#b8893d]"
                />
                <div className="flex justify-between text-xs text-[#807a70] font-mono mt-1">
                  <span>{pct.toFixed(1)}% of budget</span>
                  <span>Proj. ROAS: {proj ? fmtRoas(proj.projectedRoas) : "—"}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="lg:sticky lg:top-20 self-start bg-[#1a1815] text-[#f5f0e6] p-6 rounded">
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787]">Projected Monthly Revenue</div>
          <div className="text-3xl font-serif">{fmtINR(projection.totalRevenue)}</div>
          <div className={`text-sm mt-2 ${uplift >= 0 ? "text-[#7fb88a]" : "text-[#d8a89c]"}`}>
            {uplift >= 0 ? "▲" : "▼"} {fmtINR(Math.abs(uplift))} ({(upliftPct * 100).toFixed(1)}%) vs historical
          </div>
          <hr className="my-4 border-[#3a3530]" />
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787]">Total Spend</div>
          <div className="text-2xl font-serif">{fmtINR(totalSpend)}</div>
          <hr className="my-4 border-[#3a3530]" />
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#c9b787]">Blended ROAS</div>
          <div className="text-2xl font-serif">{blendedRoas.toFixed(2)}×</div>
        </div>
      </div>
    </div>
  );
}

function Footer({ data }: { data: DailyRow[] }) {
  return (
    <footer className="border-t border-[#1a1815] mt-12">
      <div className="max-w-[1280px] mx-auto px-6 py-6 flex flex-wrap justify-between gap-3 text-[11px] font-mono uppercase tracking-widest text-[#807a70]">
        <span>Mix · Allocation Intelligence</span>
        <span>{data.length.toLocaleString("en-IN")} obs</span>
        <span>Built for the Mosaic Fellowship</span>
      </div>
    </footer>
  );
}
