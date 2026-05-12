// ESLint 9+ flat config.

const gjsGlobals = {
    console: 'readonly',
    globalThis: 'readonly',
    imports: 'readonly',
    ARGV: 'readonly',
    log: 'readonly',
    logError: 'readonly',
    print: 'readonly',
    printerr: 'readonly',
};

const nodeGlobals = {
    console: 'readonly',
    process: 'readonly',
    Buffer: 'readonly',
    __dirname: 'readonly',
    __filename: 'readonly',
    globalThis: 'readonly',
};

export default [
    {
        ignores: ['dist/**', 'schemas/gschemas.compiled', 'node_modules/**'],
    },
    {
        files: ['extension.js', 'prefs.js', 'lib/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: gjsGlobals,
        },
        rules: {
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
                caughtErrorsIgnorePattern: '^_',
            }],
            'no-undef': 'error',
            'no-empty': ['warn', {allowEmptyCatch: true}],
            'no-constant-condition': ['warn', {checkLoops: false}],
            'semi': ['error', 'always'],
            'no-trailing-spaces': 'error',
            'eol-last': ['error', 'always'],
        },
    },
    {
        files: ['tests/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: nodeGlobals,
        },
        rules: {
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
                caughtErrorsIgnorePattern: '^_',
            }],
            'semi': ['error', 'always'],
            'no-trailing-spaces': 'error',
            'eol-last': ['error', 'always'],
        },
    },
];
