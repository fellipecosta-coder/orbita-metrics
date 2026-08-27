// Retry com exponential backoff + jitter, focado em erros transientes
// (rate limit, timeout, 5xx). Erros 4xx que não sejam 429 NÃO retentamos.

// Sem import do tipo Anthropic — usamos duck typing por shape pra não acoplar.

export interface RetryOptions {
  maxAttempts?: number       // default 4
  initialDelayMs?: number    // default 500
  maxDelayMs?: number        // default 8000
  factor?: number            // default 2
}

const DEFAULTS: Required<RetryOptions> = {
  maxAttempts: 4,
  initialDelayMs: 500,
  maxDelayMs: 8000,
  factor: 2,
}

function _isRetryable(err: unknown): boolean {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: number }).status
    return (
      typeof status === "number" &&
      (status === 429 || status === 408 || status >= 500)
    )
  }
  // network errors / timeouts
  const message = err instanceof Error ? err.message.toLowerCase() : ""
  return (
    message.includes("timeout") ||
    message.includes("econnreset") ||
    message.includes("etimedout") ||
    message.includes("network")
  )
}

function _sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const opts = { ...DEFAULTS, ...options }
  let lastErr: unknown
  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt === opts.maxAttempts || !_isRetryable(err)) {
        throw err
      }
      const base = Math.min(
        opts.maxDelayMs,
        opts.initialDelayMs * Math.pow(opts.factor, attempt - 1)
      )
      const jitter = Math.random() * (base * 0.3)
      const delay = Math.floor(base + jitter)
      console.warn(
        `[withRetry] attempt ${attempt}/${opts.maxAttempts} failed: ${
          err instanceof Error ? err.message : String(err)
        }. Retrying in ${delay}ms.`
      )
      await _sleep(delay)
    }
  }
  throw lastErr
}
