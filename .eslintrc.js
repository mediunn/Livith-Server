module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: 'tsconfig.json',
    tsconfigRootDir: __dirname,
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint/eslint-plugin'],
  extends: [
    'plugin:@typescript-eslint/recommended',
    'plugin:prettier/recommended',
  ],
  root: true,
  env: {
    node: true,
    jest: true,
  },
  ignorePatterns: ['.eslintrc.js', 'k6/**'],
  rules: {
    '@typescript-eslint/interface-name-prefix': 'off',
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
    // 외부 HTTP 호출은 Nest HttpService 경유 (ExternalApiMetricsService 메트릭 attach 지점 단일화)
    // 타입(AxiosError 등) import는 허용, axios 기본 인스턴스 import만 금지
    'no-restricted-imports': [
      'error',
      {
        paths: [
          {
            name: 'axios',
            importNames: ['default'],
            message:
              '외부 HTTP 호출은 @nestjs/axios HttpService를 사용하세요 (외부 API 메트릭 수집 지점).',
          },
        ],
      },
    ],
    'no-restricted-globals': [
      'error',
      {
        name: 'fetch',
        message:
          '외부 HTTP 호출은 @nestjs/axios HttpService를 사용하세요 (외부 API 메트릭 수집 지점).',
      },
    ],
  },
  overrides: [
    {
      // 테스트에서는 axios mock 등을 위해 허용
      files: ['**/*.spec.ts', 'test/**/*.ts'],
      rules: {
        'no-restricted-imports': 'off',
        'no-restricted-globals': 'off',
      },
    },
  ],
};
