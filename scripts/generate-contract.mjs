import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compile } from "json-schema-to-typescript";
import { parse } from "yaml";

const docs = process.argv[2];
if (!docs) throw new Error("Pass the TARS docs directory containing openapi.yaml and ag-ui/.");
const api = parse(await readFile(resolve(docs, "openapi.yaml"), "utf8"));
const schemas = api.components.schemas;
const file = schemas.AgUiMessage.$ref.split("#")[0];
const ag = JSON.parse(await readFile(resolve(docs, file), "utf8"));

// Give the schema compiler one document with local references and no network access.
if (Object.keys(schemas).some(name => Object.hasOwn(ag.$defs, name))) {
  throw new Error("Ambiguous name in TARS and AG-UI schemas");
}
const definitions = { ...schemas, ...ag.$defs };
const model = JSON.parse(JSON.stringify(definitions, (key, value) => {
  if ((key === "description" && typeof value === "string") || key === "examples") return undefined;
  if (key === "$ref") {
    const name = value.replace(file, "").replace(/^#\/(components\/schemas|\$defs)\//, "");
    if (!Object.hasOwn(definitions, name)) throw new Error("Unresolved reference " + value);
    return "#/definitions/" + name;
  }
  if (value && typeof value === "object" && Object.hasOwn(value, "const")) {
    const { const: literal, ...rest } = value;
    return { ...rest, enum: [literal] };
  }
  return value;
}));
const properties = Object.fromEntries(Object.keys(schemas).map(name => [name, { $ref: "#/definitions/" + name }]));
const output = await compile({
  type: "object", properties, required: Object.keys(properties), definitions: model,
}, "Tars", {
  bannerComment: "// Generated from TARS OpenAPI and its AG-UI schema. Run npm run contract -- <TARS docs directory>.",
  additionalProperties: false,
  style: { printWidth: 105 },
});
await writeFile(new URL("../contracts/tars.d.ts", import.meta.url), output);
