"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";

type DatasetRow = {
  key: string;
  title: string;
  records: number;
  mapped_records: number;
};

type Summary = {
  total: number;
  mapped: number;
  datasets: DatasetRow[];
  counts?: Array<{ dataset_key: string; records: number; mapped: number }>;
};

const COLOR_MAPPED = "#0a8f7a";
const COLOR_RECORDS = "#1d6fb8";
const COLOR_UNMAPPED = "#b7791f";

function shortName(title: string) {
  return title
    .replace("Farmer producer organisations", "FPOs")
    .replace("Agricultural markets / mandis", "Mandis")
    .replace("Typology — source label for road lengths", "Irrigation typology")
    .replace("Food-grain production", "Food grains")
    .replace("Cold-chain projects", "Cold chain")
    .replace("Agrivoltaic sites", "Agrivoltaics")
    .replace("Egg production", "Eggs");
}

function usePlotSize(minHeight = 260) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ width: 480, height: minHeight });
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width) || 480);
      const height = Math.max(minHeight, Math.floor(rect.height) || minHeight);
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    update();
    const frame = requestAnimationFrame(update);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [minHeight]);
  return { ref, size };
}

export function AtlasCharts({ summary }: { summary: Summary }) {
  const rows = (summary.datasets || [])
    .slice()
    .sort((a, b) => b.records - a.records)
    .map((d) => ({
      key: d.key,
      name: shortName(d.title),
      records: d.records,
      mapped: d.mapped_records,
    }));

  const coverage = [
    { name: "On the map", value: summary.mapped, fill: COLOR_MAPPED },
    {
      name: "No coordinates",
      value: Math.max(0, summary.total - summary.mapped),
      fill: COLOR_UNMAPPED,
    },
  ];

  const barConfig: ChartConfig = {
    records: { label: "All records", color: COLOR_RECORDS },
    mapped: { label: "Mapped", color: COLOR_MAPPED },
  };

  const pieConfig: ChartConfig = {
    mapped: { label: "On the map", color: COLOR_MAPPED },
    unmapped: { label: "No coordinates", color: COLOR_UNMAPPED },
  };

  const piePlot = usePlotSize(260);
  const barPlot = usePlotSize(340);

  return (
    <div className="atlas-charts-grid">
      <article className="atlas-chart-card">
        <header>
          <p>Coverage</p>
          <h2>{summary.total.toLocaleString("en-IN")} source records</h2>
          <span>
            {summary.mapped.toLocaleString("en-IN")} with coordinates ·{" "}
            {Math.max(0, summary.total - summary.mapped).toLocaleString("en-IN")} without
          </span>
        </header>
        <div ref={piePlot.ref} className="atlas-chart-plot">
          <ChartContainer config={pieConfig} className="atlas-chart-plot-inner">
            <PieChart width={piePlot.size.width} height={piePlot.size.height}>
              <Pie
                data={coverage}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="46%"
                innerRadius={56}
                outerRadius={84}
                paddingAngle={2}
                isAnimationActive={false}
              >
                {coverage.map((item) => (
                  <Cell key={item.name} fill={item.fill} />
                ))}
              </Pie>
              <Tooltip formatter={(value: number) => Number(value).toLocaleString("en-IN")} />
              <Legend verticalAlign="bottom" height={36} />
            </PieChart>
          </ChartContainer>
        </div>
      </article>

      <article className="atlas-chart-card atlas-chart-card-wide">
        <header>
          <p>By dataset</p>
          <h2>Records and map coverage</h2>
          <span>Built with the shadcn/ui chart pattern on Recharts.</span>
        </header>
        <div ref={barPlot.ref} className="atlas-chart-plot tall">
          <ChartContainer config={barConfig} className="atlas-chart-plot-inner">
            <BarChart
              width={barPlot.size.width}
              height={barPlot.size.height}
              data={rows}
              margin={{ left: 8, right: 12, top: 12, bottom: 8 }}
            >
              <CartesianGrid vertical={false} stroke="#d7e0da" />
              <XAxis
                dataKey="name"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval={0}
                tick={{ fontSize: 11, fill: "#5b6b61" }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={48}
                tick={{ fontSize: 11, fill: "#5b6b61" }}
              />
              <Tooltip formatter={(value: number) => Number(value).toLocaleString("en-IN")} />
              <Legend verticalAlign="top" height={28} />
              <Bar
                dataKey="records"
                name="All records"
                fill={COLOR_RECORDS}
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="mapped"
                name="Mapped"
                fill={COLOR_MAPPED}
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        </div>
      </article>
    </div>
  );
}
