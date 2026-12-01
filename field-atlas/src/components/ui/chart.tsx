"use client";

import * as React from "react";
import * as RechartsPrimitive from "recharts";

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode;
    color?: string;
  }
>;

const ChartContext = React.createContext<{ config: ChartConfig } | null>(null);

function useChart() {
  const context = React.useContext(ChartContext);
  if (!context) throw new Error("useChart must be used within a <ChartContainer />");
  return context;
}

export function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ReactNode;
}) {
  const uniqueId = React.useId();
  const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`;
  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-chart={chartId}
        className={["atlas-chart", className].filter(Boolean).join(" ")}
        style={
          {
            ...Object.fromEntries(
              Object.entries(config).map(([key, item], index) => [
                `--color-${key}`,
                item.color || `var(--chart-${(index % 5) + 1})`,
              ]),
            ),
          } as React.CSSProperties
        }
        {...props}
      >
        {children}
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = RechartsPrimitive.Tooltip;

export function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string; dataKey?: string }>;
  label?: string;
}) {
  const { config } = useChart();
  if (!active || !payload?.length) return null;
  return (
    <div className="atlas-chart-tooltip">
      {label ? <div className="atlas-chart-tooltip-label">{label}</div> : null}
      <div className="atlas-chart-tooltip-rows">
        {payload.map((item) => {
          const key = String(item.dataKey || item.name || "value");
          const conf = config[key];
          return (
            <div key={key} className="atlas-chart-tooltip-row">
              <span
                className="atlas-chart-swatch"
                style={{ background: item.color || conf?.color || "var(--chart-1)" }}
              />
              <span>{conf?.label || item.name || key}</span>
              <strong>{Number(item.value || 0).toLocaleString("en-IN")}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const ChartLegend = RechartsPrimitive.Legend;

export function ChartLegendContent({
  payload,
}: {
  payload?: Array<{ value?: string; color?: string; dataKey?: string }>;
}) {
  const { config } = useChart();
  if (!payload?.length) return null;
  return (
    <div className="atlas-chart-legend">
      {payload.map((item) => {
        const key = String(item.dataKey || item.value || "");
        return (
          <div key={key} className="atlas-chart-legend-item">
            <span className="atlas-chart-swatch" style={{ background: item.color }} />
            <span>{config[key]?.label || item.value}</span>
          </div>
        );
      })}
    </div>
  );
}
