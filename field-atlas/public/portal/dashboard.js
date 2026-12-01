import { api, escape as e, label, value } from "./api.js";
const $ = (id) => document.getElementById(id);
const content = $("content"),
  notice = $("notice");
const filters = {
  dataset: "",
  state: "",
  district: "",
  year: "",
  q: "",
  crop: "",
  season: "",
  unit: "",
};
const state = {
  view: "home",
  offset: 0,
  summary: null,
  page: null,
  selected: new Set(),
  hiddenLayers: new Set(),
  request: 0,
  floating: false,
  points: [],
  pin: null,
  fit: true,
  friendly: localStorage.getItem("atlas-layout") !== "original",
  starterDone: localStorage.getItem("atlas-starter") === "done",
  lastRecordId: "",
  explore: {
    q: "",
    active: new Set(),
    reading: "",
    listState: "",
    showAllState: false,
    focus: "",
    task: "",
    generation: 0,
    areaPick: 0,
    stateChoices: [],
    ready: false,
    last: null,
  },
};
const EXPLORE_TASKS = [
  {
    id: "crop",
    label: "Find a site by crop",
    layers: ["agrivoltaics"],
    reading: "agrivoltaics",
  },
  {
    id: "markets",
    label: "See markets and cold chain",
    layers: ["mandis", "cold-chain", "fpos"],
    reading: "mandis",
  },
  {
    id: "production",
    label: "Read production for a place",
    layers: ["food-grains", "egg-production"],
    reading: "food-grains",
  },
];
const colours = [
  "#0e9488",
  "#b98f55",
  "#bd7525",
  "#247cad",
  "#8b705a",
  "#61743b",
  "#697c76",
];
const indiaBounds = L.latLngBounds([6.7, 68.1], [37.15, 97.5]);
const indiaReferenceBounds = indiaBounds;
const map = L.map("map", {
  zoomControl: false,
  attributionControl: false,
  minZoom: 3,
  maxZoom: 18,
  zoomSnap: 0.1,
  zoomDelta: 0.5,
  scrollWheelZoom: true,
  preferCanvas: true,
  worldCopyJump: false,
}).setView([22.8, 79.6], 5);
L.control.zoom({ position: "topright" }).addTo(map);
L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
map.createPane("iaaBase");
map.getPane("iaaBase").style.zIndex = "250";
map.getPane("iaaBase").style.pointerEvents = "none";
function fitIndiaReference() {
  const size = map.getSize();
  if (!size || size.y < 80) return;
  const padTop = 2;
  const padBottom = 2;
  const north = indiaBounds.getNorth();
  const south = indiaBounds.getSouth();
  const center = indiaBounds.getCenter();
  map.fitBounds(indiaBounds, { padding: [0, 0], animate: false, maxZoom: 8 });
  const span = () =>
    map.latLngToContainerPoint([south, center.lng]).y -
    map.latLngToContainerPoint([north, center.lng]).y;
  const available = size.y - padTop - padBottom;
  const current = span();
  if (current > 0) {
    const snap = map.options.zoomSnap;
    map.options.zoomSnap = 0;
    map.setZoom(map.getZoom() + Math.log2(available / current), { animate: false });
    map.options.zoomSnap = snap;
  }
  const northY = map.latLngToContainerPoint([north, center.lng]).y;
  map.panBy([0, northY - padTop], { animate: false });
}
async function loadPortalBasemap() {
  try {
    const [india, indiaStates, indiaDistricts] = await Promise.all([
      fetch("/portal/india-outline.json").then((response) => {
        if (!response.ok) throw new Error("outline");
        return response.json();
      }),
      fetch("/portal/india-states.json").then((response) => {
        if (!response.ok) throw new Error("states");
        return response.json();
      }),
      fetch("/portal/india-districts.json").then((response) => {
        if (!response.ok) throw new Error("districts");
        return response.json();
      }),
    ]);
    const base = { pane: "iaaBase", interactive: false };
    landFill = L.geoJSON(india, {
      ...base,
      style: {
        color: "#8aa394",
        weight: 1.1,
        fillColor: "#d7e6d8",
        fillOpacity: 0.92,
      },
    }).addTo(map);
    L.geoJSON(indiaStates, {
      ...base,
      style: { color: "#8ea0a8", weight: 0.8, opacity: 0.85, fill: false },
      onEachFeature(feature, layer) {
        const key = stateKey(feature.properties?.name || "");
        if (!key || key.startsWith("disputed") || !layer.getBounds) return;
        stateShapes.set(key, { bounds: layer.getBounds(), feature });
      },
    }).addTo(map);
    L.geoJSON(india, {
      ...base,
      style: { color: "#16324a", weight: 2, fill: false },
    }).addTo(map);
    indexDistricts(indiaDistricts);
    if (filters.district) zoomToDistrict(filters.state, filters.district);
    else if (filters.state) zoomToState(filters.state);
    else if (state.fit && !filters.q) fitIndiaReference();
  } catch {
    /* The India outline stays absent if the boundary files do not load. */
  }
}
const markers = L.layerGroup().addTo(map);
let landFill = null;
let satelliteOn = false;
const satelliteTiles = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {
    maxZoom: 19,
  },
);
function setSatellite(on) {
  satelliteOn = on;
  const frame = map.getContainer();
  frame.classList.toggle("satellite", on);
  if (on) {
    satelliteTiles.addTo(map);
    satelliteTiles.bringToBack();
    landFill?.setStyle({ fillOpacity: 0 });
  } else {
    if (map.hasLayer(satelliteTiles)) map.removeLayer(satelliteTiles);
    landFill?.setStyle({ fillOpacity: 0.92 });
  }
  const satellite = $("map-basemap");
  const streets = $("map-streets");
  if (satellite) satellite.setAttribute("aria-pressed", on ? "true" : "false");
  if (streets) streets.setAttribute("aria-pressed", on ? "false" : "true");
}
let selectionMarker = null;
let stateHighlight = null;
const stateShapes = new Map();
const districtShapes = new Map();
const districtByName = new Map();
function stateKey(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z]+/g, " ")
    .replace(/\bislands?\b/g, "")
    .trim()
    .replace(/\s+/g, " ");
}
const STATE_ALIAS = {
  "dadra and nagar haveli": "dadra and nagar haveli and daman and diu",
  "daman and diu": "dadra and nagar haveli and daman and diu",
};
function shapeFor(name) {
  const key = stateKey(name);
  return stateShapes.get(STATE_ALIAS[key] || key) || null;
}
function clearStateHighlight() {
  if (stateHighlight) {
    map.removeLayer(stateHighlight);
    stateHighlight = null;
  }
}
function placeKey(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bdistrict\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
const DISTRICT_ALIAS = {
  ahmedabad: "ahmadabad",
  ananthapur: "anantapur",
  anantpur: "anantapur",
  kadapa: "cuddapah",
  "kadapa ysr": "cuddapah",
  bangalore: "bengaluru",
  "bangalore urban": "bengaluru",
  bombay: "mumbai",
  poona: "pune",
  calcutta: "kolkata",
  trivandrum: "thiruvananthapuram",
  gurugram: "gurgaon",
  prayagraj: "allahabad",
  "s p s nellore": "nellore",
};
function boundsOfGeometry(geometry) {
  let south = 90,
    north = -90,
    west = 180,
    east = -180;
  const walk = (coords) => {
    if (typeof coords[0] === "number") {
      const lng = coords[0];
      const lat = coords[1];
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      return;
    }
    for (const part of coords) walk(part);
  };
  walk(geometry.coordinates);
  return L.latLngBounds([south, west], [north, east]);
}
function indexDistricts(collection) {
  for (const feature of collection.features || []) {
    const sk = stateKey(feature.properties?.state || "");
    const dk = placeKey(feature.properties?.district || "");
    if (!sk || !dk || !feature.geometry) continue;
    const entry = { bounds: boundsOfGeometry(feature.geometry), feature, stateKey: sk };
    districtShapes.set(sk + "|" + dk, entry);
    if (!districtByName.has(dk)) districtByName.set(dk, []);
    districtByName.get(dk).push(entry);
  }
}
function districtShape(stateName, districtName) {
  const dk = DISTRICT_ALIAS[placeKey(districtName)] || placeKey(districtName);
  const sk = stateKey(stateName);
  if (sk && districtShapes.get(sk + "|" + dk)) return districtShapes.get(sk + "|" + dk);
  const named = districtByName.get(dk) || [];
  if (named.length === 1) return named[0];
  if (sk) {
    const inState = named.filter((entry) => entry.stateKey === sk);
    if (inState.length === 1) return inState[0];
    const soft = [];
    for (const [key, entry] of districtShapes) {
      if (!key.startsWith(sk + "|")) continue;
      const label = key.slice(sk.length + 1);
      if (label.includes(dk) || dk.includes(label)) soft.push(entry);
    }
    if (soft.length === 1) return soft[0];
  }
  return null;
}
function paintHighlight(shape) {
  clearStateHighlight();
  if (!shape) return;
  stateHighlight = L.geoJSON(shape.feature, {
    pane: "iaaBase",
    interactive: false,
    style: {
      color: "#0e3b38",
      weight: 2.4,
      fillColor: "#8fe0d3",
      fillOpacity: 0.45,
    },
  }).addTo(map);
}
function showArea(shape, maxZoom) {
  paintHighlight(shape);
  map.stop();
  map.fitBounds(shape.bounds, {
    paddingTopLeft: [36, 72],
    paddingBottomRight: [36, 40],
    maxZoom,
    animate: false,
  });
}
function holdArea(shape) {
  paintHighlight(shape);
  if (!shape || map.getBounds().contains(shape.bounds)) return;
  map.stop();
  map.fitBounds(shape.bounds, {
    paddingTopLeft: [36, 72],
    paddingBottomRight: [36, 40],
    maxZoom: map.getZoom(),
    animate: false,
  });
}
function revealPoint(lat, lng) {
  if (lat == null || lng == null) return;
  const point = L.latLng(lat, lng);
  if (!map.getBounds().contains(point)) map.panTo(point, { animate: false });
}
function zoomToState(name) {
  const shape = shapeFor(name);
  if (!shape) return false;
  showArea(shape, 8);
  return true;
}
function zoomToDistrict(stateName, districtName) {
  const shape = districtShape(stateName, districtName);
  if (!shape) return false;
  holdArea(shape);
  return true;
}
const colour = (key) =>
  colours[
    Math.max(0, state.summary?.datasets.findIndex((d) => d.key === key) ?? 0) %
      colours.length
  ];
const title = () =>
  state.summary?.datasets.find((d) => d.key === filters.dataset)?.title ||
  "All supplied datasets";
const empty = (text) => '<div class="empty">' + e(text) + "</div>";
const heading = (k, h, p) =>
  '<div class="eyebrow">' +
  e(k) +
  "</div><h1>" +
  e(h) +
  '</h1><p class="sub">' +
  e(p) +
  "</p>";
function showError(error) {
  notice.hidden = false;
  notice.textContent = error.message || String(error);
  $("status").textContent = "Backend unavailable — retry Refresh data";
}
function options(id, items, first, selected) {
  $(id).innerHTML =
    '<option value="">' +
    e(first) +
    "</option>" +
    (selected && !items.includes(selected)
      ? '<option selected value="' +
        e(selected) +
        '">' +
        e(selected) +
        " (no matching coverage)</option>"
      : "") +
    items
      .map(
        (x) =>
          "<option " +
          (x === selected ? "selected" : "") +
          ' value="' +
          e(x) +
          '">' +
          e(x) +
          "</option>",
      )
      .join("");
}
function syncFacets() {
  const s = state.summary;
  const prior = filters.dataset;
  $("dataset").innerHTML =
    '<option value="">All datasets</option>' +
    s.datasets
      .map(
        (d) =>
          '<option value="' +
          e(d.key) +
          '">' +
          e(d.title) +
          " (" +
          d.records +
          ")</option>",
      )
      .join("");
  $("dataset").value = prior;
  options("state", s.facets.states, "All areas", filters.state);
  options("district", s.facets.districts, "All locations", filters.district);
  options("year", s.facets.years, "All periods", filters.year);
  options("crop", s.facets.crops, "All crops", filters.crop);
  options("season", s.facets.seasons, "All seasons", filters.season);
  options("unit", s.facets.units, "All units", filters.unit);
}
function clusterCell() {
  const zoom = map.getZoom();
  if (zoom < 5) return 1.8;
  if (zoom < 6) return 0.9;
  if (zoom < 7) return 0.4;
  return 0;
}
function pinColor(key) {
  return (
    {
      agrivoltaics: "#2F6B4F",
      fpos: "#C47B2B",
      mandis: "#3B6EA5",
      "cold-chain": "#4A6B7C",
      "food-grains": "#6B8F3A",
      "egg-production": "#A6843D",
      "irrigation-typology": "#4C7FA6",
    }[key] || colour(key)
  );
}
function pinLabel(key) {
  return (
    {
      agrivoltaics: "Agrivoltaic site",
      fpos: "Farmer producer organisation",
      mandis: "Market / mandi",
      "cold-chain": "Cold chain",
      "food-grains": "Food grains",
      "egg-production": "Egg production",
      "irrigation-typology": "Irrigation",
    }[key] || "Mapped record"
  );
}
function pinImage(key, size) {
  const safe = encodeURIComponent(String(key || "agrivoltaics"));
  return "/portal/icons/" + safe + (size === 48 ? "-48.png" : "-32.png");
}
function pinGlyph(key) {
  return (
    '<img class="pin-glyph-img" src="' +
    pinImage(key, 48) +
    '" alt="" width="18" height="18" />'
  );
}
function pinIcon(key, selected) {
  const size = selected ? 36 : 28;
  return L.divIcon({
    className:
      "atlas-pin-wrap kind-" +
      String(key || "record").replace(/[^a-z0-9-]/gi, "") +
      (selected ? " is-selected" : ""),
    html:
      '<button type="button" class="atlas-pin" style="--pin:' +
      pinColor(key) +
      '" title="' +
      e(pinLabel(key)) +
      '" aria-label="' +
      e(pinLabel(key)) +
      '"><img src="' +
      pinImage(key, 32) +
      '" alt="" width="' +
      size +
      '" height="' +
      size +
      '" /><span class="atlas-pin-pulse" aria-hidden="true"></span></button>',
    iconSize: [size + 8, size + 8],
    iconAnchor: [(size + 8) / 2, (size + 8) / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}
function pinPhoto(props) {
  const sets = {
    agrivoltaics: ["/portal/photos/agrivoltaics-1.jpg", "/portal/photos/agrivoltaics-2.jpg"],
    fpos: ["/portal/photos/fpos-1.jpg", "/portal/photos/fpos-2.jpg"],
    mandis: ["/portal/photos/fpos-2.jpg", "/portal/photos/fpos-1.jpg"],
    "food-grains": ["/portal/photos/fpos-2.jpg", "/portal/photos/agrivoltaics-1.jpg"],
    "cold-chain": ["/portal/photos/fpos-2.jpg", "/portal/photos/fpos-1.jpg"],
    "egg-production": ["/portal/photos/fpos-1.jpg", "/portal/photos/fpos-2.jpg"],
  };
  const list = sets[props.dataset_key] || sets.agrivoltaics;
  const id = String(props.id || props.name || "");
  let index = 0;
  for (let i = 0; i < id.length; i++) index = (index + id.charCodeAt(i)) % list.length;
  return list[index];
}
function pinCard(props) {
  const dataset = state.summary?.datasets.find((item) => item.key === props.dataset_key);
  const place =
    [props.district, props.state].filter(Boolean).join(", ") || "Location supplied";
  const alt = props.dataset_key === "agrivoltaics" ? "Agrivoltaic field" : "Agricultural place";
  return (
    '<article class="pin-card" data-open="' +
    e(props.id) +
    '" role="button" tabindex="0"><img class="pin-card-photo" src="' +
    pinPhoto(props) +
    '" alt="' +
    e(alt) +
    '" /><div class="pin-card-copy"><span class="pin-card-chip" style="--pin:' +
    pinColor(props.dataset_key) +
    '">' +
    pinGlyph(props.dataset_key) +
    e(pinLabel(props.dataset_key)) +
    "</span><strong>" +
    e(props.name) +
    "</strong><p>" +
    e(place) +
    "</p><b>" +
    e(dataset?.title || "Source record") +
    "</b></div></article>"
  );
}
const pinPopup = {
  className: "atlas-popup",
  closeButton: true,
  autoPan: true,
  autoPanPadding: [28, 28],
  minWidth: 280,
  maxWidth: 340,
};
function clusterMarker(lat, lng, count, color, noun, key) {
  return L.marker([lat, lng], {
    icon: L.divIcon({
      className: "iaa-cluster-wrap",
      html:
        '<div class="iaa-cluster" style="--pin:' +
        (color || pinColor(key)) +
        '"><img src="' +
        pinImage(key, 32) +
        '" alt="" /><b>' +
        count +
        "</b></div>",
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    }),
    title: count + " " + noun,
  });
}
function drawMap() {
  markers.clearLayers();
  const cell = clusterCell();
  const groups = new Map();
  for (const feature of state.points) {
    const props = feature.properties;
    if (state.hiddenLayers.has(props.dataset_key)) continue;
    const lat = Number(feature.geometry.coordinates[1]);
    const lng = Number(feature.geometry.coordinates[0]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const key = cell
      ? props.dataset_key +
        "|" +
        Math.round(lat / cell) +
        ":" +
        Math.round(lng / cell)
      : props.dataset_key + "|" + lat.toFixed(4) + "|" + lng.toFixed(4);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(feature);
  }
  for (const group of groups.values()) {
    const lat =
      group.reduce((sum, feature) => sum + Number(feature.geometry.coordinates[1]), 0) /
      group.length;
    const lng =
      group.reduce((sum, feature) => sum + Number(feature.geometry.coordinates[0]), 0) /
      group.length;
    const props = group[0].properties;
    const theme = state.summary.datasets.find(
      (d) => d.key === props.dataset_key,
    )?.theme;
    const count = group.length;
    const color = pinColor(props.dataset_key);
    const noun = theme === "Projects" ? "sites" : "records";
    const marker =
      count > 1
        ? clusterMarker(lat, lng, count, color, noun, props.dataset_key)
        : L.marker([lat, lng], {
            icon: pinIcon(props.dataset_key, false),
            title: props.name + " · " + pinLabel(props.dataset_key),
            zIndexOffset: theme === "Projects" ? 240 : 80,
          });
    marker.addTo(markers);
    marker.on("mouseover", () => {
      const el = marker.getElement();
      el?.classList.add("is-hot");
      if (el) el.style.zIndex = "650";
    });
    marker.on("mouseout", () => {
      const el = marker.getElement();
      el?.classList.remove("is-hot");
      if (el && !el.classList.contains("is-selected")) el.style.zIndex = "";
    });
    if (count === 1) {
      marker.bindPopup(pinCard(props), pinPopup);
      marker.on("popupopen", () => {
        const el = marker.getElement();
        el?.classList.add("is-selected");
        if (el) el.style.zIndex = "700";
      });
      marker.on("popupclose", () => {
        const el = marker.getElement();
        el?.classList.remove("is-selected");
        if (el) el.style.zIndex = "";
      });
    }
    marker.on("click", (event) => {
      if (count === 1) return;
      L.DomEvent.stop(event);
      openPointStack(group);
    });
  }
  $("map-legend").innerHTML = (state.summary?.datasets || [])
    .filter((d) => d.mapped_records > 0)
    .map(
      (d) =>
        '<label><input type="checkbox" data-layer="' +
        e(d.key) +
        '" ' +
        (!state.hiddenLayers.has(d.key) ? "checked" : "") +
        '><span class="legend-pin" style="--pin:' +
        pinColor(d.key) +
        '">' +
        pinGlyph(d.key) +
        "</span>" +
        e(d.title) +
        "</label>",
    )
    .join("");
  if (state.fit) {
    state.fit = false;
    frameFilters();
  }
}
function frameFilters() {
  const narrowed =
    filters.dataset || filters.q || filters.crop || filters.season || filters.year || filters.unit;
  if (
    indiaReferenceBounds &&
    !filters.state &&
    !filters.district &&
    !narrowed
  ) {
    clearStateHighlight();
    fitIndiaReference();
    return;
  }
  if (filters.district && zoomToDistrict(filters.state, filters.district)) return;
  if (filters.state && zoomToState(filters.state)) return;
  if (!filters.state && !filters.district) clearStateHighlight();
}
function fitMap() {
  if(indiaReferenceBounds&&!filters.state&&!filters.district&&!filters.dataset&&!filters.q){clearStateHighlight();fitIndiaReference();return;}
  if (filters.state && !filters.district && !filters.q && zoomToState(filters.state)) return;
  clearStateHighlight();
  const points = state.points
    .filter((f) => !state.hiddenLayers.has(f.properties.dataset_key))
    .map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
  if (points.length)
    map.fitBounds(L.latLngBounds(points), {
      paddingTopLeft: [70, 80],
      paddingBottomRight: [40, 60],
      maxZoom: 12,
    });
}
function exploreCount(key) {
  return (
    state.summary?.counts?.find((c) => c.dataset_key === key) || {
      records: 0,
      mapped: 0,
    }
  );
}
function exploreCountLabel(count) {
  if (!count?.records) return "";
  const listed = count.records.toLocaleString("en-IN");
  const located = count.mapped.toLocaleString("en-IN");
  if (!count.mapped) return listed + " listed · none with a location";
  if (count.mapped < count.records)
    return located + " with a location · " + listed + " listed";
  return located + " with a location";
}
function ensureExplore() {
  const keys = (state.summary?.datasets || []).map((d) => d.key);
  if (!state.explore.ready) {
    const first = keys.includes("agrivoltaics") ? "agrivoltaics" : keys[0] || "";
    const waitForStarter = state.friendly && !state.starterDone;
    state.explore.active = new Set(waitForStarter ? [] : first ? [first] : []);
    state.explore.reading = waitForStarter ? "" : first;
    state.explore.task = waitForStarter
      ? ""
      : first === "agrivoltaics"
        ? "crop"
        : "";
    state.explore.ready = true;
  }
  for (const key of [...state.explore.active])
    if (!keys.includes(key)) state.explore.active.delete(key);
  if (state.explore.reading && !keys.includes(state.explore.reading))
    state.explore.reading = [...state.explore.active][0] || "";
}
function shouldShowStarter() {
  return (
    state.friendly &&
    !state.starterDone &&
    !filters.state &&
    !filters.district &&
    !filters.q &&
    state.explore.q.trim().length < 2 &&
    !state.explore.task
  );
}
function finishStarter() {
  state.starterDone = true;
  localStorage.setItem("atlas-starter", "done");
  const box = $("atlas-starter");
  if (box) {
    box.hidden = true;
    box.innerHTML = "";
  }
}
function paintStarter() {
  const box = $("atlas-starter");
  if (!box || !state.summary) return;
  const states = (state.summary.facets?.states || []).slice(0, 12);
  box.hidden = false;
  box.innerHTML =
    '<p class="atlas-starter-kicker">Start here</p>' +
    "<h3>Where do you want to look?</h3>" +
    '<p>Pick one path. You can change place or layer any time.</p>' +
    '<div class="atlas-starter-actions">' +
    '<button type="button" data-start="sites">Find agrivoltaic sites</button>' +
    '<button type="button" class="quiet" data-start="state">Choose a state</button>' +
    '<button type="button" class="quiet" data-start="browse">Browse the whole map</button>' +
    "</div>" +
    (states.length
      ? '<div class="atlas-state-grid" id="atlas-state-grid" hidden>' +
        states
          .map(
            (name) =>
              '<button type="button" data-explore="state:' +
              encodeURIComponent(name) +
              '">' +
              e(name) +
              "</button>",
          )
          .join("") +
        "</div>"
      : "");
  $("explore-dynamic").innerHTML = "";
}
function splitListHtml(items) {
  const located = items.filter(
    (row) => row.latitude !== null && row.latitude !== undefined,
  );
  const missing = items.filter(
    (row) => row.latitude === null || row.latitude === undefined,
  );
  if (!state.friendly)
    return '<div class="inspire-list">' + items.map(rowButton).join("") + "</div>";
  return (
    '<div class="atlas-split">' +
    '<section class="atlas-list-block"><h3>On the map · ' +
    located.length.toLocaleString("en-IN") +
    "</h3>" +
    (located.length
      ? located.map(rowButton).join("")
      : '<p class="inspire-empty">No pins for this selection.</p>') +
    "</section>" +
    (missing.length
      ? '<section class="atlas-list-block atlas-unmapped"><h3>Also listed · no pin · ' +
        missing.length.toLocaleString("en-IN") +
        '</h3><p class="atlas-unmapped-note">These records match the place, but the source did not supply coordinates.</p>' +
        missing.map(rowButton).join("") +
        "</section>"
      : "") +
    "</div>"
  );
}
function paintExploreChrome() {
  ensureExplore();
  const datasets = state.summary?.datasets || [];
  const byKey = (key) => datasets.find((d) => d.key === key);
  const starter = shouldShowStarter();
  if ($("explore-title"))
    $("explore-title").textContent = state.friendly
      ? starter
        ? "Start with a place"
        : "Records for this place"
      : "Find a place";
  if ($("explore-lead"))
    $("explore-lead").textContent = state.friendly
      ? starter
        ? "Choose a short path, then open pins on the map. Records without coordinates stay in the side list."
        : "Pins show mapped records. The side list also keeps matching records that have no map location."
      : "Search a state, a project, or a crop. A record is drawn on the map when the source supplied a location.";
  if ($("explore-tasks")) $("explore-tasks").hidden = starter;
  if ($("explore-more")) $("explore-more").hidden = starter;
  if ($("explore-q")?.closest("label"))
    $("explore-q").closest("label").hidden = false;
  $("explore-tasks").innerHTML = EXPLORE_TASKS.filter((t) =>
    t.layers.some(byKey),
  )
    .map((t) => {
      const on = state.explore.task === t.id;
      return (
        '<button type="button" class="' +
        (on ? "on" : "") +
        '" data-explore="task:' +
        t.id +
        '" aria-pressed="' +
        (on ? "true" : "false") +
        '">' +
        e(t.label) +
        "</button>"
      );
    })
    .join("");
  $("explore-layers").innerHTML = datasets
    .map((d) => {
      const on = state.explore.active.has(d.key);
      const em = exploreCountLabel(exploreCount(d.key));
      return (
        '<button type="button" class="iaa-check' +
        (on ? " on" : "") +
        '" data-explore="layer:' +
        e(d.key) +
        '" aria-pressed="' +
        (on ? "true" : "false") +
        '"><span class="box" aria-hidden="true"></span><span>' +
        e(d.title) +
        "</span>" +
        (em ? "<em>" + e(em) + "</em>" : "") +
        "</button>"
      );
    })
    .join("");
  const active = [...state.explore.active];
  const reading = $("explore-reading");
  if (active.length > 1 && !starter) {
    reading.hidden = false;
    reading.innerHTML = active
      .map((key) => {
        const d = byKey(key);
        const on = key === state.explore.reading;
        return (
          '<button type="button" role="tab" aria-selected="' +
          (on ? "true" : "false") +
          '" class="' +
          (on ? "on" : "") +
          '" data-explore="read:' +
          e(key) +
          '">' +
          e(d ? d.title : key) +
          "</button>"
        );
      })
      .join("");
  } else {
    reading.hidden = true;
    reading.innerHTML = "";
  }
}
function rowMeta(row) {
  const bits = [row.district, row.state].filter(Boolean);
  const raw = row.raw || {};
  if (raw.capacity_mw) bits.push(raw.capacity_mw + " MW");
  else if (raw.crop_name) bits.push(raw.crop_name);
  else if (raw.status) bits.push(raw.status);
  else if (row.year) bits.push(row.year);
  return {
    bits: bits.join(" · ") || row.dataset_title || "Source record",
    located: row.latitude !== null && row.latitude !== undefined,
  };
}
function rowButton(row) {
  const meta = rowMeta(row);
  const on = state.explore.focus === row.id;
  return (
    '<button type="button" class="inspire-row' +
    (on ? " on" : "") +
    '" data-explore="open:' +
    e(row.id) +
    '"><i style="background:' +
    colour(row.dataset_key) +
    '"></i><span><strong>' +
    e(row.name) +
    "</strong><small>" +
    e(meta.bits) +
    (meta.located ? "" : " · no location") +
    "</small></span></button>"
  );
}
function detailLines(row) {
  const lines = [
    ["State", row.state],
    ["District", row.district],
    ["Period", row.year],
  ];
  const skip = new Set([
    "latitude",
    "longitude",
    "state_name",
    "source_state",
    "source_district",
    "city",
    "city_town",
    "area_name",
    "year",
    "agricultural_year",
    "name",
    "project_name",
  ]);
  for (const [key, field] of Object.entries(row.raw || {})) {
    if (!field || skip.has(key) || String(key).startsWith("unnamed_")) continue;
    lines.push([label(key), field]);
    if (lines.length >= 8) break;
  }
  return lines.filter((pair) => pair[1]);
}
function detailHtml(row) {
  return (
    '<div class="inspire-detail"><h3>' +
    e(row.name) +
    "</h3>" +
    detailLines(row)
      .map(
        (pair) =>
          "<p><span>" + e(pair[0]) + "</span><b>" + e(value(pair[1])) + "</b></p>",
      )
      .join("") +
    '<div class="actions"><button type="button" data-open="' +
    e(row.id) +
    '">View source record</button>' +
    (row.latitude != null
      ? '<button type="button" class="quiet" data-locate="' +
        e(row.id) +
        '">Nearby records</button>'
      : "") +
    "</div></div>"
  );
}
function paintSearch(page) {
  state.explore.last = { mode: "search", page };
  const groups = new Map();
  for (const row of page.items) {
    if (!groups.has(row.dataset_key)) groups.set(row.dataset_key, []);
    groups.get(row.dataset_key).push(row);
  }
  if (!groups.size) {
    $("explore-dynamic").innerHTML =
      '<p class="inspire-empty">Nothing in the source records matches “' +
      e(state.explore.q) +
      "”.</p>";
    return;
  }
  const summary = [...groups]
    .map(([key, rows]) => {
      const dataset = state.summary.datasets.find((x) => x.key === key);
      return e(dataset?.title || key) + " <b>" + rows.length.toLocaleString("en-IN") + "</b>";
    })
    .join(" · ");
  let body = "";
  for (const [key, rows] of groups) {
    const dataset = state.summary.datasets.find((x) => x.key === key);
    body +=
      '<p class="small muted">' +
      e(dataset?.title || key) +
      "</p>" +
      rows.slice(0, 4).map(rowButton).join("") +
      (rows.length > 4
        ? '<p class="small muted">' +
          (rows.length - 4).toLocaleString("en-IN") +
          " more in this result</p>"
        : "");
  }
  const hit = page.items.find((row) => row.id === state.explore.focus);
  $("explore-dynamic").innerHTML =
    '<p class="inspire-stats">' +
    summary +
    (page.total > page.items.length
      ? ' <span class="small muted">· first ' +
        page.items.length.toLocaleString("en-IN") +
        " of " +
        page.total.toLocaleString("en-IN") +
        "</span>"
      : "") +
    "</p>" +
    (state.friendly
      ? splitListHtml(page.items)
      : '<div class="inspire-list">' + body + "</div>") +
    (hit ? detailHtml(hit) : "");
}
function paintLayer(key, facet, page) {
  state.explore.last = { mode: "layer", key, facet, page };
  const dataset = state.summary.datasets.find((x) => x.key === key);
  const count =
    (facet.counts || []).find((x) => x.dataset_key === key) || exploreCount(key);
  const located = !count.mapped
    ? "none with a location"
    : count.mapped < count.records
      ? "<b>" +
        count.mapped.toLocaleString("en-IN") +
        "</b> with a location · " +
        (count.records - count.mapped).toLocaleString("en-IN") +
        " listed without one"
      : "<b>" + count.mapped.toLocaleString("en-IN") + "</b> with a location";
  const states = facet.facets?.states || [];
  const picked = state.explore.listState;
  if (states.length) state.explore.stateChoices = states;
  const preferRecords =
    state.friendly && Number(count.records || 0) <= 60;
  let body = "";
  if (states.length > 1 && count.records > 18 && !preferRecords) {
    body = states
      .map((name) => {
        const on = stateKey(name) === stateKey(picked);
        return (
          '<button type="button" class="inspire-row' +
          (on ? " on" : "") +
          '" data-explore="state:' +
          encodeURIComponent(name) +
          '"><i style="background:' +
          colour(key) +
          '"></i><span><strong>' +
          e(name) +
          "</strong></span></button>"
        );
      })
      .join("");
  }
  const listingStates =
    states.length > 1 && count.records > 18 && !picked && !preferRecords;
  let listHtml = "";
  if (listingStates) {
    listHtml = '<div class="inspire-list">' + body + "</div>";
  } else {
    const back =
      picked
        ? '<p><button type="button" class="quiet" data-explore="state:">All states</button></p>'
        : "";
    const more =
      page.total > page.items.length
        ? '<p class="small muted">Showing ' +
          page.items.length.toLocaleString("en-IN") +
          " of " +
          page.total.toLocaleString("en-IN") +
          ".</p>"
        : "";
    listHtml = state.friendly
      ? back + splitListHtml(page.items) + more
      : '<div class="inspire-list">' +
        back +
        (page.items.map(rowButton).join("") ||
          '<p class="inspire-empty">No record matches this list.</p>') +
        more +
        "</div>";
  }
  const hit = page.items.find((row) => row.id === state.explore.focus);
  $("explore-dynamic").innerHTML =
    '<p class="inspire-stats"><b>' +
    Number(count.records || 0).toLocaleString("en-IN") +
    "</b> " +
    e((dataset?.title || "records").toLowerCase()) +
    " · " +
    located +
    '</p><p class="small muted">' +
    e(dataset?.note || "") +
    "</p>" +
    listHtml +
    (hit ? detailHtml(hit) : "");
}
async function refreshExplore() {
  if (!$("explore-dynamic") || !state.summary) return;
  paintExploreChrome();
  const generation = ++state.explore.generation;
  const q = state.explore.q.trim();
  const box = $("explore-dynamic");
  const stateName = state.explore.listState || filters.state;
  if (shouldShowStarter()) {
    paintStarter();
    return;
  }
  if ($("atlas-starter")) {
    $("atlas-starter").hidden = true;
    $("atlas-starter").innerHTML = "";
  }
  if (
    state.explore.showAllState &&
    (stateName || filters.district) &&
    q.length < 2
  ) {
    box.innerHTML = loadingHtml();
    try {
      await paintAllForState(stateName, generation);
    } catch (error) {
      if (generation !== state.explore.generation) return;
      box.innerHTML =
        '<p class="inspire-empty">' +
        e(error.message || "The records did not load.") +
        "</p>";
    }
    return;
  }
  if (!state.explore.reading && q.length < 2) {
    state.explore.last = null;
    box.innerHTML =
      '<p class="inspire-empty">Choose a task, or open More layers.</p>';
    return;
  }
  box.innerHTML = loadingHtml();
  const shared = { district: filters.district, year: filters.year };
  try {
    if (q.length >= 2) {
      const page = await api("records", { ...shared, state: filters.state, q, limit: 200 });
      if (generation !== state.explore.generation) return;
      paintSearch(page);
      return;
    }
    const reading = state.explore.reading;
    const [facet, page] = await Promise.all([
      api("summary", { dataset: reading, state: filters.state, ...shared }),
      api("records", {
        dataset: reading,
        state: state.explore.listState || filters.state,
        ...shared,
        limit: 40,
      }),
    ]);
    if (generation !== state.explore.generation) return;
    paintLayer(reading, facet, page);
  } catch (error) {
    if (generation !== state.explore.generation) return;
    box.innerHTML =
      '<p class="inspire-empty">' +
      e(error.message || "The records did not load.") +
      "</p>";
  }
}
function areaFilters(name) {
  const query = { year: filters.year };
  if (name) query.state = name;
  if (filters.district) query.district = filters.district;
  return query;
}
async function paintAllForState(name, generation) {
  const summary = await api("summary", areaFilters(name));
  if (generation !== state.explore.generation) return;
  const counts = (summary.counts || []).filter((row) => row.records > 0);
  const pages = await Promise.all(
    counts.map((row) =>
      api("records", {
        dataset: row.dataset_key,
        ...areaFilters(name),
        limit: 40,
      }),
    ),
  );
  if (generation !== state.explore.generation) return;
  const items = pages.flatMap((page) => page.items);
  state.explore.last = { mode: "search", page: { items, total: items.length } };
  const total = counts.reduce((sum, row) => sum + row.records, 0);
  const mapped = counts.reduce((sum, row) => sum + row.mapped, 0);
  const place = [filters.district, name].filter(Boolean).join(", ");
  const choices = state.explore.stateChoices || [];
  let body =
    (choices.length > 1
      ? choices
          .map((choice) => {
            const on = stateKey(choice) === stateKey(name) && !filters.district;
            return (
              '<button type="button" class="inspire-row' +
              (on ? " on" : "") +
              '" data-explore="state:' +
              encodeURIComponent(choice) +
              '"><span><strong>' +
              e(choice) +
              "</strong></span></button>"
            );
          })
          .join("")
      : "") +
    '<p><button type="button" class="quiet" data-explore="state:">All areas</button></p>';
  counts.forEach((row, index) => {
    const dataset = state.summary.datasets.find((item) => item.key === row.dataset_key);
    const shown = pages[index].items.slice(0, 8);
    body +=
      '<p class="small muted">' +
      e(dataset?.title || row.dataset_key) +
      " · " +
      row.records.toLocaleString("en-IN") +
      " records · " +
      row.mapped.toLocaleString("en-IN") +
      " on the map</p>" +
      (state.friendly
        ? splitListHtml(shown)
        : shown.map(rowButton).join("")) +
      (row.records > shown.length
        ? '<p class="small muted">' +
          (row.records - shown.length).toLocaleString("en-IN") +
          " more in this collection</p>"
        : "");
  });
  const hit = items.find((row) => row.id === state.explore.focus);
  $("explore-dynamic").innerHTML =
    '<p class="inspire-stats"><b>' +
    e(place) +
    "</b> · " +
    total.toLocaleString("en-IN") +
    " records · " +
    mapped.toLocaleString("en-IN") +
    " on the map" +
    (state.friendly && total > mapped
      ? " · " +
        (total - mapped).toLocaleString("en-IN") +
        " listed without a pin"
      : "") +
    '</p><div class="inspire-list">' +
    (body || '<p class="inspire-empty">No records for this state.</p>') +
    "</div>" +
    (hit ? detailHtml(hit) : "");
}
async function load() {
  const generation = ++state.request;
  notice.hidden = true;
  $("status").textContent = "Fetching backend records…";
  try {
    const [summary, features, page] = await Promise.all([
      api("summary", filters),
      api("features", filters),
      api("records", { ...filters, limit: 50, offset: state.offset }),
    ]);
    if (generation !== state.request) return;
    state.summary = summary;
    $("context-label").textContent =
      filters.district || filters.state
        ? "Exploring " +
          [filters.district, filters.state].filter(Boolean).join(", ")
        : filters.q
          ? "Search: " + filters.q
          : state.pin
            ? "Selected map point · " +
              state.pin.lat.toFixed(4) +
              ", " +
              state.pin.lng.toFixed(4)
            : "All of India";
    state.points = features.features;
    state.page = page;
    $("map-coordinates").textContent = state.pin
      ? state.pin.lat.toFixed(4) + "°, " + state.pin.lng.toFixed(4) + "°"
      : summary.mapped.toLocaleString("en-IN") + " mapped records";
    syncFacets();
    drawMap();
    document.body.classList.add("is-ready");
    setTimeout(() => {
      map.invalidateSize();
      if (!filters.state && !filters.district && !filters.q && !state.pin)
        fitIndiaReference();
    }, 0);
    refreshExplore();
    const unmapped = Math.max(0, summary.total - summary.mapped);
    $("status").textContent = state.friendly
      ? summary.mapped.toLocaleString("en-IN") +
        " on the map" +
        (unmapped
          ? " · " + unmapped.toLocaleString("en-IN") + " listed without a location"
          : "")
      : summary.total.toLocaleString() +
        " matching records · " +
        summary.mapped.toLocaleString() +
        " mapped";
    if (state.friendly) {
      const params = new URLSearchParams();
      for (const key of ["state", "district", "q", "dataset"])
        if (filters[key]) params.set(key, filters[key]);
      const next =
        location.pathname +
        (params.toString() ? "?" + params : "") +
        location.hash;
      history.replaceState(null, "", next);
    }
    await render(generation);
  } catch (error) {
    if (generation !== state.request) return;
    markers.clearLayers();
    state.page = null;
    const exploreBox = $("explore-dynamic");
    if (exploreBox)
      exploreBox.innerHTML =
        '<p class="inspire-empty">Source records did not load. Refresh data once the database is connected.</p>';
    content.innerHTML =
      heading(
        "WP1",
        "Unable to load records",
        "The dashboard does not substitute sample values when an API request fails.",
      ) +
      empty(
        "Run npm run setup with your database connection, then use Refresh data.",
      );
    showError(error);
  }
}
function sourceLine(row) {
  return (
    '<p class="muted">' +
    e(row.filename) +
    " · CSV row " +
    e(row.source_row) +
    " · " +
    e(row.state || "Area not supplied") +
    (row.district ? " / " + e(row.district) : "") +
    "</p>"
  );
}
function card(row) {
  return (
    '<article class="card record-card"><span class="badge">' +
    e(row.dataset_title) +
    "</span><h3>" +
    e(row.name) +
    "</h3>" +
    sourceLine(row) +
    '<div class="metric-grid">' +
    Object.entries(row.raw)
      .filter(
        ([k, v]) =>
          v &&
          [
            "status",
            "capacity_mw",
            "year",
            "agricultural_year",
            "crop_name",
            "total_production_lakh",
            "location_accuracy",
          ].includes(k),
      )
      .map(
        ([k, v]) =>
          "<div><small>" +
          e(label(k)) +
          "</small>" +
          e(v) +
          (k === "capacity_mw" ? " MW" : "") +
          "</div>",
      )
      .join("") +
    '</div><div class="actions"><button data-open="' +
    e(row.id) +
    '">View source record</button>' +
    (row.latitude !== null
      ? '<button class="quiet" data-locate="' +
        e(row.id) +
        '">Locate & nearby</button>'
      : '<span class="badge">Coordinates not supplied</span>') +
    '<label><input type="checkbox" data-compare="' +
    e(row.id) +
    '" ' +
    (state.selected.has(row.id) ? "checked" : "") +
    "> Compare</label></div></article>"
  );
}
function pager() {
  const p = state.page;
  return (
    '<div class="pager"><span>' +
    e(
      p.total
        ? `${p.offset + 1}–${Math.min(p.offset + p.limit, p.total)} of ${p.total.toLocaleString()}`
        : "No records",
    ) +
    '</span><button class="quiet" data-page="prev" ' +
    (p.offset === 0 ? "disabled" : "") +
    '>Previous</button><button class="quiet" data-page="next" ' +
    (p.offset + p.limit >= p.total ? "disabled" : "") +
    ">Next</button></div>"
  );
}
function table(items) {
  if (!items.length) return empty("No records match the selected filters.");
  const fields = [...new Set(items.flatMap((x) => Object.keys(x.raw)))].filter(
    (f) => !f.startsWith("unnamed_"),
  );
  return (
    '<div class="table-wrap"><table><thead><tr><th>Record</th>' +
    fields.map((k) => "<th>" + e(label(k)) + "</th>").join("") +
    "<th>Source row</th></tr></thead><tbody>" +
    items
      .map(
        (row) =>
          '<tr><td><button data-open="' +
          e(row.id) +
          '">Open</button><label><input aria-label="Compare ' +
          e(row.name) +
          '" type="checkbox" data-compare="' +
          e(row.id) +
          '" ' +
          (state.selected.has(row.id) ? "checked" : "") +
          "></label></td>" +
          fields.map((k) => "<td>" + e(value(row.raw[k])) + "</td>").join("") +
          "<td>" +
          e(row.source_row) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
async function render(generation = state.request) {
  if (!state.summary) return;
  const s = state.summary,
    p = state.page;
  if (state.view === "home") {
    content.innerHTML =
      heading(
        "Location",
        filters.district || filters.state || "India",
        "Search on the Map, or choose a state and district.",
      ) +
      '<button class="location-picker" data-action="choose"><span>State / district</span><strong>' +
      e(
        [filters.district, filters.state].filter(Boolean).join(", ") ||
          "Choose a location",
      ) +
      '</strong><b aria-hidden="true">⌄</b></button><div class="sheet-section-title">INFORMATION AT THIS LOCATION</div>' +
      locationSections(s.counts, s.datasets) +
      '<div class="sheet-note">' +
      e(s.reviewStatus) +
      '</div><div class="sheet-links"><button class="quiet" data-goto="catalogue">Sources & coverage</button><button class="quiet" data-goto="explore">All source records →</button></div>';
  }
  if (["explore", "projects"].includes(state.view)) {
    content.innerHTML =
      heading(
        state.view === "projects" ? "Project registry" : "All records",
        title(),
        "Filter by source geography and period. Every displayed value comes from the backend.",
      ) +
      '<div class="row"><span class="muted">' +
      p.total.toLocaleString() +
      ' matching records</span><button class="quiet" data-action="choose">Filter results</button><button id="download-page" class="quiet">Download current page CSV</button></div>' +
      (filters.dataset === "irrigation-typology"
        ? '<p class="warning">' +
          e(s.datasets.find((d) => d.key === filters.dataset).note) +
          "</p>"
        : "") +
      (state.view === "projects"
        ? p.items.map(card).join("") ||
          empty("No project records match the filters.")
        : table(p.items)) +
      pager();
  }
  if (state.view === "catalogue") {
    content.innerHTML =
      heading(
        "Data catalogue",
        "Understand every source",
        "Coverage, original columns, units, provenance and import time are supplied by the backend.",
      ) +
      s.datasets
        .map(
          (d) =>
            '<article class="card record-card"><div class="row"><h2>' +
            e(d.title) +
            '</h2><button data-dataset="' +
            e(d.key) +
            '">View data</button></div><dl><dt>Source file</dt><dd>' +
            e(d.filename) +
            "</dd><dt>Records / mapped</dt><dd>" +
            d.records +
            " / " +
            d.mapped_records +
            "</dd><dt>Source areas</dt><dd>" +
            d.states +
            " states/areas · " +
            d.districts +
            " district/city names</dd><dt>Periods</dt><dd>" +
            e(d.first_period || "Not supplied") +
            " — " +
            e(d.last_period || "Not supplied") +
            "</dd><dt>Units</dt><dd>" +
            e(d.unit || "See original fields; no single numeric unit") +
            "</dd><dt>Imported</dt><dd>" +
            e(d.imported_at) +
            "</dd><dt>Update frequency</dt><dd>Not supplied; refresh through the server import command.</dd><dt>Source checksum</dt><dd>" +
            e(d.sha256) +
            "</dd><dt>Original fields</dt><dd>" +
            d.fields.map(e).join(", ") +
            "</dd><dt>Quality / interpretation</dt><dd>" +
            e(d.note) +
            "</dd><dt>Access</dt><dd>Public read access to imported source records. No external reuse licence was supplied.</dd></dl></article>",
        )
        .join("");
  }
  if (state.view === "district") {
    content.innerHTML = heading(
      "Location",
      filters.district || filters.state || "Select a source location",
      "The map follows available coordinates; profile panels match exact source state and district names.",
    );
    if (!filters.state) {
      content.innerHTML += empty(
        "Choose a state / area above. Select a district / city to narrow the profile.",
      );
      return;
    }
    const profile = await api("profile", {
      state: filters.state,
      district: filters.district,
      year: filters.year,
    });
    if (generation !== state.request) return;
    content.innerHTML +=
      locationSections(profile.counts, s.datasets) +
      '<details class="source-details"><summary>View original records</summary>' +
      table(profile.records.items) +
      '<p class="muted">' +
      e(profile.notice) +
      '</p><p class="muted">' +
      profile.records.total +
      " matching rows. First " +
      profile.records.limit +
      ' shown here; use All source records for pagination.</p></details><div class="sheet-links"><button class="quiet" data-goto="explore">All source records →</button><button data-goto="shading">Try a layout here →</button></div>';
  }
  if (state.view === "compare") {
    content.innerHTML = heading(
      "Compare",
      "Source-by-source comparison",
      "Select two to four records in Projects or on the Map. Units and periods remain visible.",
    );
    if (state.selected.size < 2) {
      content.innerHTML += empty(
        "Select at least two records using their Compare checkboxes.",
      );
      return;
    }
    const result = await api("compare", { ids: [...state.selected].join(",") });
    if (generation !== state.request) return;
    const fields = [
      ...new Set(result.items.flatMap((x) => Object.keys(x.raw))),
    ];
    content.innerHTML +=
      '<p class="warning">' +
      e(result.notice) +
      '</p><button id="clear-compare" class="quiet">Clear comparison</button><div class="table-wrap"><table><thead><tr><th>Source field</th>' +
      result.items
        .map(
          (r) =>
            "<th>" +
            e(r.name) +
            "<p>" +
            e(r.dataset_title) +
            '</p><button class="quiet" data-open="' +
            e(r.id) +
            '">Details</button></th>',
        )
        .join("") +
      "</tr></thead><tbody>" +
      fields
        .map(
          (k) =>
            "<tr><th>" +
            e(label(k)) +
            "</th>" +
            result.items
              .map((r) => "<td>" + e(value(r.raw[k])) + "</td>")
              .join("") +
            "</tr>",
        )
        .join("") +
      "</tbody></table></div>";
  }
  if (state.view === "knowledge") {
    content.innerHTML =
      heading(
        "Learn",
        "Solar and farming, explained simply",
        "Open a question to understand the basics, then search a place on the Map.",
      ) +
      '<div class="learning-list"><details open><summary>What is agrivoltaics?</summary><p>It means using the same land for agriculture and solar electricity. The design needs to leave enough room and suitable light for the intended farming activity.</p></details><details><summary>What does the map show?</summary><p>Points represent source records with supplied coordinates. Select a point to see its original information. A missing point does not mean a facility does not exist; its coordinates may not have been supplied.</p></details><details><summary>What do panel height and spacing change?</summary><p>They affect the space below and between panels, and how shadows fall. Use “Try a solar layout” to explore the geometry using your own inputs.</p></details><details><summary>Does more shade mean better crops?</summary><p>Not automatically. Crop response depends on the crop, local weather, water and the design. This portal does not invent crop-yield predictions from a shading diagram.</p></details><details><summary>Where does the information come from?</summary>' +
      s.datasets
        .map(
          (d) =>
            "<p><strong>" +
            e(d.title) +
            '</strong><br><span class="sub">' +
            e(d.note) +
            "</span></p>",
        )
        .join("") +
      '<button class="quiet" data-goto="catalogue">View data and sources →</button></details><details><summary>Are policies and publications available?</summary><p>No policy or publication documents were included in the current source upload. Source notes remain available in the data catalogue.</p></details></div><button data-goto="home">Open the map →</button>';
  }
  if (state.view === "shading") {
    content.innerHTML =
      heading(
        "WP1 · Shading planner",
        "Array and shading, together",
        "Enter your design and sun elevation. Geometry is calculated by the backend; no weather or ground temperatures are fabricated.",
      ) +
      '<div class="journey"><span class="current">1 · Set your layout</span><span>2 · See the effect</span></div><form id="shading-form" class="card planner">' +
      [
        ["height", "How high is the lower panel edge? (m)", "0.1", "100"],
        ["width", "How wide is the panel? (m)", "0.1", "100"],
        ["pitch", "How far apart are the rows? (m)", "0.1", "1000"],
        ["tilt", "How steep is the panel? (degrees)", "0", "90"],
        ["sunElevation", "How high is the sun? (degrees)", "0", "90"],
      ]
        .map(
          ([key, name, min, max]) =>
            "<label>" +
            e(name) +
            '<input required type="number" step="any" min="' +
            min +
            '" max="' +
            max +
            '" name="' +
            key +
            '" value="' +
            { height: "2", width: "1", pitch: "6", tilt: "25", sunElevation: "50" }[key] +
            '"></label>',
        )
        .join("") +
      '<button>Show my shading →</button></form><div id="shading-result"></div><p class="warning">The selected map location provides context only. The supplied CSVs contain no hourly weather, irradiance or soil temperature data. This calculation uses your entered sun elevation; it cannot produce a weather-based ground heatmap.</p>';
  }
}
function selectView(view) {
  if(["home","district"].includes(view)){filters.dataset="";filters.crop="";filters.season="";filters.unit="";filters.year="";filters.q="";$("query").value="";}
  state.view = view;
  state.offset = 0;
  document.querySelectorAll("#tabs button").forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
    if (on) revealTab(b);
  });
  if (view === "projects") {
    filters.dataset =
      state.summary?.datasets.find((d) => d.theme === "Projects")?.key || "";
    filters.crop = "";
    filters.season = "";
    filters.unit = "";
  }
  history.replaceState(null, "", "#" + view);
  $("filter-drawer").hidden = true;
  if ($("explore-shell")) $("explore-shell").hidden = view !== "home";
  if (content) content.hidden = view === "home";
  map.invalidateSize();
  load();
}
function openPointStack(group) {
  const first = group[0].properties;
  const dataset = state.summary?.datasets.find((d) => d.key === first.dataset_key);
  $("record-content").innerHTML =
    '<span class="eyebrow">' +
    e(dataset?.title || "Source records") +
    "</span><h1>" +
    group.length +
    ' records at this point</h1><p class="sub">These records were supplied with the same approximate location, so the map draws them as one point. Choose a record to read its source fields.</p>' +
    group
      .map((feature) => {
        const props = feature.properties;
        return (
          '<button type="button" class="stack-record" data-open="' +
          e(props.id) +
          '"><strong>' +
          e(props.name) +
          "</strong><small>" +
          e([props.district, props.state].filter(Boolean).join(", ") || "Area not supplied") +
          "</small></button>"
        );
      })
      .join("");
  if (!$("record-dialog").open) $("record-dialog").showModal();
}
let detailMap = null;
function clearDetailMap() {
  if (!detailMap) return;
  detailMap.remove();
  detailMap = null;
}
const PLAIN_LABELS = {
  crops: "Crops",
  crop: "Crop",
  crop_types: "Crops",
  programme: "Programme",
  program: "Programme",
  capacity: "Capacity",
  year: "Year",
  season: "Season",
  status: "Status",
  general_condition: "Condition",
  legal_form: "Organisation",
  facility_type: "Kind of place",
  reg_no: "Registration",
  reg_date: "Registered",
  contact: "Contact",
  phone: "Phone",
  mobile: "Phone",
  code: "Code",
  commodity: "Commodity",
  animal_type: "Animals",
};
function plainLabel(key) {
  const raw = String(key || "");
  return PLAIN_LABELS[raw.toLowerCase()] || label(raw);
}
function isContactKey(key) {
  return /phone|mobile|contact|tel/i.test(String(key));
}
function detailRows(entries) {
  return entries
    .filter(([, v]) => v !== "" && v !== null && v !== undefined)
    .map(([key, item]) => {
      const shown =
        item && typeof item === "object" && item.html
          ? item.html
          : e(value(item));
      return (
        '<div class="detail-row"><span>' +
        e(state.friendly ? plainLabel(key) : label(key)) +
        "</span><strong>" +
        shown +
        "</strong></div>"
      );
    })
    .join("");
}
function contactHtml(item) {
  return (
    '<button type="button" class="quiet reveal-phone" data-phone="' +
    e(String(item)) +
    '">Show contact</button>'
  );
}
function mountDetailMap(lat, lng, key) {
  const node = $("detail-map");
  if (!node) return;
  clearDetailMap();
  detailMap = L.map(node, {
    zoomControl: false,
    scrollWheelZoom: false,
    attributionControl: false,
    dragging: false,
  });
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 18 },
  ).addTo(detailMap);
  L.marker([lat, lng], { icon: pinIcon(key, true) }).addTo(detailMap);
  detailMap.setView([Number(lat), Number(lng)], 12);
  requestAnimationFrame(() => detailMap?.invalidateSize());
}
async function openRecord(id) {
  try {
    const row = await api("records/" + encodeURIComponent(id));
    const raw = row.raw || {};
    const skipKeys = new Set([
      "latitude",
      "longitude",
      "state",
      "state_name",
      "source_state",
      "district",
      "source_district",
      "city",
      "city_town",
      "area_name",
      "address",
      "village",
      "block",
      "taluka",
      "pin_code",
      "pincode",
      "postal_code",
      "name",
      "Name",
      "NAME",
      "filename",
      "source_row",
      "source file",
      "source row",
    ]);
    const facts = Object.entries(raw).filter(([key, item]) => {
      if (skipKeys.has(key)) return false;
      if (item === "" || item === null || item === undefined) return false;
      if (String(item).trim().toLowerCase() === String(row.name || "").trim().toLowerCase())
        return false;
      return true;
    });
    const place = [row.district, row.state].filter(Boolean).join(", ");
    const photoAlt = "Typical picture of this kind of place";
    const status =
      raw.status || raw.Status || raw.STATUS || raw.general_condition || "";
    state.lastRecordId = row.id;
    const leadOrder = [
      "crops",
      "crop",
      "crop_types",
      "programme",
      "program",
      "capacity",
      "year",
      "season",
      "commodity",
      "animal_type",
    ];
    const rank = (key) => {
      const index = leadOrder.indexOf(String(key).toLowerCase());
      return index === -1 ? 50 : index;
    };
    const visible = state.friendly
      ? facts
          .filter(([key]) => !/reg_no|registration|source|code|legal_form|facility_type/i.test(key))
          .sort((a, b) => rank(a[0]) - rank(b[0]))
      : facts;
    const more = state.friendly
      ? facts.filter(([key]) => /reg_no|registration|source|code|legal_form|facility_type/i.test(key))
      : [];
    const rowsFor = (entries) =>
      entries.map(([key, item]) => [
        key,
        state.friendly && isContactKey(key) ? { html: contactHtml(item) } : item,
      ]);
    const roadNote =
      state.friendly && row.dataset_key === "irrigation-typology"
        ? '<p class="detail-note">This row is road length from the source file, not an irrigation site.</p>'
        : "";
    $("record-content").innerHTML =
      '<article class="detail-sheet"><div class="detail-top"><img class="detail-photo" src="' +
      pinPhoto(row) +
      '" alt="' +
      e(photoAlt) +
      '" /><div class="detail-intro"><p class="detail-kicker">' +
      e(row.dataset_title || pinLabel(row.dataset_key)) +
      "</p><h1>" +
      e(row.name) +
      "</h1>" +
      (place ? '<p class="detail-place">' + e(place) + "</p>" : "") +
      (state.friendly
        ? '<p class="detail-caption">Typical picture, not a photo of this exact place.</p>'
        : "") +
      (status
        ? '<p class="detail-status">' + e(value(status)) + "</p>"
        : "") +
      '<label class="detail-compare"><input type="checkbox" data-compare="' +
      e(row.id) +
      '" ' +
      (state.selected.has(row.id) ? "checked" : "") +
      "> Compare</label></div></div>" +
      roadNote +
      (visible.length
        ? '<section class="detail-section"><div class="detail-rows">' +
          detailRows(rowsFor(state.friendly ? visible.slice(0, 4) : visible.slice(0, 8))) +
          "</div></section>"
        : "") +
      (more.length
        ? '<details class="detail-more"><summary>More details</summary><div class="detail-rows">' +
          detailRows(rowsFor(more)) +
          "</div></details>"
        : "") +
      (state.friendly
        ? ""
        : (row.quality_notes || [])
            .slice(0, 2)
            .map((note) => '<p class="warning detail-note">' + e(note) + "</p>")
            .join("")) +
      (row.latitude !== null
        ? '<div id="detail-map" aria-label="Map of this record"></div><div id="nearby-content"></div>'
        : '<p class="detail-note">Map location not supplied.</p>');
    if (!$("record-dialog").open) $("record-dialog").showModal();
    if (row.latitude !== null) {
      mountDetailMap(row.latitude, row.longitude, row.dataset_key);
      if ($("map-shell").offsetParent) revealPoint(row.latitude, row.longitude);
      await nearby(row.latitude, row.longitude, "nearby-content");
    } else clearDetailMap();
  } catch (error) {
    showError(error);
  }
}
async function nearby(lat, lng, target) {
  const result = await api("nearby", { lat, lng, radius: 50 });
  const items = (result.items || []).slice(0, 4);
  const block = items.length
    ? '<div class="detail-nearby"><p class="detail-nearby-label">Nearby · ' +
      e(String(result.radiusKm)) +
      " km</p><ul>" +
      items
        .map(
          (r) =>
            '<li><button type="button" class="quiet" data-open="' +
            e(r.id) +
            '">' +
            e(r.name) +
            "</button><span>" +
            Number(r.distance_km).toFixed(1) +
            " km</span></li>",
        )
        .join("") +
      "</ul></div>"
    : "";
  if ($(target)) $(target).innerHTML = block;
}
map.on("click", async (event) => {
  try {
    const { lat, lng } = event.latlng.wrap();
    state.pin = { lat, lng };
    $("map-coordinates").textContent =
      lat.toFixed(4) + "°, " + lng.toFixed(4) + "°";
    if (selectionMarker) map.removeLayer(selectionMarker);
    selectionMarker = L.circleMarker([lat, lng], {
      radius: 9,
      color: "#bd7525",
      fillOpacity: 0.2,
    }).addTo(map);
    $("context-label").textContent =
      "Selected map point · " + lat.toFixed(4) + ", " + lng.toFixed(4);
    content.innerHTML =
      heading(
        "Location selected",
        "What is near this point?",
        "Select a source record below to learn more. Distances are based on supplied coordinates.",
      ) +
      '<div class="journey"><span>1 · Location selected</span><span class="current">2 · Nearby on the map</span></div><div id="point-nearby">Finding nearby records…</div>';
    await nearby(lat, lng, "point-nearby");
  } catch (error) {
    showError(error);
  }
});
$("close-dialog").onclick = () => $("record-dialog").close();
$("record-dialog").addEventListener("close", clearDetailMap);
$("record-dialog").addEventListener("click", (event) => {
  if (event.target === $("record-dialog")) $("record-dialog").close();
});
$("tabs").onclick = (event) => {
  const b = event.target.closest("[data-view]");
  if (b) selectView(b.dataset.view);
};
$("search").onsubmit = (event) => {
  event.preventDefault();
  state.explore.q = $("query").value.trim();
  state.explore.listState = "";
  state.explore.focus = "";
  const box = $("explore-q");
  if (box) box.value = state.explore.q;
  if (state.view !== "home") selectView("home");
  else refreshExplore();
};
$("explore-q").addEventListener("input", () => {
  state.explore.q = $("explore-q").value;
  $("query").value = state.explore.q;
  state.explore.listState = "";
  if (state.explore.q.trim().length >= 2) finishStarter();
  clearTimeout(state.explore.timer);
  state.explore.timer = setTimeout(() => refreshExplore(), 250);
});
for (const key of [
  "dataset",
  "state",
  "district",
  "year",
  "crop",
  "season",
  "unit",
])
  $(key).onchange = () => {
    filters[key] = $(key).value;
    if (key === "dataset") {
      filters.crop = "";
      filters.season = "";
      filters.unit = "";
    }
    if (key === "state") {
      finishStarter();
      state.explore.areaPick += 1;
      filters.district = "";
      state.explore.listState = $(key).value;
      state.explore.showAllState = Boolean($(key).value);
      state.explore.focus = "";
      if ($(key).value) state.hiddenLayers.clear();
    }
    if (key === "district") {
      finishStarter();
      state.explore.areaPick += 1;
      state.explore.listState = filters.state;
      state.explore.showAllState = Boolean($(key).value || filters.state);
      state.explore.focus = "";
      if ($(key).value) state.hiddenLayers.clear();
    }
    state.offset = 0;
    state.fit = true;
    load();
  };
$("reset").onclick = () => {
  for (const k in filters) filters[k] = "";
  $("query").value = "";
  state.offset = 0;
  state.fit = true;
  state.hiddenLayers.clear();
  state.explore.listState = "";
  state.explore.showAllState = false;
  state.explore.focus = "";
  load();
};
$("refresh").onclick = () => load();
$("more-filters").onclick = () => {
  $("extra-filters").hidden = !$("extra-filters").hidden;
  setTimeout(() => map.invalidateSize(), 0);
};
$("map-fit").onclick = fitMap;
$("map-toggle").onclick = () => {
  state.floating = !state.floating;
  $("workspace").classList.toggle("floating", state.floating);
  $("map-toggle").textContent = state.floating ? "Dock map" : "Float map";
  if (!state.floating) {
    $("map-shell").style.left = "";
    $("map-shell").style.top = "";
    $("map-shell").style.bottom = "";
    $("map-shell").style.width = "";
    $("map-shell").style.height = "";
  }
  setTimeout(() => map.invalidateSize(), 80);
};
new ResizeObserver(() => map.invalidateSize()).observe($("map-shell"));
$("map-toolbar").onpointerdown = (event) => {
  if (!state.floating || event.target.closest("button")) return;
  event.preventDefault();
  const bar = $("map-toolbar"),
    shell = $("map-shell"),
    box = shell.getBoundingClientRect(),
    dx = event.clientX - box.left,
    dy = event.clientY - box.top;
  bar.setPointerCapture(event.pointerId);
  bar.onpointermove = (ev) => {
    shell.style.left =
      Math.max(0, Math.min(innerWidth - box.width, ev.clientX - dx)) + "px";
    shell.style.top =
      Math.max(0, Math.min(innerHeight - box.height, ev.clientY - dy)) + "px";
    shell.style.bottom = "auto";
  };
  bar.onpointerup = () => {
    bar.onpointermove = null;
    bar.onpointerup = null;
  };
};
$("map-legend").onchange = (event) => {
  const key = event.target.dataset.layer;
  if (!key) return;
  event.target.checked
    ? state.hiddenLayers.delete(key)
    : state.hiddenLayers.add(key);
  drawMap();
};
document.addEventListener("change", (event) => {
  const input = event.target;
  if (!input.dataset.compare) return;
  const id = input.dataset.compare;
  if (input.checked && state.selected.size >= 4) {
    input.checked = false;
    showError(new Error("Choose at most four records for comparison."));
    return;
  }
  input.checked ? state.selected.add(id) : state.selected.delete(id);
  $("compare-count").textContent = state.selected.size || "";
  document
    .querySelectorAll('[data-compare="' + id + '"]')
    .forEach((x) => (x.checked = state.selected.has(id)));
});
document.addEventListener("click", async (event) => {
  try {
    const openHost = event.target.closest("[data-open]");
    if (
      openHost?.dataset.open &&
      !event.target.closest("input, textarea, select, a, label")
    ) {
      await openRecord(openHost.dataset.open);
      return;
    }
  } catch (error) {
    showError(error);
    return;
  }
  const b = event.target.closest("button");
  if (!b) return;
  try {
    if (b.dataset.goto) {
      selectView(b.dataset.goto);
      return;
    }
    if (b.dataset.action === "choose") {
      $("filter-drawer").hidden = false;
      map.invalidateSize();
      return;
    }
    if (b.dataset.locate) {
      const r = await api("records/" + encodeURIComponent(b.dataset.locate));
      if (r.latitude !== null) {
        if ($("map-shell").offsetParent) revealPoint(r.latitude, r.longitude);
        content.insertAdjacentHTML(
          "afterbegin",
          '<div class="card" id="location-nearby">Loading nearby records…</div>',
        );
        await nearby(r.latitude, r.longitude, "location-nearby");
      }
      return;
    }
    if (b.dataset.start) {
      const keys = new Set((state.summary?.datasets || []).map((d) => d.key));
      if (b.dataset.start === "state") {
        const grid = $("atlas-state-grid");
        if (grid) grid.hidden = !grid.hidden;
        return;
      }
      if (b.dataset.start === "sites") {
        finishStarter();
        state.explore.task = "crop";
        state.explore.active = new Set(
          ["agrivoltaics"].filter((key) => keys.has(key)),
        );
        state.explore.reading = state.explore.active.has("agrivoltaics")
          ? "agrivoltaics"
          : [...state.explore.active][0] || "";
        state.explore.listState = "";
        state.explore.focus = "";
        filters.dataset = state.explore.reading;
        if ($("dataset")) $("dataset").value = filters.dataset;
        state.hiddenLayers = new Set(
          [...keys].filter((key) => key !== "agrivoltaics"),
        );
        state.offset = 0;
        state.fit = true;
        await load();
        return;
      }
      if (b.dataset.start === "browse") {
        finishStarter();
        const first = keys.has("agrivoltaics")
          ? "agrivoltaics"
          : [...keys][0] || "";
        state.explore.task = first === "agrivoltaics" ? "crop" : "";
        state.explore.active = new Set(first ? [first] : []);
        state.explore.reading = first;
        await refreshExplore();
        return;
      }
    }
    if (b.dataset.explore != null) {
      const raw = b.dataset.explore;
      const cut = raw.indexOf(":");
      const kind = cut < 0 ? raw : raw.slice(0, cut);
      const picked = decodeURIComponent(cut < 0 ? "" : raw.slice(cut + 1));
      const keys = new Set((state.summary?.datasets || []).map((d) => d.key));
      if (kind === "task") {
        finishStarter();
        const task = EXPLORE_TASKS.find((t) => t.id === picked);
        if (!task) return;
        state.explore.task = task.id;
        state.explore.active = new Set(task.layers.filter((k) => keys.has(k)));
        state.explore.reading = state.explore.active.has(task.reading)
          ? task.reading
          : [...state.explore.active][0] || "";
        state.explore.listState = "";
        state.explore.focus = "";
      } else if (kind === "layer") {
        finishStarter();
        state.explore.task = "";
        if (state.explore.active.has(picked)) state.explore.active.delete(picked);
        else state.explore.active.add(picked);
        if (!state.explore.active.has(state.explore.reading))
          state.explore.reading = [...state.explore.active][0] || "";
        state.explore.listState = "";
        state.explore.focus = "";
      } else if (kind === "read") {
        state.explore.reading = picked;
        state.explore.listState = "";
        state.explore.focus = "";
      } else if (kind === "state") {
        finishStarter();
        const pick = ++state.explore.areaPick;
        state.explore.focus = "";
        state.explore.listState = picked;
        state.explore.showAllState = Boolean(picked);
        filters.state = picked;
        filters.district = "";
        if ($("district")) $("district").value = "";
        if ($("state")) $("state").value = picked;
        if (picked) state.hiddenLayers.clear();
        state.offset = 0;
        state.fit = true;
        await load();
        if (pick !== state.explore.areaPick) return;
        if (picked) zoomToState(picked);
        else {
          clearStateHighlight();
          fitIndiaReference();
        }
        return;
      } else if (kind === "open") {
        state.explore.focus = state.explore.focus === picked ? "" : picked;
        const last = state.explore.last;
        const row = last?.page?.items?.find((item) => item.id === state.explore.focus);
        if (selectionMarker) {
          map.removeLayer(selectionMarker);
          selectionMarker = null;
        }
        if (row?.latitude != null && row?.longitude != null) {
          selectionMarker = L.marker([row.latitude, row.longitude], {
            icon: pinIcon(row.dataset_key, true),
            zIndexOffset: 900,
          }).addTo(map);
          selectionMarker.bindPopup(pinCard(row), pinPopup).openPopup();
          revealPoint(row.latitude, row.longitude);
        }
        if (last?.mode === "search") paintSearch(last.page);
        else if (last?.mode === "layer")
          paintLayer(last.key, last.facet, last.page);
        return;
      }
      await refreshExplore();
      return;
    }
    if (b.dataset.dataset) {
      filters.dataset = b.dataset.dataset;
      filters.crop = "";
      filters.season = "";
      filters.unit = "";
      state.fit = true;
      selectView("explore");
      return;
    }
    if (b.dataset.page) {
      state.offset = Math.max(
        0,
        state.offset + (b.dataset.page === "next" ? 50 : -50),
      );
      await load();
      $("panel").scrollTop = 0;
      return;
    }
    if (b.id === "clear-compare") {
      state.selected.clear();
      $("compare-count").textContent = "";
      render();
    }
    if (b.id === "download-page") {
      const rows = state.page.items,
        fields = [...new Set(rows.flatMap((r) => Object.keys(r.raw)))];
      const csvCell = (v) =>
        '"' +
        String(v ?? "")
          .replace(/^[=+\-@\t\r]/, "'$&")
          .replace(/"/g, '""') +
        '"';
      const csv = [
        fields.map(csvCell).join(","),
        ...rows.map((r) => fields.map((f) => csvCell(r.raw[f])).join(",")),
      ].join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      );
      a.download = "wp1-current-page.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  } catch (error) {
    showError(error);
  }
});
document.addEventListener("submit", async (event) => {
  if (event.target.id !== "shading-form") return;
  event.preventDefault();
  try {
    const data = Object.fromEntries(
      [...new FormData(event.target)].map(([k, v]) => [k, Number(v)]),
    );
    const result = await api(
      "shading",
      {},
      { method: "POST", body: JSON.stringify(data) },
    );
    document.querySelectorAll(".journey span").forEach((span, index) => {
      span.classList.toggle("current", index === 1);
    });
    $("shading-result").innerHTML =
      '<article class="card"><h2>What your layout means</h2><div id="array-illustration"></div><dl><dt>Cross-section shadow length</dt><dd>' +
      e(
        result.shadowLength === null
          ? "Unavailable"
          : result.shadowLength.toFixed(2) + " m",
      ) +
      "</dd><dt>Row-pitch shadow fraction</dt><dd>" +
      e(
        result.coverage === null
          ? "Unavailable"
          : (result.coverage * 100).toFixed(1) + "%",
      ) +
      "</dd></dl>" +
      (result.coverage !== null
        ? '<div class="bar"><span style="width:' +
          result.coverage * 100 +
          '%"></span></div>'
        : "") +
      '<p class="muted">' +
      e(result.notice) +
      "</p></article>";
    drawArray(result);
  } catch (error) {
    showError(error);
  }
});
const startParams = new URLSearchParams(location.search);
for (const key of ["state", "district", "q", "dataset"]) {
  const valueFromLink = startParams.get(key);
  if (valueFromLink) filters[key] = valueFromLink;
}
if (filters.q && $("query")) $("query").value = filters.q;
function loadingHtml() {
  return (
    '<div class="atlas-loading" aria-hidden="true"><span></span><span></span><span></span></div>' +
    '<p class="inspire-empty">Loading source records…</p>'
  );
}
function applyLayout() {
  document.body.classList.add("atlas-modern");
  document.body.classList.toggle("atlas-friendly", state.friendly);
  const button = $("layout-toggle");
  if (button)
    button.textContent = state.friendly ? "Use original layout" : "Try simpler layout";
}
applyLayout();
const initial = location.hash.slice(1);
if (
  [...$("tabs").querySelectorAll("[data-view]")].some(
    (x) => x.dataset.view === initial,
  )
)
  state.view = initial;
function revealTab(button) {
  const nav = $("tabs");
  if (!button || !nav) return;
  const left = button.offsetLeft;
  const right = left + button.offsetWidth;
  if (left < nav.scrollLeft) nav.scrollLeft = Math.max(0, left - 16);
  else if (right > nav.scrollLeft + nav.clientWidth)
    nav.scrollLeft = right - nav.clientWidth + 16;
}
document.querySelectorAll("#tabs button").forEach((b) => {
  const on = b.dataset.view === state.view;
  b.classList.toggle("active", on);
  if (on) revealTab(b);
});
if ($("explore-shell")) $("explore-shell").hidden = state.view !== "home";
if (content) content.hidden = state.view === "home";
load();

function toggleFilters(open) {
  $("filter-drawer").hidden = !open;
  map.invalidateSize();
  if (open) $("state").focus();
}
$("choose-location").onclick = () => toggleFilters(true);
$("change-location").onclick = () => toggleFilters(true);
$("layout-toggle").onclick = () => {
  state.friendly = !state.friendly;
  localStorage.setItem("atlas-layout", state.friendly ? "friendly" : "original");
  if (state.friendly) {
    state.starterDone = false;
    localStorage.removeItem("atlas-starter");
    state.explore.ready = false;
  } else {
    finishStarter();
    state.explore.ready = false;
  }
  applyLayout();
  if (state.summary) load();
  if (state.lastRecordId && $("record-dialog").open) openRecord(state.lastRecordId);
};
$("share-place").onclick = async () => {
  const params = new URLSearchParams();
  for (const key of ["state", "district", "q", "dataset"])
    if (filters[key]) params.set(key, filters[key]);
  const link =
    location.origin +
    location.pathname +
    (params.toString() ? "?" + params : "") +
    location.hash;
  try {
    await navigator.clipboard.writeText(link);
    $("share-place").textContent = "Link copied";
  } catch {
    $("share-place").textContent = "Copy from the address bar";
  }
  setTimeout(() => {
    if ($("share-place")) $("share-place").textContent = "Copy link";
  }, 1600);
};
document.addEventListener("click", (event) => {
  const phone = event.target.closest(".reveal-phone");
  if (!phone) return;
  event.preventDefault();
  event.stopPropagation();
  phone.replaceWith(document.createTextNode(phone.dataset.phone || ""));
});
$("close-filters").onclick = () => {
  toggleFilters(false);
  if (filters.state && state.view === "home") selectView("district");
};
$("help-toggle").onclick = () => $("help-dialog").showModal();
$("close-help").onclick = () => $("help-dialog").close();
function drawArray(result) {
  const node = $("array-illustration");
  if (!node) return;
  const p = result.inputs,
    rad = Math.PI / 180,
    scale = 220 / Math.max(p.pitch, p.width, 1),
    h = Math.min(95, p.height * scale),
    w = p.width * scale,
    x = 40,
    y = 140 - h,
    dx = w * Math.cos(p.tilt * rad),
    dy = w * Math.sin(p.tilt * rad),
    shadow =
      result.shadowLength === null
        ? 0
        : Math.min(270, result.shadowLength * scale);
  node.innerHTML =
    '<svg role="img" aria-label="Cross-section of your panel height, tilt and ground shadow" viewBox="0 0 360 185"><path d="M15 142H345" stroke="#b6c8b9" stroke-width="3"/><path d="M40 140H' +
    (40 + shadow) +
    '" stroke="#bfca9c" stroke-width="9"/><path d="M' +
    x +
    " 140V" +
    y +
    '" stroke="#82998c" stroke-width="4"/><path d="M' +
    x +
    " " +
    y +
    "L" +
    (x + dx) +
    " " +
    (y - dy) +
    '" stroke="#17764f" stroke-width="9"/><text x="20" y="174" fill="#667970" font-size="11">Side view · supplied design inputs · ground shadow in pale green</text></svg>';
}

let layoutRefresh;
document.addEventListener("input", (event) => {
  if (!event.target.closest("#shading-form")) return;
  const form = $("shading-form");
  clearTimeout(layoutRefresh);
  if (!$("shading-result")?.textContent || !form.checkValidity()) return;
  layoutRefresh = setTimeout(
    () =>
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    450,
  );
});

const navSymbols = {
  projects:
    '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
  shading: '<path d="M4 15l4-8h12l-4 8H4zm3 0-1 5m8-5-1 5M10 7l-3 8m9-8-3 8"/>',
  compare:
    '<path d="M7 3v18M17 3v18M3 8h8m2 8h8"/><circle cx="7" cy="8" r="2"/><circle cx="17" cy="16" r="2"/>',
  knowledge: '<path d="M3 5h6l3 2 3-2h6v14h-6l-3 2-3-2H3V5zm9 2v14"/>',
};
const navToggle = $("navToggle");
const mobileMenu = $("mobileMenu");
if (navToggle && mobileMenu) {
  const setMenu = (open) => {
    mobileMenu.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", open ? "true" : "false");
  };
  navToggle.onclick = () => setMenu(!mobileMenu.classList.contains("is-open"));
  $("mobileMenuClose").onclick = () => setMenu(false);
  mobileMenu.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });
}

for (const button of document.querySelectorAll("#tabs [data-view]")) {
  const paths = navSymbols[button.dataset.view];
  if (paths)
    button.insertAdjacentHTML(
      "afterbegin",
      '<svg class="nav-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
        paths +
        "</svg>",
    );
}

function locationSections(counts, datasets) {
  const groups = [
    ["Projects", "What projects are here?", "Site register"],
    ["Agriculture", "What is grown here?", "Crop production"],
    [
      "Markets",
      "Where are markets and facilities?",
      "FPOs, mandis & cold chains",
    ],
    ["Livestock", "What livestock information is available?", "Egg production"],
    [
      "Source review",
      "What needs source review?",
      "File and field mismatch",
    ],
  ];
  return (
    '<div class="location-sections">' +
    groups
      .map(([theme, question, caption], index) => {
        const source = datasets.filter((d) => d.theme === theme);
        const matches = source
          .map((d) => ({ d, c: counts.find((c) => c.dataset_key === d.key) }))
          .filter((x) => x.c && x.c.records > 0);
        const count = matches.reduce((a, x) => a + x.c.records, 0);
        return (
          '<details class="location-section" ' +
          (index === 0 ? "open" : "") +
          '><summary><span class="section-number">' +
          String(index + 1).padStart(2, "0") +
          "</span><span><strong>" +
          e(question) +
          "</strong><small>" +
          e(caption) +
          '</small></span><span class="section-total">' +
          count.toLocaleString() +
          '</span></summary><div class="section-body">' +
          (matches.length
            ? matches
                .map(
                  ({ d, c }) =>
                    '<div class="source-row"><div><strong>' +
                    e(d.title) +
                    "</strong><span>" +
                    c.records.toLocaleString() +
                    " source records · " +
                    c.mapped +
                    ' mapped</span></div><button data-dataset="' +
                    e(d.key) +
                    '" aria-label="View ' +
                    e(d.title) +
                    '">View →</button></div>',
                )
                .join("")
            : '<p class="muted">No matching source records for this location.</p>') +
          "</div></details>"
        );
      })
      .join("") +
    '<details class="coverage-note"><summary>What is missing?</summary><p>Electrical feeders and substations, field-level weather and livestock-feeder locations were not included in the supplied files. Records without coordinates remain available in tables.</p></details></div>'
  );
}

function mapControl(id, text) {
  let button = $(id);
  if (!button) {
    button = document.createElement("button");
    button.id = id;
    button.type = "button";
    button.textContent = text;
    $("map-toolbar").append(button);
  }
  return button;
}
function playEnter(node) {
  if (!node) return;
  node.classList.remove("iaa-enter");
  void node.offsetWidth;
  node.classList.add("iaa-enter");
}
for (const id of ["explore-dynamic", "content"]) {
  const node = $(id);
  if (!node) continue;
  new MutationObserver(() => playEnter(node)).observe(node, { childList: true });
}
const placeLabel = $("context-label");
if (placeLabel) {
  new MutationObserver(() => playEnter(placeLabel)).observe(placeLabel, {
    characterData: true,
    childList: true,
    subtree: true,
  });
}
mapControl("map-basemap", "Satellite").onclick = () => setSatellite(true);
if ($("map-streets")) $("map-streets").onclick = () => setSatellite(false);
loadPortalBasemap();
map.on("zoomend", () => {
  if (state.points.length) drawMap();
});
