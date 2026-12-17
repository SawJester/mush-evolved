// The chat export's file name (#701): the browser names a saved PDF after the document title.

/** A channel name as plain text for a file name: no markdown emphasis marks, no characters file systems reject. */
export function plainTitle(name: string): string {
  return name
    .replace(/[*_~`]/g, "")
    .replace(/[\\/:?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
