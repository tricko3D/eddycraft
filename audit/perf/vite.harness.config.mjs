// Audit-only Vite config: the app's own config plus one plugin that injects
// the harness entry ahead of src/main.tsx. Run from the repo root:
//   npx vite --config audit/perf/vite.harness.config.mjs
import {defineConfig, mergeConfig} from 'vite';
import base from '../../vite.config.ts';
export default mergeConfig(base, defineConfig({
  server: {port: 1431, strictPort: true, host: '127.0.0.1'},
  plugins: [{
    name: 'audit-harness',
    transformIndexHtml(html) {
      return html.replace('<script type="module" src="/src/main.tsx"></script>',
        '<script type="module" src="/audit/perf/harness-entry.ts"></script>\n    <script type="module" src="/src/main.tsx"></script>');
    },
  }],
}));
