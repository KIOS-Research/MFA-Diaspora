import maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import { basemap } from "./style.js";

const TILE_SIZE = 256;
const protocol = new Protocol();
maplibregl.setWorkerCount(2);
maplibregl.addProtocol("pmtiles", protocol.tile);

let map;
const errors = [];
const crop = document.createElement("canvas");
crop.width = TILE_SIZE;
crop.height = TILE_SIZE;
const context = crop.getContext("2d");

window.configureRaster = (archive, detail, frame) => {
  map?.remove();
  errors.length = 0;
  const style = basemap(archive, detail);
  style.transition = { duration: 0, delay: 0 };
  map = new maplibregl.Map({
    container: "map",
    style,
    center: frame.center,
    zoom: frame.zoom,
    minZoom: -1,
    maxZoom: 22,
    interactive: false,
    attributionControl: false,
    fadeDuration: 0,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });
  map.on("error", (event) => errors.push(event.error?.message || String(event.error)));
};

window.renderRaster = (frame) => {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      map.off("idle", ready);
      reject(new Error(errors.join("; ") || "Timed out waiting for the map to load the tile group."));
    }, 30000);

    function ready() {
      clearTimeout(timeout);
      const center = map.getCenter();
      if (errors.length) {
        reject(new Error(errors.join("; ")));
        return;
      }
      if (Math.abs(map.getZoom() - frame.zoom) > 1e-8
          || Math.abs(center.lng - frame.center[0]) > 1e-7
          || Math.abs(center.lat - frame.center[1]) > 1e-7) {
        reject(new Error(`Map camera constrained while rendering z${frame.zoom + 1}.`));
        return;
      }
      const canvas = map.getCanvas();
      try {
        const images = frame.tiles.map(({ left, top }) => {
          context.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          context.drawImage(canvas, left, top, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
          return crop.toDataURL("image/png").split(",", 2)[1];
        });
        resolve(images);
      } catch (error) {
        reject(error);
      }
    }

    map.once("idle", ready);
    map.resize();
    map.jumpTo({ center: frame.center, zoom: frame.zoom });
    map.triggerRepaint();
  });
};
