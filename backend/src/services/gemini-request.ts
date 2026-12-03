import { setTimeout as delay } from "node:timers/promises";

export class GeminiRequestError extends Error {
  constructor(public readonly code: "GEMINI_TIMEOUT" | "GEMINI_BUSY" | "GEMINI_CONFIGURATION" | "GEMINI_INVALID_RESPONSE" | "GEMINI_REQUEST_FAILED", public readonly status?: number) {
    super(code);
  }
}

// Retry only the external generation, never the database writes performed afterwards.
// Both attempts and backoff share one deadline, including response body parsing.
export async function requestGemini<T>(endpoint: string, body: unknown, budgetMs = 28_000, decode: (value: unknown) => T = (value) => value as T): Promise<T> {
  const deadline = Date.now() + budgetMs;
  let lastError: GeminiRequestError = new GeminiRequestError("GEMINI_REQUEST_FAILED");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 100) throw lastError;
    const timeout = Math.min(remaining, attempt === 0 ? Math.ceil(budgetMs * .6) : remaining);
    let waitMs = 350;
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) {
        const transient = [408, 429, 500, 502, 503, 504].includes(response.status);
        const retryHeader = response.headers.get("retry-after");
        if (retryHeader) {
          const seconds = Number(retryHeader);
          waitMs = Math.max(350, Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryHeader) - Date.now());
        }
        await response.body?.cancel();
        lastError = new GeminiRequestError(response.status === 429 || response.status >= 500 ? "GEMINI_BUSY" : [400, 401, 403, 404].includes(response.status) ? "GEMINI_CONFIGURATION" : "GEMINI_REQUEST_FAILED", response.status);
        if (!transient) throw lastError;
      } else {
        try { return decode(await response.json()); }
        catch (error) {
          if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) throw error;
          if (error instanceof GeminiRequestError && error.code !== "GEMINI_INVALID_RESPONSE") throw error;
          lastError = new GeminiRequestError("GEMINI_INVALID_RESPONSE");
        }
      }
    } catch (error) {
      if (error instanceof GeminiRequestError) throw error;
      lastError = new GeminiRequestError(error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "GEMINI_TIMEOUT" : "GEMINI_REQUEST_FAILED");
    }
    if (attempt === 1 || !Number.isFinite(waitMs) || waitMs > 1500 || deadline - Date.now() < waitMs + 500) break;
    await delay(waitMs);
  }
  throw lastError;
}
