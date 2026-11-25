import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // The domain logic and stores never touch the DOM, so tests run in plain Node.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
