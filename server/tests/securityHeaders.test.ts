import { describe, expect, it } from "vitest";
import { withSecurityHeaders } from "../src/securityHeaders.ts";

describe("withSecurityHeaders (#81)", () => {
  it("locks down a JSON answer and keeps its own headers, status and body", async () => {
    const res = withSecurityHeaders(
      new Response('{"ok":true}', { status: 201, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } }),
    );
    expect(res.status).toBe(201);
    expect(await res.text()).toBe('{"ok":true}');
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("keeps a redirect's Location and cookies", () => {
    const headers = new Headers({ Location: "/", "Cache-Control": "no-store" });
    headers.append("Set-Cookie", "a=1");
    headers.append("Set-Cookie", "b=2");
    const res = withSecurityHeaders(new Response(null, { status: 302, headers }));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
    expect(res.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  it("only refuses framing on an HTML page, so its own scripts still load", () => {
    const res = withSecurityHeaders(new Response("<html></html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    expect(res.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
  });

  it("works on a response whose headers are immutable", () => {
    const original = Response.redirect("https://game.example/", 302);
    const res = withSecurityHeaders(original);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Location")).toBe("https://game.example/");
  });
});
