import { Router } from "express";
import { listHospitals } from "../services/database.js";

const router = Router();
router.get("/", async (_req, res) => {
  try {
    const hospitales = await listHospitals();
    if (!hospitales.length) throw new Error("EMPTY_DIRECTORY");
    res.set("Cache-Control", "public, max-age=60");
    res.json({ hospitales, source: "database" });
  } catch {
    res.status(503).json({ error: "El directorio no está disponible temporalmente." });
  }
});
export default router;
