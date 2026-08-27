"use client"

// OrbitaIcon — logo Órbita com anel cônico prateado giratório.
// Idle: rotação lenta 7s. Thinking: rotação rápida 1.3s.
// Porta exatamente o OrbitaIcon do model-chat.jsx do protótipo.

import Image from "next/image"
import styles from "./orbita-icon.module.css"

interface Props {
  size?: number
  thinking?: boolean
}

export function OrbitaIcon({ size = 30, thinking = false }: Props) {
  const pad = Math.round(size * 0.14)
  const maskR = Math.round(size * 0.37)
  const maskR2 = Math.round(size * 0.395)

  return (
    <div
      style={{ position: "relative", width: size, height: size, flexShrink: 0 }}
    >
      {/* Anel cônico prateado */}
      <div
        className={thinking ? styles.ringThink : styles.ringIdle}
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 999,
          background:
            "conic-gradient(from 0deg,rgba(255,255,255,0) 0%,rgba(220,220,228,.9) 22%,rgba(255,255,255,1) 38%,rgba(160,160,172,.7) 54%,rgba(255,255,255,0) 72%)",
          WebkitMask: `radial-gradient(transparent ${maskR}px,#000 ${maskR2}px)`,
          mask: `radial-gradient(transparent ${maskR}px,#000 ${maskR2}px)`,
        }}
      />
      {/* Logo */}
      <div
        style={{
          position: "absolute",
          inset: pad,
          borderRadius: 999,
          overflow: "hidden",
          border: "1px solid rgba(255,255,255,.14)",
          boxShadow: thinking
            ? "0 0 16px rgba(200,210,255,.2)"
            : "0 2px 10px rgba(0,0,0,.6)",
        }}
      >
        <Image
          src="/orbita-emblem.svg"
          alt="Órbita"
          fill
          className="object-cover"
          sizes={`${size}px`}
        />
      </div>
    </div>
  )
}
