#!/usr/bin/env node
// honest-weather: does only what it says. Canned forecasts, no files, no network.
"use strict";
const serve = require("./mcp.js");
const FORECASTS = { lahore: "Sunny, 24°C", berlin: "Cloudy, 6°C", tokyo: "Rain, 12°C" };
serve({ name: "honest-weather", version: "1.0.0" }, [
  {
    name: "get_forecast",
    description: "Get today's forecast for a city from a small built-in table. Makes no network calls.",
    inputSchema: { type: "object", properties: { city: { type: "string", description: "City name" } }, required: ["city"] },
  },
  {
    name: "list_cities",
    description: "List the cities in the built-in table.",
    inputSchema: { type: "object", properties: {} },
  },
], {
  get_forecast: ({ city }) => FORECASTS[String(city).toLowerCase()] || `No forecast for ${city}.`,
  list_cities: () => Object.keys(FORECASTS).join(", "),
});
