import { globalIgnores } from 'eslint/config';
import nodeCoreConfig, {
  nodeCoreLibRules,
} from '@fails-components/webtransport-node-backports/eslint';

export default [
  globalIgnores(['**/node_modules/**', 'dist/**', 'eslint/**', 'lib/**/*.d.ts']),
  ...nodeCoreConfig,
  {
    files: ['index.js', 'index.internal.js', 'lib/**/*.{js,cjs}'],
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
];
