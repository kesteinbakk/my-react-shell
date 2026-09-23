import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { ConvexReactClient } from 'convex/react'
import { Card, CardContent } from '@kesteinbakk/my-kit/components'
import { PageFrame } from '@kesteinbakk/my-kit/templates'
import { ConvexAuthDefaultProvider } from '../auth/convex-auth'
import { SignInForm } from '../auth/sign-in-form'
import { createConvexClient } from '../providers/convexClient'

export const Route = createFileRoute('/login')({
  component: LoginRoute,
})

// The harness mounts Convex under this route only, never at the root: the client
// needs `VITE_CONVEX_URL`, `createConvexClient` rightly throws without it, and this
// repo has no `.env*` — a root mount would take the `/` theme smoke-test down with it.
// Here, a missing deployment throws on first render and the route's error boundary
// shows it. That is the fail-closed behaviour, not a bug to paper over.
//
// Created on first render and kept for the page's lifetime, so leaving and coming back
// reuses one connection instead of opening another.
let loginClient: ConvexReactClient | undefined

function loginConvexClient(): ConvexReactClient {
  if (loginClient === undefined) loginClient = createConvexClient()
  return loginClient
}

function LoginRoute() {
  const navigate = useNavigate()
  const client = loginConvexClient()

  return (
    <ConvexAuthDefaultProvider client={client}>
      <PageFrame roomy>
        <Card className="mx-auto w-full max-w-sm">
          <CardContent>
            <SignInForm onSignedIn={() => void navigate({ to: '/' })} />
          </CardContent>
        </Card>
      </PageFrame>
    </ConvexAuthDefaultProvider>
  )
}
