import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^(_|T$)' }],
      'no-restricted-properties': ['error',
        { property: 'innerHTML', message: 'Use textContent / DOM APIs; no innerHTML on untrusted text.' },
        { property: 'outerHTML', message: 'Use DOM APIs; no HTML strings.' },
        { property: 'insertAdjacentHTML', message: 'Use DOM APIs; no HTML strings.' },
        { object: 'document', property: 'write', message: 'document.write is not allowed.' },
      ],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
    },
  },
  {
    // The demo's live-code playground deliberately runs example code; the library may not.
    files: ['apps/demo/src/playground.tsx'],
    rules: { 'no-new-func': 'off' },
  },
);
