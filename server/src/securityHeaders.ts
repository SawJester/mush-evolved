/**
 * Security headers for every response the Worker itself sends (/auth/*, /api/*, /admin/*, /parties/* that aren't
 * upgrades, and its 403/404s) (#81). Static files get theirs from web/public/_headers; these are the same idea for
 * the rest. Cache-Control is left to each route (a public replay is cacheable on purpose).
 *
 * A JSON or text answer gets a CSP that allows nothing: it is never meant to render as a page. An HTML answer (the
 * cheats-only API docs page, openapi.ts, which loads Scalar from a CDN) keeps its own scripts and only refuses
 * framing. A WebSocket upgrade (101) is passed through untouched: it has no body to protect, and its response can't
 * be rebuilt.
 */
export function withSecurityHeaders(response: Response): Response {
  if (response.status === 101 || response.webSocket) return response;
  // Responses from a Durable Object stub have immutable headers, so copy first.
  const out = new Response(response.body, response);
  const html = out.headers.get("Content-Type")?.startsWith("text/html") ?? false;
  out.headers.set("Content-Security-Policy", html ? "frame-ancestors 'none'" : "default-src 'none'; frame-ancestors 'none'");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return out;
}
