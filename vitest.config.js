import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['server/test/**/*.test.js', 'client/src/**/*.test.{js,jsx}'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
