// One run at a time for each key. A second call made while the first is still
// going gets the first one's promise and starts nothing of its own, so two
// presses of the same button are one piece of work.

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
