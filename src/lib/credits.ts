/**
 * What Tropos is made with, as each source asks to be credited: Settings >
 * Support & legal > Credits and licences. The short credits stay where the
 * data is shown (the map's corner, a food result, the weather); these are
 * the ones too long for there.
 */

export interface Credit {
  name: string;
  /** What it is in Tropos, and the licence it comes under. */
  line: string;
  href: string;
}

export const MAP_CREDITS: readonly Credit[] = [
  {
    name: "OpenFreeMap",
    line: "The maps, © OpenMapTiles",
    href: "https://openfreemap.org",
  },
  {
    name: "OpenStreetMap",
    line: "The map data, under the Open Database Licence",
    href: "https://www.openstreetmap.org/copyright",
  },
];

export const FOOD_AND_WEATHER_CREDITS: readonly Credit[] = [
  {
    name: "Open Food Facts",
    line: "Food data, under the Open Database Licence, and product photos, under CC BY-SA",
    href: "https://world.openfoodfacts.org",
  },
  {
    name: "MET Norway",
    line: "Weather data, under CC BY 4.0",
    href: "https://www.met.no/en",
  },
];

/** The hills in the 3D flyover (`applyFlyoverTerrain`), in the words the
 *  tiles' own page asks for:
 *  https://github.com/tilezen/joerd/blob/master/docs/attribution.md
 *  The tiles cover the world, so every source is named. */
export const ELEVATION_CREDITS: readonly string[] = [
  "ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736",
  "Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017",
  "Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich",
  "Canada terrain data contains information licensed under the Open Government Licence – Canada",
  "Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers",
  "Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration",
  "Mexico terrain data source: INEGI, Continental relief, 2016",
  "New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)",
  "Norway terrain data © Kartverket",
  "United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved",
  "United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey",
];
