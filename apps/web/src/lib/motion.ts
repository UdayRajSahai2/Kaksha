/** Whether the visitor asked their system for less motion; camera flights then jump instead. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
