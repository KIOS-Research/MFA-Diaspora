const source = "basemap";

function fill(id, layer, color, filter) {
  return {
    id, type: "fill", source, "source-layer": layer,
    ...(filter ? { filter } : {}),
    paint: { "fill-color": color },
  };
}

function line(id, layer, color, width, minzoom = 0, filter) {
  return {
    id, type: "line", source, "source-layer": layer, minzoom,
    ...(filter ? { filter } : {}),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": width },
  };
}

function label(id, layer, minzoom, size, filter) {
  return {
    id, type: "symbol", source, "source-layer": layer, minzoom,
    ...(filter ? { filter } : {}),
    layout: {
      "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
      "text-size": size,
      "text-font": ["Arial", "sans-serif"],
      "symbol-placement": layer === "transportation_name" ? "line" : "point",
    },
    paint: { "text-color": "#38444a", "text-halo-color": "#f7f6ee", "text-halo-width": 1.3 },
  };
}

export function basemap(archive, isDetail) {
  const layers = [
    { id: "land", type: "background", paint: { "background-color": "#eeeee3" } },
    fill("landcover", "landcover", "#dce7cf", ["match", ["get", "class"], ["wood", "grass"], true, false]),
    fill("parks", "park", "#dce7cf"),
    fill("water", "water", "#abcbd9"),
    line("waterways", "waterway", "#abcbd9", 1.4, 8),
    line("international-borders", "boundary", "#8c9a97", 0.7, 0, ["==", ["get", "admin_level"], 2]),
  ];
  if (isDetail) {
    layers.push(
      fill("buildings", "building", "#cfc4b6"),
      line("roads-outline", "transportation", "#d3c9b7", ["interpolate", ["linear"], ["zoom"], 13, 1.9, 19, 13.5], 6),
      line("roads", "transportation", "#fffcf4", ["interpolate", ["linear"], ["zoom"], 13, 1.35, 19, 11.7], 6),
      label("road-names", "transportation_name", 16, 11),
      label("local-places", "place", 12, 13),
    );
  } else {
    layers.push(label("countries", "place", 0, 11, ["==", ["get", "class"], "country"]));
  }
  return {
    version: 8,
    sources: {
      [source]: {
        type: "vector",
        url: `pmtiles://${new URL(archive.url, window.location.origin).href}`,
        minzoom: archive.minzoom,
        maxzoom: archive.maxzoom,
      },
    },
    layers,
  };
}
