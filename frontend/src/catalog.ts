import type { Track } from "./audio";

export type Mutation =
  | { action: "move"; ids: string[]; folder: string }
  | { action: "delete"; ids: string[] }
  | {
      action: "edit";
      id: string;
      artist: string;
      genre?: string;
      title: string;
      folder: string;
    };
export type Change = Mutation | { action: "add"; track: Track };

export const compare = new Intl.Collator("ca", {
  numeric: true,
  sensitivity: "base",
}).compare;
export const normalize = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const songCount = (n: number) => (n === 1 ? "1 cançó" : n + " cançons");
export const folderName = (name: string) =>
  name
    .replace(/[\\/\u0000-\u001f]/g, "-")
    .trim()
    .slice(0, 80)
    .trim();
export const matches = (t: Track, term: string) =>
  normalize(
    t.title + " " + t.artist + " " + (t.folder || "") + " " + (t.genre || ""),
  ).includes(normalize(term));
export function counts(names: string[]) {
  const map = new Map<string, number>();
  for (const name of names) map.set(name, (map.get(name) ?? 0) + 1);
  return [...map.entries()].sort(([a], [b]) => compare(a, b));
}

// Acknowledge only successful chunks. Refresh the server state after a partial failure.
export async function saveChanges(
  operations: Mutation[],
  apply: (change: Change) => void,
  progress: (msg: string) => void,
) {
  const total = operations.reduce(
    (n, op) => n + (op.action === "edit" ? 1 : op.ids.length),
    0,
  );
  let done = 0;
  for (const op of operations) {
    const ids = op.action === "edit" ? [op.id] : op.ids;
    for (let i = 0; i < ids.length; i += 20) {
      const part =
        op.action === "edit" ? op : { ...op, ids: ids.slice(i, i + 20) };
      progress(
        total === 1 ? "Desant…" : "Desant " + done + " de " + total + "…",
      );
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(part),
      });
      if (res.status === 401)
        throw Error("La sessió ha caducat. Torna a entrar.");
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok)
        throw Error(data?.error || "No s’han pogut desar tots els canvis.");
      apply(part);
      done += part.action === "edit" ? 1 : part.ids.length;
    }
  }
}
