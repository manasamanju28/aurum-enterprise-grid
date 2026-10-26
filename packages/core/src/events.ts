import type { GridEvent, GridEventListener, GridEventType } from './types.js';

export class EventService<T = any> {
  private listeners = new Map<GridEventType | '*', Set<GridEventListener<T>>>();

  add(type: GridEventType | '*', fn: GridEventListener<T>): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
    return () => this.remove(type, fn);
  }

  remove(type: GridEventType | '*', fn: GridEventListener<T>): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(event: GridEvent<T>, callback?: GridEventListener<T>): void {
    const run = (fn: GridEventListener<T>) => {
      try {
        fn(event);
      } catch (err) {
        console.error(`Aurum Grid: error in "${event.type}" listener`, err);
      }
    };
    if (callback) run(callback);
    this.listeners.get(event.type)?.forEach(run);
    this.listeners.get('*')?.forEach(run);
  }

  clear(): void {
    this.listeners.clear();
  }

  count(): number {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }
}
