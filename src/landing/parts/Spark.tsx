/** The four-pointed spark: the brand's mark, and the only thing on the page that moves by itself. Decorative. */
export const SPARK_PATH = 'M12 0c1 6.5 4.8 10.3 12 12-7.2 1.7-11 5.5-12 12-1-6.5-4.8-10.3-12-12 7.2-1.7 11-5.5 12-12z'

export function Spark({ fill = 'currentColor', className }: { fill?: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d={SPARK_PATH} fill={fill} />
    </svg>
  )
}
