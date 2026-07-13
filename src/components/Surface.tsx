import type { HTMLAttributes, ReactNode } from 'react'
import { cva } from 'class-variance-authority'
import { cn } from './cn'

/**
 * A rung of the semantic surface ladder — addressed by ROLE, not by how light or
 * dark it looks in one palette. The direction holds in both modes: `raised` reads
 * lifted above the card, `sunken` / `sunken-deep` read recessed below it, and the
 * `background*` rungs are the page canvas everything sits on. See the theme guide →
 * "The surface ladder" for the full mapping.
 */
export type SurfaceLevel =
  | 'raised'
  | 'primary'
  | 'sunken'
  | 'sunken-deep'
  | 'background'
  | 'background-secondary'

/** Structural style: a painted `filled` panel, or a transparent `outline` box. */
export type SurfaceVariant = 'filled' | 'outline'

/**
 * Optional cast/ambient elevation, tracking palette + mode via `--color-shadow-*`.
 * Left unset, a filled `primary` surface (the default content plane) defaults to
 * `card` so it reads as a lifted panel like `Card`; every other rung/variant stays
 * `none`. Pass `none` explicitly to opt a filled primary surface back to flat.
 */
export type SurfaceElevation = 'none' | 'card' | 'popover'

/** Corner rounding. `md` (0.5rem) matches `Card` / `InfoBox`. */
export type SurfaceRadius = 'none' | 'sm' | 'md' | 'lg'

const surfaceVariants = cva('mrs-surface', {
  variants: {
    level: {
      raised: 'mrs-surface--level-raised',
      primary: 'mrs-surface--level-primary',
      sunken: 'mrs-surface--level-sunken',
      'sunken-deep': 'mrs-surface--level-sunken-deep',
      background: 'mrs-surface--level-background',
      'background-secondary': 'mrs-surface--level-background-secondary',
    },
    variant: {
      filled: 'mrs-surface--filled',
      outline: 'mrs-surface--outline',
    },
    bordered: {
      true: 'mrs-surface--bordered',
      false: '',
    },
    elevation: {
      none: '',
      card: 'mrs-surface--elev-card',
      popover: 'mrs-surface--elev-popover',
    },
    radius: {
      none: 'mrs-surface--radius-none',
      sm: 'mrs-surface--radius-sm',
      md: 'mrs-surface--radius-md',
      lg: 'mrs-surface--radius-lg',
    },
  },
  defaultVariants: {
    level: 'primary',
    variant: 'filled',
    elevation: 'none',
    radius: 'md',
  },
})

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  /** Which ladder rung to paint. Defaults to `primary` (the card plane). */
  level?: SurfaceLevel
  /** `filled` (painted, default) or `outline` (transparent + border). */
  variant?: SurfaceVariant
  /**
   * Hairline border. Defaults to `true` for `outline` (it reads by its border) and
   * `false` for `filled` (it reads by its fill) — pass explicitly to override either.
   */
  bordered?: boolean
  /**
   * Cast/ambient shadow. When unset, a filled `primary` surface defaults to `card`
   * (the default content plane reads as a lifted panel); every other rung/variant
   * defaults to `none`. Pass `card` for panels, `popover` for floating chrome, or
   * `none` to force a filled primary surface flat.
   */
  elevation?: SurfaceElevation
  /** Corner rounding. Defaults to `md`. */
  radius?: SurfaceRadius
  children?: ReactNode
}

/**
 * The neutral, role-parameterized surface primitive: a themed `<div>` painted on any
 * rung of the semantic surface ladder, so you never hand-pick a `--color-surface-*`
 * token on a bare element. It owns everything theme-token-coupled — the fill, the
 * border, the elevation, and the paired foreground `color` (so nested text can't wash
 * out) — and leaves layout (padding, gap, flow) to your own `className`.
 *
 * Reach for `Surface` when you need a themed region that isn't a `Card` — a recessed
 * well, a raised side panel, a banded section — and for a full card use `Card`, which
 * is `Surface level="primary"` with the kit's card chrome baked in.
 *
 * ```tsx
 * <Surface level="sunken" className="p-4">A recessed well.</Surface>
 * <Surface level="raised" elevation="popover" className="p-3">Floating panel.</Surface>
 * <Surface variant="outline" className="p-4">Outline-only box on the canvas.</Surface>
 * ```
 */
export function Surface({
  level,
  variant = 'filled',
  bordered,
  elevation,
  radius,
  className,
  children,
  ...rest
}: SurfaceProps) {
  // Border default follows the variant: an outline box needs its border to read; a
  // filled panel reads by its fill. An explicit `bordered` overrides either.
  const resolvedBordered = bordered ?? variant === 'outline'
  // Elevation default is conditional on level + variant — cva's `defaultVariants`
  // can't express that. The filled `primary` rung is the default content plane, so
  // it defaults to `card` (matching `Card`, which bakes in the same elevation); any
  // other rung or the transparent `outline` variant stays flat. An explicit
  // `elevation` (including `none`) always wins.
  const effectiveLevel = level ?? 'primary'
  const resolvedElevation =
    elevation ?? (effectiveLevel === 'primary' && variant === 'filled' ? 'card' : 'none')
  return (
    <div
      className={cn(
        surfaceVariants({
          level,
          variant,
          bordered: resolvedBordered,
          elevation: resolvedElevation,
          radius,
        }),
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}
