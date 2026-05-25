// Marketing Mix Optimizer — strategic, scalability-aware engine
// Power-law fit per channel + saturation adjustment past historical p75
// + role-based min/max share caps + equal-marginal gradient ascent.

export interface DailyRow {
  date: string;
  day_of_week: string;
  channel: string;
  spend: number;
  revenue: number;
  roas: number;
  impressions: number;
  clicks: number;
  conversions: number;
  new_customers: number;
  ctr: number;
  cpc: number;
  cpa: number;
  aov: number;
}

export const CHANNELS = [
  "Meta Ads", "Google Search", "Google Display", "YouTube", "Instagram Reels",
  "Email", "SMS", "Influencer", "Affiliate", "Organic Social",
];

export const MONTHLY_BUDGET = 5_000_000; // ₹50 lakh
const DAYS_IN_MONTH = 30;

export type Role = "acquisition" | "retention" | "brand";

export const CHANNEL_STRATEGY: Record<string, { role: Role; minPct: number; maxPct: number; saturationFactor: number }> = {
  "Meta Ads":        { role: "acquisition", minPct: 0.10, maxPct: 0.22, saturationFactor: 0.10 },
  "Google Search":   { role: "acquisition", minPct: 0.12, maxPct: 0.22, saturationFactor: 0.08 },
  "Google Display":  { role: "brand",       minPct: 0.03, maxPct: 0.08, saturationFactor: 0.20 },
  "YouTube":         { role: "acquisition", minPct: 0.08, maxPct: 0.18, saturationFactor: 0.10 },
  "Instagram Reels": { role: "acquisition", minPct: 0.07, maxPct: 0.16, saturationFactor: 0.12 },
  "Email":           { role: "retention",   minPct: 0.04, maxPct: 0.08, saturationFactor: 0.35 },
  "SMS":             { role: "retention",   minPct: 0.02, maxPct: 0.05, saturationFactor: 0.40 },
  "Influencer":      { role: "acquisition", minPct: 0.08, maxPct: 0.18, saturationFactor: 0.15 },
  "Affiliate":       { role: "retention",   minPct: 0.05, maxPct: 0.12, saturationFactor: 0.30 },
  "Organic Social":  { role: "brand",       minPct: 0.05, maxPct: 0.12, saturationFactor: 0.25 },
};

export const ROLE_LABEL: Record<Role, string> = {
  acquisition: "Scalable Acquisition",
  retention: "Retention / Performance",
  brand: "Brand / Long-Term",
};

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (a: number[], q: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return s[base + 1] !== undefined ? s[base] + rest * (s[base + 1] - s[base]) : s[base];
};
const stdev = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / (a.length - 1));
};

export interface ChannelModel {
  n: number;
  totalSpend: number;
  totalRevenue: number;
  totalNewCustomers: number;
  weightedRoas: number;
  blendedCpa: number;
  spendQuartiles: { q1: number; median: number; q3: number; min: number; max: number };
  model: { a: number; b: number; r2: number; n: number };
  lowSpendRoas: number;
  highSpendRoas: number;
  drStrength: number;
  dowIndex: Record<string, number>;
  recentRoas: number;
  priorRoas: number;
  trend: number;
}

const logLogRegression = (rows: DailyRow[]) => {
  const valid = rows.filter((r) => r.spend > 0 && r.revenue > 0);
  if (valid.length < 5) return { a: 1, b: 1, r2: 0, n: valid.length };
  const xs = valid.map((r) => Math.log(r.spend));
  const ys = valid.map((r) => Math.log(r.revenue));
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const b = sxx ? sxy / sxx : 1;
  const logA = my - b * mx;
  const a = Math.exp(logA);
  const ssRes = sum(xs.map((x, i) => (ys[i] - (logA + b * x)) ** 2));
  const r2 = syy ? 1 - ssRes / syy : 0;
  return { a, b, r2, n: valid.length };
};

const dowIndexFn = (rows: DailyRow[]) => {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const overall = median(rows.map((r) => r.roas));
  const out: Record<string, number> = {};
  for (const d of days) {
    const dr = rows.filter((r) => r.day_of_week === d);
    const dm = median(dr.map((r) => r.roas));
    out[d] = overall > 0 ? dm / overall : 1;
  }
  return out;
};

