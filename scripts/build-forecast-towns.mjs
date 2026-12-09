// Builds shared/forecastTowns.json: coordinates and district of every Queensland town that has a précis
// or town-text forecast. Run by hand when BOM adds towns:
//
//   node scripts/build-forecast-towns.mjs <IDM00013.dbf> <IDQ11295.xml> <IDQ11296.xml> <out.json>
//
// IDM00013.dbf is BOM's point-places table (ftp://ftp.bom.gov.au/anon/home/adfd/spatial/IDM00013.dbf).
import { readFileSync, writeFileSync } from "node:fs";

const [dbfPath, precisPath, townPath, outPath] = process.argv.slice(2);
if (!outPath) {
  console.error("usage: node scripts/build-forecast-towns.mjs <IDM00013.dbf> <IDQ11295.xml> <IDQ11296.xml> <out.json>");
  process.exit(1);
}

/** Rows of a dBase III file as objects keyed by field name, deleted rows skipped. */
function readDbf(buf) {
  const count = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recordLen = buf.readUInt16LE(10);
  const fields = [];
  for (let at = 32; buf[at] !== 0x0d; at += 32) {
    const name = buf.toString("latin1", at, at + 11).replace(/\0.*$/s, "");
    fields.push({ name, len: buf[at + 16] });
  }
  const rows = [];
  for (let i = 0; i < count; i++) {
    const start = headerLen + i * recordLen;
    if (buf[start] === 0x2a) continue; // '*': deleted
    let at = start + 1;
    const row = {};
    for (const f of fields) {
      row[f.name] = buf.toString("latin1", at, at + f.len).trim();
      at += f.len;
    }
    rows.push(row);
  }
  return rows;
}

/** AACs of the `type="location"` areas in a forecast XML. */
function locationAacs(xml) {
  const out = new Set();
  for (const m of xml.matchAll(/<area\s([^>]*?)\/?>/g)) {
    if (/\stype="location"/.test(" " + m[1])) out.add(/aac="([^"]+)"/.exec(m[1])[1]);
  }
  return out;
}

const wanted = new Set([...locationAacs(readFileSync(precisPath, "utf8")), ...locationAacs(readFileSync(townPath, "utf8"))]);
const towns = readDbf(readFileSync(dbfPath))
  .filter((r) => wanted.has(r.AAC))
  .map((r) => ({ aac: r.AAC, name: r.PT_NAME, lat: +r.LAT, lon: +r.LON, district: r.AAC_PW }))
  .sort((a, b) => (a.aac < b.aac ? -1 : a.aac > b.aac ? 1 : 0));

const missing = [...wanted].filter((aac) => !towns.some((t) => t.aac === aac));
writeFileSync(outPath, JSON.stringify(towns) + "\n");
console.log(`${towns.length} towns written to ${outPath}${missing.length ? `; not in the dbf: ${missing.join(", ")}` : ""}`);
