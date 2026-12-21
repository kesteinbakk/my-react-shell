import { createFileRoute, Link } from '@tanstack/react-router'
import { Button } from '@kesteinbakk/my-kit/components'
import { useTheme } from '@kesteinbakk/my-kit/theme'

export const Route = createFileRoute('/_app/')({
  component: ThemeSmokeTest,
})

// The harness's in-browser theme/provider behavior check, rendered inside the base
// frame (`../_app.tsx`) the way every page of a copied app is (strategy D7): drive the
// live useTheme() controls — palette select, light/dark, follow-system, cycle —
// and eyeball one elevated surface to catch FOUC, system-follow, persistence, and
// palette resolution that typecheck can't. The full per-token palette reference is
// the demo's job (my-shell-demo → PaletteReference), not the harness.
function ThemeSmokeTest() {
  const { theme, mode, isDark, isSystemMode, themes, setTheme, toggleMode, setSystemMode, cycleTheme } =
    useTheme()

  return (
    // Bare content: the base frame (AppFrame) pads the page and sets its width.
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">my-shell · theme smoke-test</h1>
        <p className="text-sm" style={{ color: 'var(--color-text-tertiary)' }}>
          Active: <strong>{theme}</strong> · <strong>{mode}</strong>
          {isSystemMode ? ' (following system)' : ''}
        </p>
        <p className="text-sm">
          <Link to="/login">Sign in</Link> · <Link to="/account">Account · passkeys</Link>
        </p>
      </header>

      {/* Palette selector — exercises setTheme + live re-theming */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-secondary)' }}>
          Palette
        </h2>
        <div className="flex flex-wrap gap-2">
          {themes.map((t) => {
            const active = t.name === theme
            return (
              <Button
                key={t.name}
                size="sm"
                variant={active ? 'solid' : 'outline'}
                tone={active ? 'primary' : 'neutral'}
                aria-pressed={active}
                onClick={() => setTheme(t.name)}
                title={t.description}
              >
                {t.label}
              </Button>
            )
          })}
        </div>
      </section>

      {/* Mode + system controls — toggleMode / setSystemMode / cycleTheme */}
      <section className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" tone="neutral" onClick={toggleMode}>
          {isDark ? '☾ Dark' : '☀ Light'} — toggle
        </Button>
        <Button
          size="sm"
          variant={isSystemMode ? 'solid' : 'outline'}
          tone={isSystemMode ? 'primary' : 'neutral'}
          aria-pressed={isSystemMode}
          onClick={() => setSystemMode(!isSystemMode)}
        >
          Follow system
        </Button>
        <Button size="sm" variant="outline" tone="neutral" onClick={cycleTheme}>
          Cycle palette →
        </Button>
      </section>

      {/* One elevated surface — eyeball that the active palette resolves, reads in
          both modes, and applies without a flash. */}
      <section
        className="rounded-lg p-5"
        style={{
          backgroundColor: 'var(--color-surface-raised)',
          border: '1px solid var(--color-border-primary)',
          boxShadow: '0 4px 12px var(--color-shadow-md)',
        }}
      >
        <h3 style={{ color: 'var(--color-text-heading)' }} className="text-lg font-semibold">
          Sample card on surface-raised
        </h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          Body text in <span style={{ color: 'var(--color-text-primary)' }}>primary</span>,{' '}
          <span style={{ color: 'var(--color-text-secondary)' }}>secondary</span>, and{' '}
          <span style={{ color: 'var(--color-text-muted)' }}>muted</span> tones, plus a{' '}
          <a href="#smoke-test" className="link">
            themed link
          </a>
          .
        </p>
      </section>
    </div>
  )
}
