import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

const NETWORK_MODULES = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns', 'undici']
const TELEGRAM_LIBRARY = ['@mtcute/*', '@fuman/*']

const NO_DYNAMIC_IMPORT = {
  selector: 'ImportExpression',
  message: 'Use static imports here, so the import rules can check them.',
}
/** A text for the owner in the middle of the code would stay in one language. */
const NO_UKRAINIAN = ['Literal[value', 'TemplateElement[value.raw', 'JSXText[value'].map(
  (node) => ({
    selector: `${node}=/[\\u0400-\\u04FF]/]`,
    message: 'Texts live in src/shared/texts, in every language.',
  }),
)
/** The texts themselves, a table of old letters, and what only tests and the demo show. */
const MAY_BE_UKRAINIAN = [
  'src/shared/texts/uk*.ts',
  'src/core/zip-names.ts',
  'src/main/demo.ts',
  'src/**/testing/**',
  'src/**/*.test.{ts,tsx}',
]

export default defineConfig(
  { ignores: ['out/', 'dist/', 'release/', 'coverage/'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.web.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: 'error',
    },
  },
  {
    files: ['**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: MAY_BE_UKRAINIAN,
    rules: { 'no-restricted-syntax': ['error', ...NO_UKRAINIAN] },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'electron/*', 'node:*'],
              message: 'The window has no system access: go through window.teka.',
            },
            {
              group: ['**/main/**', '**/preload/**'],
              message: 'The window talks to main only through src/shared.',
            },
            {
              group: TELEGRAM_LIBRARY,
              message: 'Only src/main talks to Telegram.',
            },
          ],
        },
      ],
    },
  },
  {
    // The logic must stay testable without Electron and without the network.
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'electron/*'],
              message: 'src/core and src/shared must not know about Electron.',
            },
            {
              group: ['**/main/**', '**/preload/**', '**/renderer/**'],
              message: 'src/core and src/shared must not depend on the app layers.',
            },
            {
              group: NETWORK_MODULES.flatMap((name) => [name, `node:${name}`]),
              message: 'src/core and src/shared must not use the network.',
            },
            {
              group: TELEGRAM_LIBRARY,
              message: 'The logic knows only src/core/telegram.ts, not the library behind it.',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'fetch', 'WebSocket', 'XMLHttpRequest', 'require'],
      'no-restricted-syntax': ['error', NO_DYNAMIC_IMPORT],
    },
  },
  {
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts'],
    ignores: MAY_BE_UKRAINIAN,
    rules: { 'no-restricted-syntax': ['error', NO_DYNAMIC_IMPORT, ...NO_UKRAINIAN] },
  },
  prettier,
)
