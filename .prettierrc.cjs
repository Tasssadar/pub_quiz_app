// @ts-check
/// <reference types="@prettier/plugin-pug/src/prettier" />

/**
 * @type {import('prettier').Options}
 */
module.exports = {
  plugins: ['@prettier/plugin-pug'],

  semi: false,
  singleQuote: true,
  trailingComma: 'es5',
  printWidth: 120,
  endOfLine: 'auto',
  tabWidth: 2,
  arrowParens: 'avoid',
  pugEmptyAttributes: 'none',
  pugSemi: true,
  pugSingleQuote: false,
  bracketSpacing: true,
  vueIndentScriptAndStyle: true,
}
