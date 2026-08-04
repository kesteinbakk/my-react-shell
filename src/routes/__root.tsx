import { createRootRoute, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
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
      <Outlet />
      {import.meta.env.DEV ? <TanStackRouterDevtools position="bottom-right" /> : null}
    </ThemeProvider>
  )
}
