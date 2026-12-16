// Pure Gemini generateContent client for the catalog edge function (no Deno,
// no implicit network — tests inject fetch/sleep/clock). Transient 5xx and
// network failures retry once on the primary model, then fall back to one
// attempt on a secondary model. 429 and other 4xx are never retried, and the
// whole call stays inside a shared deadline decided by the caller.

export const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_FALLBACK_MODEL = 'gemini-2.5-flash';
export const ATTEMPT_TIMEOUT_MS = 25_000;
export const RETRY_DELAY_MS = 1_500;
export const OVERALL_DEADLINE_MS = 55_000;

const RETRYABLE_STATUS = new Set([500, 502, 503, 504]);
const RETRY_HINT = 'Intenta de nuevo o escribe otro tema.';
const RATE_LIMIT_MESSAGE = `El generador de catálogos llegó a su límite por ahora. ${RETRY_HINT}`;
const BUSY_MESSAGE = 'El generador de catálogos está ocupado porque Google no respondió. Intenta de nuevo en un minuto.';
const NETWORK_MESSAGE = `No se pudo contactar al generador de catálogos. ${RETRY_HINT}`;

export function resolveGeminiModels(env = {}) {
  return {
    primary: env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL,
    fallback: env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL,
  };
}

export async function geminiGenerateContent({
  apiKey,
  body,
  env = {},
  primaryModel = resolveGeminiModels(env).primary,
  fallbackModel = resolveGeminiModels(env).fallback,
  fetchImpl,
  sleep,
  clock,
  deadlineAt,
  attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
  retryDelayMs = RETRY_DELAY_MS,
  logger = (line) => console.error(line),
} = {}) {
  const clockImpl = {
    now: clock?.now ?? (() => Date.now()),
    setTimeout: clock?.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)),
    clearTimeout: clock?.clearTimeout ?? ((id) => clearTimeout(id)),
  };
  const doFetch = fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  const doSleep = sleep ?? ((ms) => new Promise((resolve) => clockImpl.setTimeout(resolve, ms)));
  const deadline = deadlineAt ?? clockImpl.now() + OVERALL_DEADLINE_MS;

  const deadlineOutcome = (model) => ({
    ok: false,
    reason: 'deadline',
    model,
    message: NETWORK_MESSAGE,
  });

  async function runAttempt(model) {
    const remaining = deadline - clockImpl.now();
    if (remaining <= 0) return deadlineOutcome(model);

    const timeoutMs = Math.min(attemptTimeoutMs, remaining);
    const controller = new AbortController();
    let timerId;
    let timedOut = false;

    const timeoutPromise = new Promise((resolve) => {
      timerId = clockImpl.setTimeout(() => {
        timedOut = true;
        try { controller.abort(); } catch { /* abort unsupported in test doubles */ }
        resolve({
          ok: false,
          reason: 'network',
          timeout: true,
          retryable: true,
          model,
          message: NETWORK_MESSAGE,
        });
      }, timeoutMs);
    });

    const requestPromise = (async () => {
      const res = await doFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
      if (res.status === 429) {
        return { ok: false, reason: 'rate_limit', status: 429, model, message: RATE_LIMIT_MESSAGE };
      }
      if (!res.ok) {
        const status = res.status;
        const is5xx = status >= 500 && status <= 599;
        return {
          ok: false,
          reason: 'http',
          status,
          retryable: RETRYABLE_STATUS.has(status),
          model,
          message: is5xx
            ? BUSY_MESSAGE
            : `El generador de catálogos no respondió (error ${status}). ${RETRY_HINT}`,
        };
      }
      const data = await res.json();
      return { ok: true, data, model };
    })().catch((e) => ({
      ok: false,
      reason: 'network',
      timeout: timedOut || e?.name === 'AbortError' || e?.name === 'TimeoutError',
      retryable: true,
      model,
      message: NETWORK_MESSAGE,
    }));

    let outcome;
    try {
      outcome = await Promise.race([requestPromise, timeoutPromise]);
    } finally {
      if (timerId !== undefined) clockImpl.clearTimeout(timerId);
    }

    if (!outcome.ok) {
      if (outcome.reason === 'http') logger(`gemini http ${outcome.status} ${model}`);
      else if (outcome.reason === 'rate_limit') logger(`gemini http 429 ${model}`);
      else logger(`gemini ${outcome.timeout ? 'timeout' : 'network'} ${model}`);
    }
    return outcome;
  }

  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (clockImpl.now() >= deadline) return deadlineOutcome(primaryModel);
    last = await runAttempt(primaryModel);
    if (last.ok) return last;
    if (!last.retryable) return last;
    if (attempt === 0) {
      const remaining = deadline - clockImpl.now();
      if (remaining <= 0) return deadlineOutcome(primaryModel);
      await doSleep(Math.min(retryDelayMs, remaining));
      if (clockImpl.now() >= deadline) return deadlineOutcome(primaryModel);
    }
  }

  if (clockImpl.now() >= deadline) return deadlineOutcome(fallbackModel);
  last = await runAttempt(fallbackModel);
  return last;
}
