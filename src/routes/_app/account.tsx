import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useConvexAuth } from 'convex/react'
import { Text } from '@kesteinbakk/my-kit/components'
import { AccountPasskeys } from '../../auth/AccountPasskeys'
import { ConvexAuthDefaultProvider } from '../../auth/convex-auth'
import { harnessConvexClient } from '../../auth/harnessClient'

export const Route = createFileRoute('/_app/account')({
  component: AccountRoute,
})

// The account's sign-in settings, inside the base frame. Like `/login`, it mounts Convex
// itself (`harnessConvexClient`) because the harness runs without it at the root; a copied
// app mounts it once in `AppProviders` and this route is just the page.
function AccountRoute() {
  return (
    <ConvexAuthDefaultProvider client={harnessConvexClient()}>
      <Account />
    </ConvexAuthDefaultProvider>
  )
}

function Account() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading } = useConvexAuth()
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Account · sign-in</h1>
      {isLoading ? (
        <Text tone="muted">Loading…</Text>
      ) : isAuthenticated ? (
        <AccountPasskeys onSignedOut={() => void navigate({ to: '/login' })} />
      ) : (
        <Text tone="muted">
          You are not signed in. <Link to="/login">Sign in</Link>
        </Text>
      )}
    </div>
  )
}
