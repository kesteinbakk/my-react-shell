import type { ConvexReactClient } from 'convex/react'
import { createConvexClient } from '../providers/convexClient'

// The harness mounts Convex under the routes that need it only, never at the root: the client
// needs `VITE_CONVEX_URL`, `createConvexClient` rightly throws without it, and this repo has no
// `.env*` — a root mount would take the `/` theme smoke-test down with it. Here, a missing
// deployment throws on first render and the route's error boundary shows it. That is the
// fail-closed behaviour, not a bug to paper over.
//
// Created on first use and kept for the page's lifetime, so moving between `/login` and
// `/account` reuses one connection instead of opening another. A copied app mounts Convex once,
// in `AppProviders`, and deletes this file.
let client: ConvexReactClient | undefined

export function harnessConvexClient(): ConvexReactClient {
  if (client === undefined) client = createConvexClient()
  return client
}
