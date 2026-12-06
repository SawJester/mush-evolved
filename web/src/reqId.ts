// Request ids for messages the server acks (#587, #608): random per send, so there is no handshake and two tabs never
// collide. `crypto.randomUUID` exists only in secure contexts, and a phone testing a dev server over the LAN
// (http://192.168…) isn't one, so fall back to 16 random bytes in hex, which `getRandomValues` gives everywhere.

export function newReqId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
