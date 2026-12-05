import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Alias '@/…' ako v tsconfig.json, aby testy mohli importovať aj server actions.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
});
