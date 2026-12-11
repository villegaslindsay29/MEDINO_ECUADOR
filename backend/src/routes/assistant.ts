import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { askGemini } from "../services/gemini.js";
import { GeminiRequestError } from "../services/gemini-request.js";

const router = Router();

const requestSchema = z.object({
  message: z.string().trim().min(3).max(1000),
  ageRange: z.enum(["0-5", "6-12", "13-17", "18-39", "40-64", "65+", "no-indicar"]),
  selectedDisease: z.object({
    nombre: z.string().trim().min(2).max(100),
    categoria: z.string().trim().min(2).max(80),
  }).nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(1500),
      }),
    )
    .max(6)
    .default([]),
  symptoms: z.array(z.string()).optional(),
});

router.post("/", async (req, res) => {
  if (!config.assistantEnabled) {
    res.status(503).json({
      code: "ASSISTANT_DISABLED",
      error: "ALBA está desactivada temporalmente. Puedes seguir consultando Enfermedades, Hospitales y el Mapa.",
    });
    return;
  }

  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "La consulta contiene datos incompletos o inválidos." });
    return;
  }

  try {
    const result = await askGemini(
      parsed.data.message,
      parsed.data.ageRange,
      parsed.data.history,
      parsed.data.selectedDisease || null,
      parsed.data.symptoms || [],
    );
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    console.error("Error del asistente:", error instanceof GeminiRequestError ? { code: error.code, status: error.status } : message === "GEMINI_API_KEY_NOT_CONFIGURED" ? message : "ASSISTANT_INTERNAL_ERROR");

    if (message === "GEMINI_API_KEY_NOT_CONFIGURED") {
      res.status(503).json({ error: "El asistente todavía no tiene configurada su clave de Gemini." });
      return;
    }

    if (error instanceof GeminiRequestError) {
      const messages: Record<string, string> = {
        GEMINI_TIMEOUT: "ALBA tardó más de lo esperado. Puedes reintentar esta consulta sin volver a escribirla.",
        GEMINI_BUSY: "El servicio de ALBA está temporalmente saturado o alcanzó su límite de uso. Inténtalo más tarde.",
        GEMINI_CONFIGURATION: "ALBA no está disponible por un problema de configuración del servicio. El administrador debe revisarlo.",
        GEMINI_INVALID_RESPONSE: "ALBA no pudo completar una respuesta válida. Puedes reintentar la consulta.",
        GEMINI_REQUEST_FAILED: "No pudimos conectar con el servicio de ALBA. Puedes reintentar la consulta.",
      };
      res.status(error.code === "GEMINI_TIMEOUT" ? 504 : 503).json({ error: messages[error.code], code: error.code });
      return;
    }
    res.status(502).json({ error: "ALBA no pudo completar esta consulta. Puedes reintentarlo más tarde." });
  }
});

export default router;
