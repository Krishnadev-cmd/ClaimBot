import type { NextConfig } from "next";

// Security headers on every response.
//
// Content-Security-Policy, production builds only (the dev server needs eval for hot reload):
//   scripts   our own, plus inline (Next.js streams its data in inline scripts, and the
//             theme boot script in layout.tsx runs inline before first paint)
//   styles    our own, inline (Next.js and style={} attributes), Google Fonts' stylesheet
//   fonts     Google Fonts (Geist)
//   images    our own, data: URIs, GitHub avatars
//   framing   nobody may put ClaimBot in a frame (clickjacking)
//   forms     only back to ourselves
// Sign-in leaves for github.com by a normal link, which CSP does not restrict.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const security = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // Browsers only honour HSTS over https, so sending it on http (local testing) is harmless.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // do not advertise the framework and version
  async headers() {
    const headers = process.env.NODE_ENV === "production" ? [...security, { key: "Content-Security-Policy", value: csp }] : security;
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
