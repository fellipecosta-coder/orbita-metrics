// PRNG determinístico (mulberry32). Sem Math.random: o mesmo seed produz sempre
// o mesmo dataset, então a demo é estável entre builds e entre servidores.

export function rng(seed: number) {
  let a = seed >>> 0
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Seed estável a partir de uma string (ex.: uma data ISO). */
export function seedFrom(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Escolhe um item por peso. `r` é um número em [0,1). */
export function weighted<T>(r: number, items: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((a, b) => a + b, 0)
  let acc = 0
  const target = r * total
  for (let i = 0; i < items.length; i++) {
    acc += weights[i]
    if (target < acc) return items[i]
  }
  return items[items.length - 1]
}

/** Ruído gaussiano leve (Box-Muller), truncado para evitar outliers absurdos. */
export function gauss(next: () => number, mean = 0, sd = 1): number {
  const u = Math.max(next(), 1e-9)
  const v = next()
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  return mean + sd * Math.max(-2.5, Math.min(2.5, z))
}
