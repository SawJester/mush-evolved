import { expect, it } from "vitest";
import { withoutClientId } from "../src/connectionId.ts";

it("drops every connection id a client chose, and keeps the rest of the request", () => {
  const request = new Request("http://x/parties/game-room/r?_pk=same&token=t&_pk=other&spectate=1", { headers: { Cookie: "a=b", "CF-Connecting-IP": "ip" } });
  const out = withoutClientId(request);
  expect(out.url).toBe("http://x/parties/game-room/r?token=t&spectate=1");
  expect(out.headers.get("Cookie")).toBe("a=b");
  expect(out.headers.get("CF-Connecting-IP")).toBe("ip");
});
