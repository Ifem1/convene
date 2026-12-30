import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

test('fork RPC proxy rejects public-chain writes even in a batch',()=>{
 const out=execFileSync('python3',['scripts/test-archive-rpc-proxy.py'],{encoding:'utf8',timeout:10000});
 assert.match(out,/rejects individual and batched write requests/);
});
