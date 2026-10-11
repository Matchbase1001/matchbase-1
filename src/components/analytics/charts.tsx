"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { fontSize: 11, fill: "var(--color-muted-foreground)" };
const tooltipStyle = { background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12, color: "var(--color-foreground)" };

function shortDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en", { day: "numeric", month: "short" });
}

export function VolumeChart({ data }: { data: { date: string; applications: number; meets: number; missing: number }[] }) {
  return (
    <div className="h-64" role="img" aria-label={`Applications over time: ${data.reduce((s, d) => s + d.applications, 0)} in total.`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={shortDate} tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={(l) => shortDate(String(l))} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area isAnimationActive={false} type="monotone" dataKey="applications" name="Applications" stroke="var(--color-primary)" fill="var(--color-primary)" fillOpacity={0.12} strokeWidth={2} />
          <Area
            isAnimationActive={false}
            type="monotone"
            dataKey="meets"
            name="Meet essentials"
            stroke="var(--color-intelligence)"
            fill="var(--color-intelligence)"
            fillOpacity={0.12}
            strokeWidth={2}
          />
          <Area isAnimationActive={false} type="monotone" dataKey="missing" name="Missing information" stroke="var(--color-warning-fg)" fill="transparent" strokeDasharray="4 3" strokeWidth={1.5} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SourceChart({ data }: { data: { source: string; applications: number; meets: number }[] }) {
  return (
    <div style={{ height: Math.max(160, data.length * 34 + 40) }} role="img" aria-label={`Applications by source. Largest: ${data[0]?.source ?? "none"}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, left: 8, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke="var(--color-border)" horizontal={false} />
          <XAxis type="number" tick={axis} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="source" tick={axis} tickLine={false} axisLine={false} width={96} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--color-neutral-bg)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar isAnimationActive={false} dataKey="applications" name="Applications" fill="var(--color-primary)" radius={[0, 4, 4, 0]} barSize={10} />
          <Bar isAnimationActive={false} dataKey="meets" name="Meet essentials" fill="var(--color-intelligence)" radius={[0, 4, 4, 0]} barSize={10} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FunnelChart({ data }: { data: { stage: string; count: number; conversion: number | null }[] }) {
  return (
    <div className="h-64" role="img" aria-label={`Pipeline funnel: ${data.map((d) => `${d.stage} ${d.count}`).join(", ")}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="stage" tick={axis} tickLine={false} axisLine={false} interval={0} />
          <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} scale="sqrt" />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "var(--color-neutral-bg)" }}
            formatter={(v, _n, item) => [`${v}${item.payload.conversion !== null ? ` (${Math.round(item.payload.conversion * 100)}% of previous)` : ""}`, "Reached"]}
          />
          <Bar isAnimationActive={false} dataKey="count" fill="var(--color-navy)" radius={[4, 4, 0, 0]} barSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
