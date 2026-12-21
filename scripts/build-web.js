import { cp, mkdir, rm } from 'node:fs/promises';
const output = new URL('../dist/', import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(new URL('../apps/web/', import.meta.url), output, { recursive: true });
await cp(new URL('../packages/policy/src/clearing.js', import.meta.url), new URL('clearing.js', output));
console.log('Built static research preview in dist/');
await import('./build-client.js');
