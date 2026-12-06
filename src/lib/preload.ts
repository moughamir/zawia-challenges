/*
  Route prefetch. Hovering or focusing an internal link warms the page chunk so
  the route transition never has to show a Suspense blank behind the curtain.
  Paths are matched here rather than in router.tsx to keep the import graph a
  tree: this module only reaches into pages.
*/
const LOADERS: Record<string, () => Promise<unknown>> = {
  '/demo': () => import('../pages/Demo'),
  '/reports': () => import('../pages/Reports'),
  '/reports/:id': () => import('../pages/Report'),
  '/library': () => import('../pages/Library'),
  '/assessments': () => import('../pages/Assessments'),
  '/pricing': () => import('../pages/Pricing'),
  '/request-demo': () => import('../pages/RequestDemo'),
  '/signup': () => import('../pages/Signup'),
  '/developers': () => import('../pages/Developers'),
  '/styleguide': () => import('../pages/Styleguide'),
}

const loaded = new Set<string>()

/** Fetch the page chunk for `href` once. Safe to call on every hover. */
export function preloadRoute(href: string) {
  const path = (href.split('#')[0] ?? '').split('?')[0] || '/'
  const key = path in LOADERS ? path : path.startsWith('/reports/') ? '/reports/:id' : null
  if (!key || loaded.has(key)) return
  loaded.add(key)
  void LOADERS[key]!()
}
