import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import express from "express";
import { requestGemini, GeminiRequestError } from "../dist/services/gemini-request.js";
import { isEcuadorDisease } from "../dist/services/ecuador-scope.js";

const endpoint = "https://example.invalid/gemini";

test("ALBA sin servicio: muestra error de conexión sin llamar al modelo", async (t) => {
  process.env.GEMINI_API_KEY = "test-not-real";
  process.env.DATABASE_URL = "postgresql://unused:unused@localhost/unused";
  const { default: assistantRouter } = await import("../dist/routes/assistant.js");
  const { config } = await import("../dist/config.js");
  assert.equal(config.assistantEnabled, true);
  config.assistantEnabled = false;
  t.after(() => { config.assistantEnabled = true; });
  const originalFetch = globalThis.fetch;
  let modelCalls = 0;
  globalThis.fetch = async () => { modelCalls++; throw new Error("No debe llamar al modelo"); };
  const app = express();
  app.use(express.json());
  app.use("/api/assistant", assistantRouter);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { globalThis.fetch = originalFetch; server.close(); });
  await new Promise(resolve => server.once("listening", resolve));
  const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Información sobre dengue", ageRange: "18-39", history: [] }),
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "No se pudo conectar con el servicio de IA. Inténtalo más tarde.");
  assert.equal(modelCalls, 0);
});
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const modelReply = (overrides = {}) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
  scope: "ecuador", requestedDisease: null, orientation: "Orientación educativa para Ecuador.", actions: [], warnings: [], question: null,
  quickReplies: [], urgency: "baja", relatedDisease: null, suggestedDiseases: [], discoveredDisease: null, ...overrides,
}) }] } }] });

test("Transporte Gemini: reintentos limitados, sin invocar escrituras", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  await t.test("503 temporal seguido de éxito", async () => {
    let calls = 0; globalThis.fetch = async () => ++calls === 1 ? json({}, 503) : json({ ok: true });
    assert.deepEqual(await requestGemini(endpoint, {}), { ok: true }); assert.equal(calls, 2);
  });
  await t.test("fallo de red seguido de éxito", async () => {
    let calls = 0; globalThis.fetch = async () => { if (++calls === 1) throw new TypeError("fetch failed"); return json({ ok: true }); };
    assert.deepEqual(await requestGemini(endpoint, {}), { ok: true }); assert.equal(calls, 2);
  });
  await t.test("JSON inválido seguido de éxito", async () => {
    let calls = 0; globalThis.fetch = async () => ++calls === 1 ? new Response("not json") : json({ ok: true });
    assert.deepEqual(await requestGemini(endpoint, {}), { ok: true }); assert.equal(calls, 2);
  });
  await t.test("error permanente no se reintenta", async () => {
    let calls = 0; globalThis.fetch = async () => { calls++; return json({}, 403); };
    await assert.rejects(requestGemini(endpoint, {}), e => e.code === "GEMINI_CONFIGURATION"); assert.equal(calls, 1);
  });
  await t.test("429 con espera larga no ignora Retry-After", async () => {
    let calls = 0; globalThis.fetch = async () => { calls++; return json({}, 429, { "Retry-After": "30" }); };
    await assert.rejects(requestGemini(endpoint, {}), e => e.code === "GEMINI_BUSY"); assert.equal(calls, 1);
  });
  await t.test("solo dos intentos ante saturación persistente", async () => {
    let calls = 0; globalThis.fetch = async () => { calls++; return json({}, 503); };
    await assert.rejects(requestGemini(endpoint, {}), e => e.code === "GEMINI_BUSY"); assert.equal(calls, 2);
  });
  await t.test("plazo total limita llamadas bloqueadas", async () => {
    globalThis.fetch = async (_, options) => new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
    const keepAlive = setInterval(() => {}, 1000);
    const start = Date.now();
    try { await assert.rejects(requestGemini(endpoint, {}, 600), e => e.code === "GEMINI_TIMEOUT"); }
    finally { clearInterval(keepAlive); }
    assert.ok(Date.now() - start < 1500);
  });
});

