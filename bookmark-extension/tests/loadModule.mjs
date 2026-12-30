import { build } from 'vite';

// Run the actual TypeScript modules on the project's existing Node 18 + Vite toolchain.
export async function loadModule(entry) {
  const bundle = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, formats: ['es'] } },
  });
  const { code } = (bundle[0] ?? bundle).output[0];
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
