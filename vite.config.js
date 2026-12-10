import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'
import { foundRoute } from './server/found.js'
import { collectionRoute } from './server/route.js'
import { staffRoute } from './server/staff.js'

export default defineConfig(({ mode }) => {
  // Read on the server only. Vite puts nothing in the page unless its name starts with VITE_.
  const env = loadEnv(mode, process.cwd(), '')
  // allowSample: npm run dev takes the sample STAFF_PIN and STAMP_SECRET when .env sets none. vite preview,
  // like npm start, refuses them.
  const mountRoutes = allowSample => (server) => {
    server.middlewares.use('/api/collection', collectionRoute(env))
    server.middlewares.use('/api/found', foundRoute(env, fetch, { allowSample }))
    server.middlewares.use('/api/staff', staffRoute(env, { allowSample }))
  }
  return {
    plugins: [vue(), { name: 'api-routes', configureServer: mountRoutes(true), configurePreviewServer: mountRoutes(false) }],
    test: {
      include: ['test/**/*.test.js'],
      server: { deps: { inline: [/@pincast\/placecard-kit/] } },
    },
  }
})
