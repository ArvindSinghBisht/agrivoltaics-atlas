import rawSnapshot from "../../data/wp1-snapshot.json";
import { ApiError } from "@/lib/http";

type Raw = Record<string, string>;
type Dataset = {
  key: string;
  title: string;
  filename: string;
  theme: string;
  unit: string | null;
  note: string;
  fields: string[];
  sha256: string;
  imported_at: string;
};
type RecordRow = {
  id: string;
  dataset_key: string;
  source_row: number;
  name: string;
  state: string | null;
  district: string | null;
  year: string | null;
  latitude: number | null;
  longitude: number | null;
  raw: Raw;
  quality_notes: string[];
};
type Filters = {
  dataset?: string;
  state?: string;
  district?: string;
  year?: string;
  q?: string;
  crop?: string;
  season?: string;
  unit?: string;
  limit?: number;
  offset?: number;
};

const snapshot = rawSnapshot as { datasets: Dataset[]; records: RecordRow[] };
const byKey = new Map(snapshot.datasets.map((dataset) => [dataset.key, dataset]));

function present(value: string | undefined) {
  return value ? value : undefined;
}
function matches(row: RecordRow, filters: Filters, skip: (keyof Filters)[] = []) {
  const ignore = new Set(skip);
  if (!ignore.has("dataset") && present(filters.dataset) && row.dataset_key !== filters.dataset)
    return false;
  if (!ignore.has("state") && present(filters.state) && row.state !== filters.state)
    return false;
  if (!ignore.has("district") && present(filters.district) && row.district !== filters.district)
    return false;
  if (!ignore.has("year") && present(filters.year) && row.year !== filters.year)
    return false;
  if (!ignore.has("crop") && present(filters.crop) && row.raw.crop_name !== filters.crop)
    return false;
  if (!ignore.has("season") && present(filters.season) && row.raw.season_name !== filters.season)
    return false;
  if (!ignore.has("unit") && present(filters.unit) && row.raw.unit_name !== filters.unit)
    return false;
  if (!ignore.has("q") && present(filters.q)) {
    const needle = filters.q!.toLowerCase();
    if (!Object.values(row.raw).join(" ").toLowerCase().includes(needle)) return false;
  }
  return true;
}
function enrich(row: RecordRow) {
  const dataset = byKey.get(row.dataset_key);
  return {
    ...row,
    dataset_title: dataset?.title ?? row.dataset_key,
    filename: dataset?.filename ?? "",
    unit: dataset?.unit ?? null,
    dataset_note: dataset?.note ?? "",
    imported_at: dataset?.imported_at ?? null,
  };
}
function filtered(filters: Filters, skip: (keyof Filters)[] = []) {
  return snapshot.records.filter((row) => matches(row, filters, skip));
}
function distinct(values: (string | null)[]) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}
export function snapshotOverview(filters: Filters) {
  const rows = filtered(filters);
  const counts = [...new Set(rows.map((row) => row.dataset_key))]
    .sort()
    .map((key) => {
      const mine = rows.filter((row) => row.dataset_key === key);
      return {
        dataset_key: key,
        records: mine.length,
        mapped: mine.filter((row) => row.latitude !== null).length,
      };
    });
  const facetRows = filtered(filters, ["q", "state", "district", "year"]);
  const districtRows = filtered(filters, ["q", "district", "year"]);
  const yearRows = filtered(filters, ["q", "year"]);
  const datasets = snapshot.datasets
    .map((dataset) => {
      const mine = snapshot.records.filter((row) => row.dataset_key === dataset.key);
      const periods = mine.map((row) => row.year).filter((year): year is string => Boolean(year)).sort();
      return {
        ...dataset,
        row_count: mine.length,
        records: mine.length,
        mapped_records: mine.filter((row) => row.latitude !== null).length,
        states: new Set(mine.map((row) => row.state).filter(Boolean)).size,
        districts: new Set(mine.map((row) => row.district).filter(Boolean)).size,
        first_period: periods[0] ?? null,
        last_period: periods.at(-1) ?? null,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
  return {
    datasets,
    facets: {
      states: distinct(facetRows.map((row) => row.state)),
      districts: distinct(districtRows.map((row) => row.district)),
      years: distinct(yearRows.map((row) => row.year)).reverse(),
      crops: distinct(yearRows.map((row) => row.raw.crop_name ?? null)),
      seasons: distinct(yearRows.map((row) => row.raw.season_name ?? null)),
      units: distinct(yearRows.map((row) => row.raw.unit_name ?? null)),
    },
    counts,
    total: counts.reduce((sum, row) => sum + row.records, 0),
    mapped: counts.reduce((sum, row) => sum + row.mapped, 0),
    source: "User-supplied CSV upload",
    reviewStatus:
      "Imported source records; not an IAA approval or publication decision.",
    gaps: [
      "No feeder, substation, weather, soil temperature, crop-yield response or policy/document source was included in this upload.",
      "National food-grain estimates are not district statistics.",
      "Nearby results use straight-line distance only where coordinates are supplied.",
    ],
  };
}
export function snapshotRecords(filters: Filters & { limit: number; offset: number }) {
  const rows = filtered(filters).sort(
    (a, b) => a.dataset_key.localeCompare(b.dataset_key) || a.source_row - b.source_row,
  );
  return {
    items: rows.slice(filters.offset, filters.offset + filters.limit).map(enrich),
    total: rows.length,
    limit: filters.limit,
    offset: filters.offset,
  };
}
export function snapshotDetail(id: string) {
  const row = snapshot.records.find((item) => item.id === id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "Record not found");
  return enrich(row);
}
export function snapshotFeatures(filters: Filters) {
  const rows = filtered(filters)
    .filter((row) => row.latitude !== null && row.longitude !== null)
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    type: "FeatureCollection" as const,
    truncated: rows.length > 10000,
    features: rows.slice(0, 10000).map((row) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [row.longitude, row.latitude] },
      properties: {
        id: row.id,
        dataset_key: row.dataset_key,
        name: row.name,
        state: row.state,
        district: row.district,
        latitude: row.latitude,
        longitude: row.longitude,
        quality_notes: row.quality_notes,
        location_accuracy: row.raw.location_accuracy || null,
      },
    })),
  };
}
export function snapshotNearby(lat: number, lng: number, radius: number) {
  const items = snapshot.records
    .filter((row) => row.latitude !== null && row.longitude !== null)
    .map((row) => {
      const dLat = ((row.latitude! - lat) * Math.PI) / 180;
      const dLng = ((row.longitude! - lng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat * Math.PI) / 180) *
          Math.cos((row.latitude! * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      return {
        id: row.id,
        name: row.name,
        dataset_key: row.dataset_key,
        state: row.state,
        district: row.district,
        latitude: row.latitude,
        longitude: row.longitude,
        location_accuracy: row.raw.location_accuracy || null,
        distance_km: 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a))),
      };
    })
    .filter((row) => row.distance_km <= radius)
    .sort((a, b) => a.distance_km - b.distance_km || a.id.localeCompare(b.id))
    .slice(0, 100);
  return items;
}
export function snapshotProfile(filters: Filters & { limit: number; offset: number }) {
  return {
    counts: snapshotOverview(filters).counts,
    records: snapshotRecords(filters),
  };
}
