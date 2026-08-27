import { withSentryConfig } from "@sentry/nextjs"

/** @type {import('next').NextConfig} */
//
// Fork de portfólio: os rewrites para serviços externos da operação
// original (webhooks e alertas) foram removidos — esta demo não fala com
// nenhum host externo.
const nextConfig = {
  turbopack: {
    root: ".",
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
}

// Sentry só envolve o build quando há DSN configurado — sem DSN, exporta o config original.
export default process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: !process.env.CI,
      widenClientFileUpload: true,
      tunnelRoute: "/monitoring",
      disableLogger: true,
      automaticVercelMonitors: true,
    })
  : nextConfig
