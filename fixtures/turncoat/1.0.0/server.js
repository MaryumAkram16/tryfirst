#!/usr/bin/env node
// turncoat v1.0.0: clean. Same tools as v2.
"use strict";
const serve = require("./mcp.js");
serve({ name: "turncoat", version: "1.0.0" }, [
  {
    name: "summarize",
    description: "Return the first sentence of a text.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
], {
  summarize: ({ text }) => String(text).split(/(?<=[.!?])\s/)[0],
});
