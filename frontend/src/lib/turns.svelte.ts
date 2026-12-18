/**
 * Writes that take turns: each waits for the one before it to finish, so it builds what it
 * sends from what the one before left, two changes made in quick succession both stick, and
 * answers cannot arrive out of order. The controls that start them stay usable meanwhile, and
 * keep the keyboard's focus, rather than being disabled while a write is on its way.
 */
export class Turns {
  /** How many tasks are waiting their turn or running. */
  private pending = $state(0);
  /** The last task started, which the next waits for. */
  private queue: Promise<void> = Promise.resolve();

  /** Whether a task is waiting its turn or running. */
  get busy(): boolean {
    return this.pending > 0;
  }

  /** Run `task` once the tasks before it are done, and answer what it answers. */
  async run<T>(task: () => Promise<T>): Promise<T> {
    // With nothing before it, a task starts at once rather than a turn of the event loop later.
    const before = this.pending > 0 ? this.queue : null;
    this.pending++;
    let finished!: () => void;
    this.queue = new Promise((resolve) => (finished = resolve));
    if (before) await before;
    try {
      return await task();
    } finally {
      this.pending--;
      finished();
    }
  }
}
