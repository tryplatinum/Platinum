// One run at a time for each key. A second call made while the first is still
// going gets the first one's promise and starts nothing of its own, so two
// presses of the same button are one piece of work.

/**
 * A guard for one button or form: while its work is running a second press
 * (a double click, Enter pressed twice, a submit before the busy state has
 * drawn) starts nothing and resolves to `undefined`. Unlike `oneAtATime` it
 * does not wait for the first: the first press reports for both.
 */
export function onlyOne(): <T>(work: () => Promise<T>) => Promise<T | undefined> {
  let running = false
  return async (work) => {
    if (running) return undefined
    running = true
    try {
      return await work()
    } finally {
      running = false
    }
  }
}

export function oneAtATime<K, T>(run: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const going = new Map<K, Promise<T>>()
  return (key) => {
    const already = going.get(key)
    if (already) return already
    const started = run(key).finally(() => going.delete(key))
    going.set(key, started)
    return started
  }
}
