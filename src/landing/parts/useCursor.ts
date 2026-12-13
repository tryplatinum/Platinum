import { useEffect, type RefObject } from 'react'
import { finePointer, still } from './motion'

/**
 * The spark that follows a mouse, growing over anything clickable. Off on touch
 * and with reduced motion. The element is fixed, on its own layer, and only its
 * own transform and class change, so it never makes a scene repaint.
 */
export function useCursor(spark: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const cur = spark.current
    if (!cur || !finePointer() || still()) return
    let cx = 0
    let cy = 0
    let tx = 0
    let ty = 0
    let raf = 0
    const follow = () => {
      cx += (tx - cx) * 0.2
      cy += (ty - cy) * 0.2
      cur.style.transform = `translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px)`
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.2 ? requestAnimationFrame(follow) : 0
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      cur.classList.add('on')
      tx = e.clientX
      ty = e.clientY
      cur.classList.toggle('big', Boolean((e.target as Element | null)?.closest?.('a,button,input,select,.ph')))
      if (!raf) raf = requestAnimationFrame(follow)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
      cur.classList.remove('on', 'big')
    }
  }, [spark])
}