export const analyzeChannel = (rows: DailyRow[]): ChannelModel | null => {
  if (!rows.length) return null;
  const totalSpend = sum(rows.map((r) => r.spend));
  const totalRevenue = sum(rows.map((r) => r.revenue));
  const totalNewCustomers = sum(rows.map((r) => r.new_customers));
  const weightedRoas = totalSpend ? totalRevenue / totalSpend : 0;
  const blendedCpa = totalNewCustomers ? totalSpend / totalNewCustomers : 0;
  const spends = rows.map((r) => r.spend);
  const spendQuartiles = {
    q1: quantile(spends, 0.25),
    median: median(spends),
    q3: quantile(spends, 0.75),
    min: Math.min(...spends),
    max: Math.max(...spends),
  };
  const model = logLogRegression(rows);
  const sorted = [...rows].sort((a, b) => a.spend - b.spend);
  const lo = sorted.slice(0, Math.floor(sorted.length / 3));
  const hi = sorted.slice(-Math.floor(sorted.length / 3));
  const lowSpendRoas = lo.length ? sum(lo.map((r) => r.revenue)) / sum(lo.map((r) => r.spend)) : 0;
  const highSpendRoas = hi.length ? sum(hi.map((r) => r.revenue)) / sum(hi.map((r) => r.spend)) : 0;
  const drStrength = lowSpendRoas > 0 ? (lowSpendRoas - highSpendRoas) / lowSpendRoas : 0;
  const dated = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const recent = dated.slice(-60);
  const prior = dated.slice(0, -60);
  const recentRoas = recent.length ? sum(recent.map((r) => r.revenue)) / sum(recent.map((r) => r.spend)) : 0;
  const priorRoas = prior.length ? sum(prior.map((r) => r.revenue)) / sum(prior.map((r) => r.spend)) : recentRoas;
  const trend = priorRoas > 0 ? (recentRoas - priorRoas) / priorRoas : 0;
  return {
    n: rows.length, totalSpend, totalRevenue, totalNewCustomers,
    weightedRoas, blendedCpa, spendQuartiles, model,
    lowSpendRoas, highSpendRoas, drStrength,
    dowIndex: dowIndexFn(rows), recentRoas, priorRoas, trend,
  };
};

export const buildModels = (data: DailyRow[]): Record<string, ChannelModel> => {
  const out: Record<string, ChannelModel> = {};
  for (const ch of CHANNELS) {
    const rows = data.filter((r) => r.channel === ch);
    const m = analyzeChannel(rows);
    if (m) out[ch] = m;
  }
  return out;
};

const effectiveB = (b: number, satFactor: number, spend: number, p75: number) => {
  if (spend <= p75 || p75 <= 0) return b;
  const ratio = Math.min(spend / p75, 4);
  const t = (ratio - 1) / 3;
  return b * (1 - satFactor * t);
};

const projectRevenueSat = (a: number, b: number, satFactor: number, spend: number, p75: number) => {
  if (spend <= 0) return 0;
  const bEff = effectiveB(b, satFactor, spend, p75);
  return a * Math.pow(spend, bEff);
};

const marginalSat = (a: number, b: number, satFactor: number, spend: number, p75: number) => {
  if (spend <= 0) return Infinity;
  const bEff = effectiveB(b, satFactor, spend, p75);
  return a * bEff * Math.pow(spend, bEff - 1);
};

export interface AllocationResult {
  allocation: Record<string, number>;
  perChannel: Record<string, { monthlySpend: number; monthlyRev: number; projectedRoas: number; pctOfBudget: number; role: Role }>;
  totalRevenue: number;
  blendedRoas: number;
}

