import assert from "node:assert/strict";

export function validateSnapshot(snapshot) {
  assert.ok(Array.isArray(snapshot.hospitales) && snapshot.hospitales.length, "Snapshot sin hospitales");
  assert.ok(Array.isArray(snapshot.recursos) && snapshot.recursos.length, "Snapshot sin procedencia");
  assert.equal(snapshot.licencia, "CC BY 4.0", "Revisar licencia de la fuente");
  const resources = new Set(snapshot.recursos.map(resource => resource.id));
  for (const resource of snapshot.recursos) {
    const url = new URL(resource.url);
    assert.equal(url.hostname, "www.datosabiertos.gob.ec");
    assert.equal(url.protocol, "https:");
    assert.match(resource.sha256, /^[a-f0-9]{64}$/);
  }
  const ids = new Set();
  const provinces = new Set();
  for (const hospital of snapshot.hospitales) {
    for (const key of ["id", "nombre", "nombreFuente", "tipo", "provincia", "canton", "recurso"]) {
      assert.ok(typeof hospital[key] === "string" && hospital[key].trim(), `Campo inválido: ${key}`);
    }
    assert.ok(!ids.has(hospital.id), "Unicódigo duplicado");
    ids.add(hospital.id);
    provinces.add(hospital.provincia);
    assert.ok(["publico", "privado"].includes(hospital.sector), "Sector inválido");
    assert.ok(resources.has(hospital.recurso), "Recurso de procedencia no encontrado");
    assert.ok(/HOSPITAL/i.test(hospital.tipo) && !/AMBULANCIA/i.test(hospital.tipo), "Tipología no hospitalaria");
    assert.equal(typeof hospital.institucion, "string");
    assert.equal(typeof hospital.permiso, "string");
    for (const key of ["emision", "vigencia"]) {
      assert.match(hospital[key], /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(new Date(`${hospital[key]}T00:00:00Z`).toISOString().slice(0, 10), hospital[key]);
    }
  }
  assert.equal(provinces.size, 24, "La instantánea debe cubrir las 24 provincias");
  return {
    hospitales: ids.size,
    provincias: provinces.size,
    guayaquil: snapshot.hospitales.filter(hospital => hospital.canton === "GUAYAQUIL").length,
    publicos: snapshot.hospitales.filter(hospital => hospital.sector === "publico").length,
    privados: snapshot.hospitales.filter(hospital => hospital.sector === "privado").length,
  };
}
