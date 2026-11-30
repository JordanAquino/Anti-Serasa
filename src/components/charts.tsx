"use client";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Paleta categórica validada (ordem fixa): azul, laranja, aqua, violeta
const C = { s1: "#257de0", s2: "#f47230", s3: "#00b894", s4: "#6a4ce2", grid: "#e2e8f0", text: "#64748b" };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlShort = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(Math.round(v)));
const axis = { tick: { fill: C.text, fontSize: 12 }, axisLine: false, tickLine: false } as const;
const tooltipStyle = { contentStyle: { borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12 }, formatter: (v: unknown) => brl(Number(v)) } as const;

export function HistoryChart({ data }: { data: { label: string; receitas: number; despesas: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={brlShort} width={44} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "#f1f5f9" }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: "#475569" }}>{v}</span>} />
        <Bar dataKey="receitas" name="Receitas" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="despesas" name="Despesas" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CategoryChart({ data }: { data: { name: string; gasto: number; limite: number | null }[] }) {
  const h = Math.max(160, data.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={C.grid} />
        <XAxis type="number" {...axis} tickFormatter={brlShort} />
        <YAxis type="category" dataKey="name" {...axis} width={150} interval={0} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ fill: "#f1f5f9" }}
          formatter={(v: unknown, _n, item) => {
            const lim = (item?.payload as { limite: number | null })?.limite;
            return [`${brl(Number(v))}${lim ? ` de ${brl(lim)}` : ""}`, "Gasto"];
          }}
        />
        <Bar dataKey="gasto" name="Gasto no mês" fill={C.s4} radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ProjectionChart({ data }: { data: { label: string; fixos: number; parcelas: number; variavel: number; renda: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={brlShort} width={44} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "#f1f5f9" }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: "#475569" }}>{v}</span>} />
        <Bar dataKey="fixos" name="Fixos" stackId="d" fill={C.s1} maxBarSize={32} stroke="#fff" strokeWidth={1} />
        <Bar dataKey="parcelas" name="Parcelas" stackId="d" fill={C.s2} maxBarSize={32} stroke="#fff" strokeWidth={1} />
        <Bar dataKey="variavel" name="Variável (média)" stackId="d" fill={C.s3} radius={[4, 4, 0, 0]} maxBarSize={32} stroke="#fff" strokeWidth={1} />
        <Line dataKey="renda" name="Renda" stroke={C.s4} strokeWidth={2} dot={{ r: 4 }} type="monotone" />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function CumulativeChart({ data }: { data: { label: string; acumulado: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={brlShort} width={44} />
        <ReferenceLine y={0} stroke="#94a3b8" />
        <Tooltip {...tooltipStyle} />
        <Line dataKey="acumulado" name="Saldo acumulado" stroke={C.s1} strokeWidth={2} dot={{ r: 4 }} type="monotone" />
      </LineChart>
    </ResponsiveContainer>
  );
}
