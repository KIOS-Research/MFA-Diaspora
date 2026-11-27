import L from "leaflet";
import maplibregl from "maplibre-gl";
import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { Protocol } from "pmtiles";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { basemap } from "./style.js";

const summary = document.querySelector("#summary");
const overviewButton = document.querySelector("#overview");
const search = document.querySelector("#site-search");
const siteList = document.querySelector("#sites");
const attribution = [
  '© <a href="https://openmaptiles.org/">OpenMapTiles</a>',
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  '<a href="https://openfreemap.org/">OpenFreeMap</a>',
].join(" · ");

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  return response.json();
}

async function start() {
  const manifest = await fetchJson(`${import.meta.env.BASE_URL}manifest.json`);
  const [points, coverage] = await Promise.all([
    fetchJson(manifest.points_url),
    fetchJson(manifest.coverage_url),
  ]);
  const footprints = new Map(coverage.features.map((item) => [item.properties.id, item]));
  const map = L.map("map", { attributionControl: false, worldCopyJump: true });
  L.control.attribution({ prefix: false }).addAttribution(attribution).addTo(map);
  maplibregl.addProtocol("pmtiles", new Protocol().tile);

  // The Leaflet bridge uses MapLibre's 512-pixel zoom scale, one below Leaflet's.
  const overviewMin = manifest.world.minzoom + 1;
  const overviewMax = manifest.world.maxzoom + 1;
  const detailMin = manifest.detail.minzoom + 1;
  const detailMax = Math.max(20, manifest.detail.maxzoom + 1);
  map.setView([17, 0], overviewMin);
  map.setMinZoom(overviewMin);
  map.setMaxZoom(overviewMax);
  const basemapLayer = maplibreGL({ style: basemap(manifest.world, false) }).addTo(map);
  basemapLayer.getMaplibreMap().on("error", (event) => {
    console.error("Basemap:", event.error || event);
  });

  const markers = L.layerGroup().addTo(map);
  const highlight = L.geoJSON(null, {
    style: { color: "#006a63", weight: 2, dashArray: "5 5", fill: false, interactive: false },
  }).addTo(map);
  let selected = null;

  function changeView(center, zoom, min, max) {
    map.setMinZoom(Math.min(min, map.getMinZoom()));
    map.setMaxZoom(Math.max(max, map.getMaxZoom()));
    map.setView(center, zoom, { animate: false });
    map.setMinZoom(min);
    map.setMaxZoom(max);
  }

  function updateSelection(id) {
    selected = id;
    overviewButton.disabled = !id;
    for (const button of siteList.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.site === id));
    }
  }

  function openSite(point) {
    const { id, name } = point.properties;
    const [lon, lat] = point.geometry.coordinates;
    if (selected === null) basemapLayer.getMaplibreMap().setStyle(basemap(manifest.detail, true), { diff: false });
    changeView([lat, lon], Math.max(detailMin, 17), detailMin, detailMax);
    highlight.clearLayers();
    highlight.addData(footprints.get(id));
    updateSelection(id);
    summary.textContent = `${name} · ${manifest.radius_m} m radius`;
  }

  function overview() {
    if (selected !== null) basemapLayer.getMaplibreMap().setStyle(basemap(manifest.world, false), { diff: false });
    changeView([17, 0], overviewMin, overviewMin, overviewMax);
    highlight.clearLayers();
    updateSelection(null);
    summary.textContent = `${manifest.site_count} ${manifest.site_count === 1 ? "site" : "sites"}`;
  }

  function populateList() {
    const fragment = document.createDocumentFragment();
    const query = search.value.trim().toLowerCase();
    for (const point of points.features) {
      const { id, name } = point.properties;
      if (query && !`${name} ${id}`.toLowerCase().includes(query)) continue;
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.site = id;
      button.textContent = name;
      button.setAttribute("aria-pressed", String(id === selected));
      button.addEventListener("click", () => openSite(point));
      row.append(button);
      fragment.append(row);
    }
    if (fragment.childElementCount === 0) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "No matching sites";
      fragment.append(empty);
    }
    siteList.replaceChildren(fragment);
  }

  for (const point of points.features) {
    const [lon, lat] = point.geometry.coordinates;
    const label = document.createElement("span");
    label.textContent = point.properties.name;
    L.circleMarker([lat, lon], {
      radius: 6, color: "#ffffff", weight: 2, fillColor: "#00776f", fillOpacity: 1,
    }).bindTooltip(label).on("click", () => openSite(point)).addTo(markers);
  }
  search.disabled = false;
  search.addEventListener("input", populateList);
  overviewButton.addEventListener("click", overview);
  populateList();
  overview();
}

start().catch((error) => {
  console.error(error);
  summary.textContent = "Map data could not be loaded.";
});
