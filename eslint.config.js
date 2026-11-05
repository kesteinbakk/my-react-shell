import tseslint from 'typescript-eslint'
import myKit from '@kesteinbakk/my-kit/eslint'

// The kit's lint preset: the static twin of strict mode (`setKitStrict(true)` in
// src/test/setup.ts). It refuses raw buttons, a glyph in a plain `Button`, an icon beside
// an action preset, a create hidden in the header's ⋯ and raw emoji in JSX, and names the
// kit component to use. Keep it in every project copied from the scaffold; add the app's
// own rules beside it.
export default tseslint.config(
  // `.claude/` holds agent worktrees and synced skills — not this project's source.
  { ignores: ['dist', 'dist-harness', 'convex/_generated', 'src/routeTree.gen.ts', '.claude'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    ...myKit.configs.recommended,
  },
)
