import {
  storeFromEntries,
  type OnlinePersistence,
  type Store,
  type StoreChanges,
} from "../../src/game/online/store";

/** One storage row per entry (meta, room, session): only changed rows are written. */
export class DoPersistence implements OnlinePersistence {
  constructor(private storage: DurableObjectStorage) {}
  load(): Store | null {
    return storeFromEntries(this.storage.kv.list<string>());
  }
  write(changes: StoreChanges): void {
    for (const [key, value] of Object.entries(changes.put)) this.storage.kv.put(key, value);
    for (const key of changes.remove) this.storage.kv.delete(key);
  }
}
