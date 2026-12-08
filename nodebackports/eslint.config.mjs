import { globalIgnores } from 'eslint/config'
import nodeCoreConfig, { nodeCoreLibRules } from './eslint/index.mjs'

export default [
  globalIgnores([
    '**/node_modules/**',
    'dist/**',
    'eslint/**',
    'lib/**/*.d.ts',
  ]),
  ...nodeCoreConfig,
  {
    files: ['lib/**/*.{js,cjs}'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        process: 'readonly',
        exports: 'readonly',
        module: 'readonly',
      },
    },
    rules: {
      ...nodeCoreLibRules,
    },
  },
]
