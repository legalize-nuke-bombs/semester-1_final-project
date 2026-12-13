export default {
  extends: ['stylelint-config-standard'],
  rules: {
    'selector-class-pattern': null,
  },
  ignoreFiles: [
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.runtime/**',
    '**/.cache/**',
  ],
}
