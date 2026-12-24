import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '.tools/**',
      '.dev/**',
      'target/**',
      'designs/**',
      'packages/crypto/wasm/**',
    ],
  },
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Nothing may be stored in the browser.' },
        { name: 'sessionStorage', message: 'Nothing may be stored in the browser.' },
        { name: 'indexedDB', message: 'Nothing may be stored in the browser.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Raw HTML could run code from decrypted content.',
        },
        {
          selector: 'AssignmentExpression[left.property.name=/^(inner|outer)HTML$/]',
          message: 'Raw HTML could run code from decrypted content.',
        },
      ],
    },
  },
  {
    // Tests look into the browser storage to prove that it is empty.
    files: ['tests/**'],
    rules: { 'no-console': 'off', 'no-restricted-globals': 'off' },
  },
  { files: ['scripts/**', 'installer/**'], rules: { 'no-console': 'off' } },
);
