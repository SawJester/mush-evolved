/**
 * The upgrade request without the client's `_pk`, so partyserver gives the socket a random id of its own. partyserver
 * keeps a room's sockets in a map by that id, and so do our rooms' per-socket maps: a client that chose another
 * socket's id would replace it there, and that player would get no more pushes.
 */
export function withoutClientId(request: Request): Request {
  const url = new URL(request.url);
  if (!url.searchParams.has("_pk")) return request;
  url.searchParams.delete("_pk");
  return new Request(url, request);
}
