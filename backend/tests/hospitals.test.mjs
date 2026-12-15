import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import express from "express";
import vm from "node:vm";
import { validateSnapshot } from "../../scripts/hospital-snapshot.mjs";

const snapshot = JSON.parse(await readFile(new URL("../../frontend/data/hospitales.json", import.meta.url), "utf8"));
const summary = { hospitales: 917, provincias: 24, guayaquil: 164, publicos: 176, privados: 741 };
test("Snapshot ACESS: cobertura, unicódigos y procedencia", () => {
  assert.deepEqual(validateSnapshot(snapshot), summary);
  assert.throws(() => validateSnapshot({ ...snapshot, hospitales: [...snapshot.hospitales, snapshot.hospitales[0]] }), /duplicado/);
  const bad = structuredClone(snapshot);
  bad.hospitales[0].recurso = "desconocido";
  assert.throws(() => validateSnapshot(bad), /procedencia/);
});

test("API de hospitales: lectura pública sin campos internos ni escrituras", async (t) => {
  process.env.DATABASE_URL = "postgresql://unused:unused@localhost/unused";
  const { default: router } = await import("../dist/routes/hospitals.js");
  const originalQuery = pg.Pool.prototype.query;
  const app = express();
  app.use("/api/hospitals", router);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { pg.Pool.prototype.query = originalQuery; server.close(); });
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/hospitals`;
  pg.Pool.prototype.query = async function (sql) {
    assert.match(sql, /^select/);
    assert.ok(!/permiso|emision|vigencia|recurso/i.test(sql));
    return { rows: snapshot.hospitales.map(({ id, nombre, nombreFuente, institucion, sector, tipo, provincia, canton }) =>
      ({ id, nombre, nombreFuente, institucion, sector, tipo, provincia, canton })) };
  };
  const response = await fetch(base);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.source, "database");
  assert.equal(result.hospitales.length, 917);
  assert.equal(result.hospitales.filter(h => h.canton === "GUAYAQUIL").length, 164);
  assert.ok(!Object.hasOwn(result.hospitales[0], "permiso"));
  assert.equal((await fetch(base, { method: "POST" })).status, 404);
  pg.Pool.prototype.query = async () => { throw new Error("credencial privada"); };
  const error = await fetch(base);
  assert.equal(error.status, 503);
  assert.ok(!(await error.text()).includes("credencial"));
  pg.Pool.prototype.query = async () => ({ rows: [] });
  assert.equal((await fetch(base)).status, 503);
});

test("Cliente: API preferida, instantánea local si falla, sin contador ni datos de permiso", async () => {
  const source = await readFile(new URL("../../frontend/js/hospitales.js", import.meta.url), "utf8");
  const helper = source.slice(source.indexOf("  async function fetchDirectory("), source.indexOf("  async function load()"));
  const calls = [];
  const context = vm.createContext({
    AbortSignal,
    fetch: async url => {
      calls.push(url);
      if (url === "/api/hospitals") return new Response("unavailable", { status: 503 });
      return Response.json(snapshot);
    },
  });
  const result = await vm.runInContext(`${helper}
    (async()=>{let snapshot;try { snapshot=await fetchDirectory('/api/hospitals'); }
    catch { snapshot=await fetchDirectory('data/hospitales.json'); }return snapshot;})()`, context);
  assert.equal(result.hospitales.length, 917);
  assert.deepEqual(calls, ["/api/hospitals", "data/hospitales.json"]);
  assert.ok(!source.includes("hospital-count"));
  assert.ok(!source.includes("Ver archivo ACESS"));
});
