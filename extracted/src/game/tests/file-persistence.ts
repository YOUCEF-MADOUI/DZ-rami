// Test helper: file persistence (Node only) so scenarios can edit the stored JSON.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { OnlinePersistence, Store, StoreChanges } from "../online/store";
import { storeFromEntries } from "../online/store";

/** Keeps the historical format: one complete JSON file, written atomically. */
export class FilePersistence implements OnlinePersistence {
  private entries = new Map<string, string>();
  constructor(private file: string) {}
  load(): Store | null {
    if (!existsSync(this.file)) return null;
    const store = JSON.parse(readFileSync(this.file, "utf8")) as Store;
    this.entries = new Map([
      ["meta", JSON.stringify({ version: store.version, sequence: store.sequence ?? 0 })],
      ...Object.entries(store.sessions).map(([k, v]) => [`session:${k}`, JSON.stringify(v)] as [string, string]),
      ...Object.entries(store.rooms).map(([k, v]) => [`room:${k}`, JSON.stringify(v)] as [string, string]),
    ]);
    return store;
  }
  write(changes: StoreChanges): void {
    for (const [key, value] of Object.entries(changes.put)) this.entries.set(key, value);
    for (const key of changes.remove) this.entries.delete(key);
    const store = storeFromEntries(this.entries);
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(store), { mode: 0o600 });
    renameSync(temp, this.file);
  }
}
