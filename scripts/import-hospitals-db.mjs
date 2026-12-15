import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";
import { validateSnapshot } from "./hospital-snapshot.mjs";

dotenv.config({ path: fileURLToPath(new URL("../backend/.env", import.meta.url)), quiet: true });
const apply = process.argv.includes("--apply");
const bytes = await readFile(new URL("../frontend/data/hospitales.json", import.meta.url));
const snapshot = JSON.parse(bytes.toString("utf8"));
const summary = validateSnapshot(snapshot);
console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", ...summary }));
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL no configurada");
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
});
try {
  await client.connect();
  const before = await client.query("select to_regclass('public.hospitales') is not null as exists");
  console.log(JSON.stringify({ connected: true, tableExists: before.rows[0].exists }));
  if (apply) {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(4817917)");
    await client.query(await readFile(new URL("../backend/supabase/hospitales.sql", import.meta.url), "utf8"));
    const result = await client.query(`
      insert into public.hospitales
        (id,nombre,nombre_fuente,institucion,sector,tipo,provincia,canton,permiso,emision,vigencia,recurso)
      select id,nombre,"nombreFuente",institucion,sector,tipo,provincia,canton,permiso,emision,vigencia,recurso
      from jsonb_to_recordset($1::jsonb) as h(
        id text,nombre text,"nombreFuente" text,institucion text,sector text,tipo text,
        provincia text,canton text,permiso text,emision date,vigencia date,recurso text)
      on conflict(id) do update set
        nombre=excluded.nombre,nombre_fuente=excluded.nombre_fuente,institucion=excluded.institucion,
        sector=excluded.sector,tipo=excluded.tipo,provincia=excluded.provincia,canton=excluded.canton,
        permiso=excluded.permiso,emision=excluded.emision,vigencia=excluded.vigencia,recurso=excluded.recurso,
        updated_at=now()
      where excluded.emision >= hospitales.emision`, [JSON.stringify(snapshot.hospitales)]);
    const { hospitales: _rows, ...metadata } = snapshot;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await client.query(`insert into public.hospitales_procedencia(id,metadata,snapshot_sha256)
      values('acess',$1::jsonb,$2) on conflict(id) do update set
      metadata=excluded.metadata,snapshot_sha256=excluded.snapshot_sha256,imported_at=now()
      where (excluded.metadata->>'consultado') >= (hospitales_procedencia.metadata->>'consultado')`,
    [JSON.stringify(metadata), sha256]);
    const checks = await client.query(`select count(*)::int as hospitales,
      count(distinct provincia)::int as provincias,
      count(*) filter(where canton='GUAYAQUIL')::int as guayaquil,
      count(*) filter(where sector='publico')::int as publicos,
      count(*) filter(where sector='privado')::int as privados
      from public.hospitales where id=any($1::text[])`, [snapshot.hospitales.map(h => h.id)]);
    for (const key of Object.keys(summary)) {
      if (summary[key] !== checks.rows[0][key]) throw new Error(`Verificación fallida: ${key}`);
    }
    await client.query("commit");
    console.log(JSON.stringify({ committed: true, affected: result.rowCount, ...checks.rows[0] }));
  } else {
    console.log("Validación completada. Sin escrituras. Usa --apply para importar.");
  }
} catch (error) {
  if (apply) await client.query("rollback").catch(() => {});
  // Never log connection URLs, credentials or raw SQL errors containing data.
  console.error("Importación fallida; no se confirmó la transacción.", error.code || error.name);
  process.exitCode = 1;
} finally {
  await client.end();
}