export const optimizeAllocation = (models: Record<string, ChannelModel>, budget = MONTHLY_BUDGET): AllocationResult => {
  const dailyBudget = budget / DAYS_IN_MONTH;
  const caps: Record<string, { min: number; max: number; satFactor: number; p75: number; role: Role }> = {};
  for (const ch of CHANNELS) {
    const s = CHANNEL_STRATEGY[ch];
    caps[ch] = {
      min: (budget * s.minPct) / DAYS_IN_MONTH,
      max: (budget * s.maxPct) / DAYS_IN_MONTH,
      satFactor: s.saturationFactor,
      p75: models[ch]?.spendQuartiles?.q3 || 0,
      role: s.role,
    };
  }
  const allocation: Record<string, number> = {};
  let assigned = 0;
  for (const ch of CHANNELS) { allocation[ch] = caps[ch].min; assigned += caps[ch].min; }
  const slack = dailyBudget - assigned;
  const totalRoom = CHANNELS.reduce((a, ch) => a + (caps[ch].max - caps[ch].min), 0);
  if (slack > 0 && totalRoom > 0) {
    for (const ch of CHANNELS) {
      const room = caps[ch].max - caps[ch].min;
      allocation[ch] += slack * (room / totalRoom);
    }
  }
  const STEPS = 1500;
  const stepSize = dailyBudget * 0.003;
  for (let s = 0; s < STEPS; s++) {
    const marginals = CHANNELS.map((ch) => {
      const m = models[ch]?.model;
      if (!m) return { ch, marg: 0 };
      return { ch, marg: marginalSat(m.a, m.b, caps[ch].satFactor, allocation[ch], caps[ch].p75) };
    });
    const sorted = [...marginals].sort((a, b) => b.marg - a.marg);
    let best = null as null | typeof sorted[0];
    let worst = null as null | typeof sorted[0];
    for (const mm of sorted) if (allocation[mm.ch] + stepSize <= caps[mm.ch].max) { best = mm; break; }
    for (let i = sorted.length - 1; i >= 0; i--) if (allocation[sorted[i].ch] - stepSize >= caps[sorted[i].ch].min) { worst = sorted[i]; break; }
    if (!best || !worst || best.ch === worst.ch) break;
    if (best.marg <= worst.marg * 1.0005) break;
    allocation[best.ch] += stepSize;
    allocation[worst.ch] -= stepSize;
  }
  const monthly: Record<string, number> = {};
  for (const ch of CHANNELS) monthly[ch] = allocation[ch] * DAYS_IN_MONTH;
  let totalRev = 0;
  const perChannel: AllocationResult["perChannel"] = {};
  for (const ch of CHANNELS) {
    const m = models[ch]?.model;
    if (!m) continue;
    const dailySpend = allocation[ch];
    const dailyRev = projectRevenueSat(m.a, m.b, caps[ch].satFactor, dailySpend, caps[ch].p75);
    const monthlyRev = dailyRev * DAYS_IN_MONTH;
    perChannel[ch] = {
      monthlySpend: monthly[ch],
      monthlyRev,
      projectedRoas: monthly[ch] ? monthlyRev / monthly[ch] : 0,
      pctOfBudget: (monthly[ch] / budget) * 100,
      role: caps[ch].role,
    };
    totalRev += monthlyRev;
  }
  return { allocation: monthly, perChannel, totalRevenue: totalRev, blendedRoas: totalRev / budget };
};

export const projectAllocation = (models: Record<string, ChannelModel>, monthlyAllocation: Record<string, number>) => {
  let totalRev = 0;
  const perChannel: Record<string, { monthlySpend: number; monthlyRev: number; projectedRoas: number }> = {};
  for (const ch of CHANNELS) {
    const m = models[ch]?.model;
    const s = CHANNEL_STRATEGY[ch];
    const p75 = models[ch]?.spendQuartiles?.q3 || 0;
    const monthlySpend = monthlyAllocation[ch] || 0;
    if (!m) {
      perChannel[ch] = { monthlySpend, monthlyRev: 0, projectedRoas: 0 };
      continue;
    }
    const dailyRev = projectRevenueSat(m.a, m.b, s.saturationFactor, monthlySpend / DAYS_IN_MONTH, p75);
    const monthlyRev = dailyRev * DAYS_IN_MONTH;
    perChannel[ch] = {
      monthlySpend,
      monthlyRev,
      projectedRoas: monthlySpend ? monthlyRev / monthlySpend : 0,
    };
    totalRev += monthlyRev;
  }
  return { perChannel, totalRevenue: totalRev };
};
