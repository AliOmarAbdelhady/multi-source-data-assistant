import tseslint from 'typescript-eslint'

export default [
  { ignores: ['**/dist/**', '**/.expo/**', '**/android/**'] },
  ...tseslint.configs.recommended,
]
