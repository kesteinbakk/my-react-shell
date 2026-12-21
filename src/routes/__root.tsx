import { createRootRoute, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { ToastProvider } from '@kesteinbakk/my-kit/components'
import { ThemeProvider } from '@kesteinbakk/my-kit/theme'

export const Route = createRootRoute({
  component: RootLayout,
})

// The scaffold wraps its routes in <ThemeProvider> the way a project built from
// it does — imported from `@kesteinbakk/my-kit/theme` directly, which is the import
// a copied project keeps.
function RootLayout() {
  return (
    <ThemeProvider>
      {/* The passkey list edits names in place and reports them with a toast. */}
      <ToastProvider>
        <Outlet />
        {import.meta.env.DEV ? <TanStackRouterDevtools position="bottom-right" /> : null}
      </ToastProvider>
    </ThemeProvider>
  )
}
