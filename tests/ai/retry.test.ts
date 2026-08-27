// Unit tests do withRetry (lib/ai/retry.ts).

import { describe, it, expect, vi } from "vitest"
import { withRetry } from "@/lib/ai/retry"

describe("withRetry", () => {
  it("sucesso na primeira tentativa não retenta", async () => {
    const fn = vi.fn().mockResolvedValue("ok")
    const result = await withRetry(fn)
    expect(result).toBe("ok")
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it("erro não-retriable lança imediatamente", async () => {
    const fn = vi.fn().mockRejectedValue({ status: 400, message: "bad request" })
    await expect(withRetry(fn)).rejects.toMatchObject({ status: 400 })
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it("429 retenta e converge", async () => {
    let n = 0
    const fn = vi.fn().mockImplementation(async () => {
      n++
      if (n < 3) throw { status: 429, message: "rate limited" }
      return "ok"
    })
    const result = await withRetry(fn, {
      initialDelayMs: 1,
      maxDelayMs: 5,
      maxAttempts: 5,
    })
    expect(result).toBe("ok")
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it("503 retenta", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValue("ok")
    const result = await withRetry(fn, { initialDelayMs: 1 })
    expect(result).toBe("ok")
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("timeout error é retriable", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("Read timeout"))
      .mockResolvedValue("ok")
    const result = await withRetry(fn, { initialDelayMs: 1 })
    expect(result).toBe("ok")
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("atinge maxAttempts e lança último erro", async () => {
    const fn = vi.fn().mockRejectedValue({ status: 500 })
    await expect(
      withRetry(fn, { maxAttempts: 3, initialDelayMs: 1 })
    ).rejects.toMatchObject({ status: 500 })
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
