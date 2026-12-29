// next.config.ts
import type { NextConfig } from "next";

// A Content-Security-Policy é definida em src/proxy.ts, com nonce por requisição.
// A API é consumida só pelo próprio app (mesma origem), então não há cabeçalhos de CORS.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Saída standalone só no build da imagem Docker (o Dockerfile define NEXT_OUTPUT)
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-XSS-Protection", value: "0" }, // filtro legado desativado; a proteção é a CSP
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
