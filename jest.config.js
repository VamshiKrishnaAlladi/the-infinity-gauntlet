module.exports = {
    testEnvironment: 'jsdom',
    roots: [ '<rootDir>/tests', '<rootDir>/src' ],
    testMatch: [
        '**/*.test.js',
        '**/*.property.test.js'
    ],
    transform: {
        '\\.js$': [ 'babel-jest', {
            sourceType: 'unambiguous',
            plugins: [ '@babel/plugin-transform-modules-commonjs' ]
        } ]
    },
    collectCoverageFrom: [
        'src/**/*.js'
    ],
    coverageDirectory: 'coverage',
    coverageReporters: [ 'text', 'lcov', 'html' ],
    setupFilesAfterEnv: [ '<rootDir>/tests/setup.js' ],
    moduleFileExtensions: [ 'js', 'json' ],
    verbose: true
};
