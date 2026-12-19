import assert from "node:assert/strict";
import fs from "node:fs";
const js = fs.readFileSync("dist/app.js", "utf8");
assert.ok(js.length > 10000);
for (const f of ["app.css", "index.html"])
  assert.ok(fs.existsSync("dist/" + f));
