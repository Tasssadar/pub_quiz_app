export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/eslint'],
  ssr: false,
  devtools: { enabled: false },
  app: {
    head: {
      htmlAttrs: { lang: 'cs' },
      title: 'Pub kvíz',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  css: ['~/assets/css/framework.css', '~/assets/css/main.scss'],
  compatibilityDate: '2025-07-15',
  typescript: {
    strict: true,
    tsConfig: {
      vueCompilerOptions: {
        plugins: ['@vue/language-plugin-pug'],
      },
    },
  },
  eslint: {
    config: { stylistic: true },
  },
  router: {
    base: '/dist/',
  },
})
