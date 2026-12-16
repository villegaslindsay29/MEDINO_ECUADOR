import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import express from "express";
import { requestGemini, GeminiRequestError } from "../dist/services/gemini-request.js";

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
  const buildDisease = (overrides = {}) => ({
    id: "fibromialgia",
    nombre: "Fibromialgia",
    categoria: "Reumatología",
    especialista: "Reumatología",
    resumen: "Síndrome de dolor musculoesquelético generalizado con fatiga y alteraciones del sueño.",
    sintomas: ["Dolor generalizado", "Fatiga"],
    prevencion: ["Ejercicio suave supervisado", "Higiene del sueño"],
    alertas: ["Dolor intenso repentino"],
    provincias: ["Guayas"],
    zona: "Todo el país",
    color: "coral",
    fuentes: [
      { titulo: "MSP Ecuador", organismo: "MSP", url: "https://www.salud.gob.ec/fibromialgia" },
      { titulo: "OPS", organismo: "OPS", url: "https://www.paho.org/es/fibromialgia" },
      { titulo: "OMS", organismo: "OMS", url: "https://www.who.int/es/news-room/fact-sheets/fibromialgia" },
    ],
    origen: "ALBA",
    estado_revision: "pendiente",
    publicada: true,
    ...overrides,
  });
  await t.test("una enfermedad fuera de lista recibe orientación sin guardarse", async () => {
    globalThis.fetch = async () => modelReply({ requestedDisease: "Ébola", orientation: "Información general, sin afirmar presencia en Ecuador." });
    const result = await askGemini("¿Qué es el ébola?", "no-indicar", []);
    assert.match(result.orientation, /Información general/);
    assert.equal(result.savedDisease, null); assert.deepEqual(result.suggestedDiseases, []);
  });
  await t.test("emergencia tiene prioridad sobre geografía", async () => {
    const result = await askGemini("Creo que es ébola y no puedo respirar", "no-indicar", []);
    assert.equal(result.urgency, "emergencia"); assert.match(result.orientation, /911/);
  });
  await t.test("selección explícita sin datos suficientes orienta y no crea ficha", async () => {
    globalThis.fetch = async () => modelReply({ orientation: "Puedo explicar el tema aunque no haya datos para una ficha." });
    const result = await askGemini("Agrega esta ficha", "no-indicar", [], { nombre: "Enfermedad no validada", categoria: "Otra" });
    assert.equal(result.discoveredDisease, null); assert.match(result.orientation, /Puedo explicar/);
  });
  await t.test("enfermedad nombrada fuera de lista no bloquea la conversación", async () => {
    globalThis.fetch = async () => modelReply({ requestedDisease: "Marburgo" });
    const result = await askGemini("Háblame de Marburgo", "no-indicar", []);
    assert.equal(result.orientation, "Orientación educativa para Ecuador.");
    assert.equal(result.savedDisease, null);
  });
  await t.test("estrés y sus tipos no requieren estar en una lista editorial", async () => {
    globalThis.fetch = async (_url, options) => {
      const prompt = JSON.parse(options.body);
      assert.match(prompt.systemInstruction.parts[0].text, /estrés y sus tipos/);
      assert.match(prompt.contents.at(-1).parts[0].text, /no existe una lista cerrada/);
      return modelReply({ requestedDisease: "Estrés", orientation: "El estrés es una respuesta que puede ser aguda o crónica." });
    };
    const result = await askGemini("¿Qué tipos de estrés hay?", "no-indicar", []);
    assert.match(result.orientation, /aguda o crónica/);
    assert.equal(result.savedDisease, null);
  });
  await t.test("términos ambiguos permiten pedir aclaración", async () => {
    globalThis.fetch = async () => modelReply({ question: "¿Puedes aclarar el término?", quickReplies: ["Síntomas", "Prevención"] });
    const result = await askGemini("¿Qué es xyzsalud?", "no-indicar", []);
    assert.equal(result.question, "¿Puedes aclarar el término?");
    assert.equal(result.savedDisease, null);
  });
  await t.test("sugerencias educativas no se limitan a la lista de creación", async () => {
    globalThis.fetch = async () => modelReply({ suggestedDiseases: [
      { nombre: "Ébola", categoria: "Otra", motivo: "No autorizada", matchingSymptoms: [] },
      { nombre: "Dengue", categoria: "Vectorial", motivo: "Consulta educativa", matchingSymptoms: [] },
    ] });
    const result = await askGemini("Tengo fiebre", "no-indicar", []);
    assert.equal(result.orientation, "Orientación educativa para Ecuador.");
    assert.deepEqual(new Set(result.suggestedDiseases.map(x => x.nombre)), new Set(["Ébola", "Dengue"]));
  });
  await t.test("respuesta estructurada incompleta se reintenta antes de procesarla", async () => {
    let calls = 0; globalThis.fetch = async () => ++calls === 1 ? json({ candidates: [] }) : modelReply();
    const result = await askGemini("Tengo tos", "no-indicar", []);
    assert.equal(calls, 2); assert.equal(result.urgency, "baja");
  });
  await t.test("una ficha completa sin petición explícita no se guarda", async () => {
    globalThis.fetch = async () => modelReply({ discoveredDisease: buildDisease() });
    const result = await askGemini("Dime información", "no-indicar", []);
    assert.equal(result.savedDisease, null); assert.equal(result.discoveredDisease, null);
  });
  assert.equal(writes, 0);
  await t.test("cualquier enfermedad se publica con etiqueta ALBA al seleccionarla", async () => {
    pg.Pool.prototype.query = async function (sql) {
      if (/^select/i.test(sql.trim())) return { rows: [] };
      writes++; return { rows: [buildDisease()] };
    };
    globalThis.fetch = async (_url, options) => {
      if (JSON.parse(options.body).tools) return json({ candidates: [{ content: { parts: [{ text: "Investigación simulada" }] } }] });
      return modelReply({ requestedDisease: "Fibromialgia", discoveredDisease: buildDisease() });
    };
    const result = await askGemini("Investiga y agrega Fibromialgia", "no-indicar", [], { nombre: "Fibromialgia", categoria: "Reumatología" });
    assert.equal(result.savedDiseaseStatus, "created");
    assert.equal(writes, 1);
    assert.equal(result.discoveredDisease.publicada, true);
    assert.equal(result.discoveredDisease.estado_revision, "pendiente");
    assert.equal(result.discoveredDisease.origen, "ALBA");
  });
  await t.test("una provincia no listada se completa con todo el país sin inventar distribución", async () => {
    const withoutProvince = buildDisease({ nombre: "Marburgo", id: "marburgo", provincias: ["Atlántida"] });
    pg.Pool.prototype.query = async function (sql) {
      if (/^select/i.test(sql.trim())) return { rows: [] };
      writes++; return { rows: [withoutProvince] };
    };
    globalThis.fetch = async (_url, options) => {
      if (JSON.parse(options.body).tools) return json({ candidates: [{ content: { parts: [{ text: "Investigación simulada" }] } }] });
      return modelReply({ requestedDisease: "Marburgo", discoveredDisease: withoutProvince });
    };
    const result = await askGemini("Agrega Marburgo a MedInfo Ecuador", "no-indicar", []);
    assert.equal(result.savedDiseaseStatus, "created");
    assert.equal(result.discoveredDisease.provincias.length, 24);
    assert.equal(result.discoveredDisease.zona, "Todo el país");
  });
  await t.test("fuentes no confiables impiden crear la ficha", async () => {
    writes = 0;
    const unsafe = buildDisease({ nombre: "Fiebre de Lassa", id: "fiebre-de-lassa", fuentes: [
      { titulo: "Blog", organismo: "Blog", url: "https://example.com/lassa" },
      { titulo: "Foro", organismo: "Foro", url: "https://example.org/lassa" },
      { titulo: "Red social", organismo: "Red social", url: "https://example.net/lassa" },
    ] });
    globalThis.fetch = async (_url, options) => {
      if (JSON.parse(options.body).tools) return json({ candidates: [{ content: { parts: [{ text: "Investigación simulada" }] } }] });
      return modelReply({ requestedDisease: "Fiebre de Lassa", discoveredDisease: unsafe });
    };
    const result = await askGemini("Agrega Fiebre de Lassa", "no-indicar", [], { nombre: "Fiebre de Lassa", categoria: "Infecciosa" });
    assert.equal(result.discoveredDisease, null);
    assert.equal(result.savedDisease, null);
    assert.equal(writes, 0);
  });
  await t.test("una ficha existente nunca se sobrescribe ni se republica", async () => {
    writes = 0;
    const existingDisease = buildDisease({ publicada: false });
    pg.Pool.prototype.query = async () => ({ rows: [existingDisease] });
    globalThis.fetch = async (_url, options) => {
      if (JSON.parse(options.body).tools) return json({ candidates: [{ content: { parts: [{ text: "Investigación simulada" }] } }] });
      return modelReply({ requestedDisease: "Fibromialgia", discoveredDisease: buildDisease() });
    };
    const result = await askGemini("Investiga y agrega Fibromialgia", "no-indicar", [], { nombre: "Fibromialgia", categoria: "Reumatología" });
    assert.equal(result.savedDiseaseStatus, "existing");
    assert.equal(result.savedDisease.publicada, false);
    assert.equal(writes, 0);
  });
});
