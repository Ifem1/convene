import {build} from 'esbuild';
import {copyFile,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import manifest from '../circuits/protocol/public-inputs.json' with {type:'json'};
const sha=data=>createHash('sha256').update(data).digest('hex');
const circuits=JSON.parse(await readFile('circuits/protocol/relations.json'));
for(const kind of Object.keys(manifest)){
  const local=await readFile('circuits/protocol/'+kind+'/target/'+kind+'.json').catch(err=>{if(err.code!=='ENOENT')throw err;});
  if(local){
    const {abi,bytecode}=JSON.parse(local);
    if(JSON.stringify([abi,bytecode])!==JSON.stringify([circuits[kind].abi,circuits[kind].bytecode]))throw Error('Rebuild pinned relations before release');
  }
  const vk=(await readFile('evidence/proofs/'+kind+'/vk')).toString('base64');
  if(circuits[kind].vk!==vk)throw Error('Verification key mismatch');
}
const src=JSON.stringify(circuits);
await writeFile('dist/relations.json',src);
for(const [file,name,hash] of [
 ['bn254_g1_compressed.dat','g1','fad8203ae1fd103658d4bb33b2b4cf126a28352b5de4684737cff23cc15fb94b'],
 ['bn254_g2.dat','g2','01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f']]){
  const data=process.env.CONVENE_CRS_DIR ? await readFile(process.env.CONVENE_CRS_DIR+'/'+file) :
    execFileSync('curl',['-fsSL','--max-time','90','--range',name==='g1'?'0-4194303':'0-127','https://crs.aztec-cdn.foundation/'+file.slice(6)],{maxBuffer:4194305});
  if(sha(data)!==hash)throw Error('Setup data mismatch');
  await writeFile('dist/'+name+'.bin',data);
}
for(const file of ['acvm_js/web/acvm_js_bg.wasm','noirc_abi/web/noirc_abi_wasm_bg.wasm'])
  await copyFile('node_modules/@noir-lang/'+file,'dist/'+file.split('/').pop());
await build({entryPoints:['apps/client/prover.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',splitting:true,
  define:{RELATIONS_HASH:JSON.stringify(sha(src))},minify:true,legalComments:'external'});

const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const start=[...seq(8,i=>'enroll'+i),'replace','consent'];
const sets={
  success:[...start,...seq(8,i=>'d0-'+i),...seq(9,i=>'launch'+i),'reclaim','disclose'],
  cascade:['enroll0',...seq(6,i=>'failenroll'+(i+1)),...seq(7,i=>'faild0-'+i),...seq(7,i=>'faild1-'+i).filter(x=>x!=='faild1-1')],
  withheld:[...start,'d0-0',...seq(9,i=>'cancel'+i),'reclaim'],
  worst:[...seq(8,i=>'worstenroll'+i),...seq(8,p=>seq(8-p,i=>'worstd'+p+'-'+(i+p))).flat()]
};
const records={};
const {metrics}=JSON.parse(await readFile('evidence/proofs/synthetic-benchmarks.json'));
for(const name of new Set(Object.values(sets).flat())){
  const base='contracts/fixtures/'+name;
  const bytes=(await readFile(base+'.proof')).toString('base64');
  const publicInputs=(await readFile(base+'.pub')).toString('hex').match(/.{64}/g).map(x=>'0x'+x);
  records[name]={kind:metrics.find(v=>v.name===name).p,bytes,publicInputs};
}
await writeFile('dist/records.json',JSON.stringify({sets,records}));
await copyFile('circuits/protocol/public-inputs.json','dist/manifest.json');
await copyFile('evidence/flap-convene-149851150.log','dist/fork.txt');

await build({entryPoints:['apps/client/studio.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',define:{RECORDS_HASH:JSON.stringify(sha(JSON.stringify({sets,records})))},minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/recovery.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/deposit.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/credential.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/verify-disclosure.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/replace.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await copyFile('evidence/deployments/testnet-cancellation-manifest.json','dist/cancellation-manifest.json');

await build({entryPoints:['apps/client/create.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/manage.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});

await build({entryPoints:['apps/client/salt-worker.js'],bundle:true,format:'esm',target:'es2023',outdir:'dist',minify:true,legalComments:'external'});
