// Bundles src/ui.js into term.bundle.js. Node-only pieces of just-bash are stubbed out.
import { build } from 'esbuild';
// Writes ../term.bundle.js, the file index.html loads. Run: npm install && npm run build
const stub = { name: 'stub', setup(b) {
  b.onResolve({ filter: /^(node:zlib|turndown)$/ }, a => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'const no=()=>{throw new Error("not available in the browser")};export default no;export const gzipSync=no,gunzipSync=no,constants={};', loader: 'js' }));
} };
await build({ entryPoints: ['src/ui.js'], outfile: '../term.bundle.js', bundle: true, minify: true, format: 'iife', target: 'es2022', plugins: [stub], logLevel: 'info' });