test("Política de Ecuador y generación con respuestas simuladas", async (t) => {
  process.env.GEMINI_API_KEY = "test-not-real";
  process.env.DATABASE_URL = "postgresql://unused:unused@localhost/unused";
  const originalFetch = globalThis.fetch;
  const originalQuery = pg.Pool.prototype.query;
  let writes = 0;
  pg.Pool.prototype.query = async function (sql) {
    if (!/^select/i.test(sql.trim())) { writes++; throw Error("No se permiten escrituras en pruebas"); }
    return { rows: [] };
  };
  t.after(() => { globalThis.fetch = originalFetch; pg.Pool.prototype.query = originalQuery; });
  const { askGemini } = await import("../dist/services/gemini.js");
  assert.equal(isEcuadorDisease("DENGUE"), true);
  assert.equal(isEcuadorDisease("Depresión"), true);
  assert.equal(isEcuadorDisease("Ébola"), false);
  await t.test("ébola se rechaza sin pedir a Gemini ni guardar", async () => {
    globalThis.fetch = async () => { throw Error("No debe llamar al proveedor"); };
    const result = await askGemini("¿Qué es el ébola?", "no-indicar", []);
    assert.match(result.orientation, /no demuestra que no exista/i);
    assert.equal(result.savedDisease, null); assert.deepEqual(result.suggestedDiseases, []);
  });
  await t.test("emergencia tiene prioridad sobre geografía", async () => {
    const result = await askGemini("Creo que es ébola y no puedo respirar", "no-indicar", []);
    assert.equal(result.urgency, "emergencia"); assert.match(result.orientation, /911/);
  });
  await t.test("selección explícita fuera del alcance se rechaza", async () => {
    const result = await askGemini("Agrega esta ficha", "no-indicar", [], { nombre: "Enfermedad no validada", categoria: "Otra" });
    assert.equal(result.discoveredDisease, null); assert.match(result.orientation, /alcance revisado/);
  });
  await t.test("enfermedad nombrada fuera de lista no confía en scope del modelo", async () => {
    globalThis.fetch = async () => modelReply({ requestedDisease: "Marburgo" });
    const result = await askGemini("Háblame de Marburgo", "no-indicar", []);
    assert.match(result.orientation, /alcance revisado/);
  });
  await t.test("síntomas generales no se rechazan; sugerencias ajenas se filtran", async () => {
    globalThis.fetch = async () => modelReply({ suggestedDiseases: [
      { nombre: "Ébola", categoria: "Otra", motivo: "No autorizada", matchingSymptoms: [] },
      { nombre: "Dengue", categoria: "Vectorial", motivo: "Consulta educativa", matchingSymptoms: [] },
    ] });
    const result = await askGemini("Tengo fiebre", "no-indicar", []);
    assert.equal(result.orientation, "Orientación educativa para Ecuador.");
    assert.deepEqual(result.suggestedDiseases.map(x => x.nombre), ["Dengue"]);
  });
  await t.test("respuesta estructurada incompleta se reintenta antes de procesarla", async () => {
    let calls = 0; globalThis.fetch = async () => ++calls === 1 ? json({ candidates: [] }) : modelReply();
    const result = await askGemini("Tengo tos", "no-indicar", []);
    assert.equal(calls, 2); assert.equal(result.urgency, "baja");
  });
  await t.test("no se guarda una ficha nueva fuera del alcance", async () => {
    globalThis.fetch = async () => modelReply({ discoveredDisease: {
      id: "ebola", nombre: "Ébola", categoria: "Otra", especialista: "Infectología", resumen: "Prueba", sintomas: [], prevencion: [], alertas: [], provincias: [], zona: "", color: "green", fuentes: [], origen: "ALBA", estado_revision: "pendiente", publicada: true,
    } });
    const result = await askGemini("Dime información", "no-indicar", []);
    assert.equal(result.savedDisease, null); assert.equal(result.discoveredDisease, null);
  });
  assert.equal(writes, 0);
  await t.test("un fallo recuperable no duplica el guardado de una ficha permitida", async () => {
    const disease = {
      id: "dengue", nombre: "Dengue", categoria: "Vectorial", especialista: "Infectología", resumen: "Ficha simulada para prueba.",
      sintomas: ["Fiebre"], prevencion: ["Evitar criaderos"], alertas: ["Sangrado"], provincias: ["Guayas"], zona: "Todo el país", color: "green",
      fuentes: [
        { titulo: "Prueba MSP", organismo: "MSP", url: "https://www.salud.gob.ec/prueba-no-consultada" },
        { titulo: "Prueba OPS", organismo: "OPS", url: "https://www.paho.org/es/prueba-no-consultada" },
        { titulo: "Prueba OMS", organismo: "OMS", url: "https://www.who.int/prueba-no-consultada" },
      ], origen: "ALBA", estado_revision: "pendiente", publicada: true,
    };
    pg.Pool.prototype.query = async function (sql) {
      if (/^select/i.test(sql.trim())) return { rows: [] };
      writes++; return { rows: [disease] };
    };
    let calls = 0; globalThis.fetch = async () => ++calls === 1 ? json({}, 503) : modelReply({ requestedDisease: "Dengue", discoveredDisease: disease });
    const result = await askGemini("Dengue", "no-indicar", []);
    assert.equal(result.savedDiseaseStatus, "created");
    assert.equal(calls, 2); assert.equal(writes, 1);
  });
});
