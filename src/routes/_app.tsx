import { createFileRoute, Outlet } from '@tanstack/react-router'
import { AppFrame } from '../shell/AppFrame'

// Every route under `_app/` renders inside the base frame. Routes outside it (`/login`)
// are full-page screens of their own — a sign-in card on a template frame.
export const Route = createFileRoute('/_app')({
  component: () => (
    <AppFrame>
      <Outlet />
    </AppFrame>
  ),
})
