import { defineConfig, type PluginOption } from 'vite';
import { createHtmlPlugin } from 'vite-plugin-html';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  let a = 1;
  return {
    // plugins: getPlugins(command, mode),
    resolve: {
      alias: {
        '@': '/src'
      }
    },
    server: {
      port: 3000,
      open: true
    },
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      sourcemap: true,
    },
    // 开发模式下启用 source map
    css: {
      devSourcemap: true
    }
  }
});

function getPlugins(
  command: 'build' | 'serve',
  mode: string,
): PluginOption[] {
  const plugins: PluginOption = [];
  plugins.push(createHtmlPlugin({
    entry: mode === 'major' ? 'src/main.ts' : 'src/main2.ts'
  }));
  return plugins;
}