// Run only with an isolated chain-97 signer and a reviewed launcher allowlist.
// Pass the private key via file descriptor 3. Do not place it in argv or logs.
import {readFileSync} from 'node:fs';
import {JsonRpcProvider,Wallet,getAddress} from 'ethers';
import {Relay} from './relay.js';
import {createRelayServer} from './http.js';

async function main(){
  const [configPath,databasePath]=process.argv.slice(2);
  if(!configPath||!databasePath)throw Error();
  const config=JSON.parse(readFileSync(configPath,'utf8'));
  if(config.chainId!==97||typeof config.rpc!=='string'||!Number.isSafeInteger(config.port)||config.port<1||config.port>65535)throw Error();
  const allowed={};
  for(const [address,entry] of Object.entries(config.launchers)){
    if(getAddress(address)!==address||!/^0x[0-9a-f]{64}$/.test(entry.codeHash)||!/^\d+$/.test(entry.policy))throw Error();
    allowed[address]=entry;
  }
  if(!Object.keys(allowed).length)throw Error();
  const provider=new JsonRpcProvider(config.rpc,97,{staticNetwork:true});
  if(await provider.send('eth_chainId',[])!=='0x61')throw Error();
  const signer=new Wallet(readFileSync(3,'utf8').trim(),provider);
  const relay=new Relay(databasePath,provider,signer,allowed,{gasPriceCap:BigInt(config.gasPriceCap),depth:config.confirmations,limit:config.requestsPerMinute});
  const server=createRelayServer(relay,{allowedOrigin:config.allowedOrigin});
  relay.prune();
  const timer=setInterval(()=>relay.prune(),60*60*1000);timer.unref();
  server.listen(config.port,'127.0.0.1',()=>console.log('Convene relay listening on loopback'));
  const close=()=>server.close(()=>{clearInterval(timer);relay.close();provider.destroy();});
  process.once('SIGINT',close);process.once('SIGTERM',close);
}
main().catch(()=>{console.error('Relay configuration or chain verification failed');process.exitCode=1});
