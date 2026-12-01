import "./charts.css";
import { AtlasCharts } from "@/components/atlas-charts";
import { overview } from "@/services/wp1-dashboard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Charts · India Agrivoltaics Alliance Field Atlas",
  description: "Record coverage charts for the Field Atlas source datasets.",
};

export default async function ChartsPage() {
  try {
    const summary = await overview({});
    const datasets = (summary.datasets || []).map((d) => ({
      key: d.key,
      title: d.title,
      records: d.records,
      mapped_records: d.mapped_records,
    }));

    if (!datasets.length) {
      return (
        <main className="charts-page">
          <header>
            <p>Field Atlas</p>
            <h1>Source coverage charts</h1>
          </header>
          <p className="charts-empty">No dataset summary is available yet.</p>
        </main>
      );
    }

    return (
      <main className="charts-page">
        <header>
          <p>Field Atlas · shadcn/ui charts</p>
          <h1>Source coverage charts</h1>
          <span>
            Live totals from the imported CSVs. Bars animate with Recharts;
            mapped share is shown as a coverage ring.
          </span>
        </header>
        <AtlasCharts
          summary={{
            total: summary.total,
            mapped: summary.mapped,
            datasets,
            counts: summary.counts,
          }}
        />
      </main>
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The chart summary did not load.";
    return (
      <main className="charts-page">
        <header>
          <p>Field Atlas</p>
          <h1>Source coverage charts</h1>
        </header>
        <p className="charts-error" role="alert">
          {message}
        </p>
      </main>
    );
  }
}
