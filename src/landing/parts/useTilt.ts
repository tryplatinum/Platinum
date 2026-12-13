import { useEffect, type RefObject } from 'react'
import { finePointer, still } from './motion'

/**
 * Writes --mx and --my (each -0.5 to 0.5, the pointer's place on the screen) on
 * one scene, for a tilt or a glow that follows the mouse. At most one write an
 * animation frame, and none while the scene is not live (the engine's
 * `data-live`). Off on touch and with reduced motion.
 */
export function useTilt(scene: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!finePointer() || still()) return
    let raf = 0
    let mx = '0'
    let my = '0'
    const write = () => {
      raf = 0
      const el = scene.current
      if (!el || !el.hasAttribute('data-live')) return
      el.style.setProperty('--mx', mx)
      el.style.setProperty('--my', my)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      mx = (e.clientX / window.innerWidth - 0.5).toFixed(3)
      my = (e.clientY / window.innerHeight - 0.5).toFixed(3)
      if (!raf) raf = requestAnimationFrame(write)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
    }
  }, [scene])
}
