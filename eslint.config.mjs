// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'
import prettierRecommended from 'eslint-plugin-prettier/recommended'

export default withNuxt([
  {
    ignores: ['*.mjs', 'app/clients/**/**'],
  },
  prettierRecommended,
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.vue'],
    plugins: {
    },
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      "@typescript-eslint/consistent-type-imports": "off"
    },
  },
  {
    // Pug templates are invisible to ESLint, so it cannot tell which <script>
    // bindings the template references — enabling `vars` checking would
    // false-positive on every template-only binding. We therefore ignore all
    // vars (varsIgnorePattern matches any name) but still catch the symbols a
    // template can NEVER reach: unused function parameters and unused caught
    // errors. This recovers part of the dead-code detection lost because
    // noUnusedLocals/noUnusedParameters are disabled in tsconfig.typecheck.json
    // for the Pug/vue-tsc blind spot. Pure .ts/.tsx files keep full coverage
    // (rule below).
    files: ['**/*.vue'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
          vars: 'all',
          varsIgnorePattern: '.',
        },
      ],
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
])
