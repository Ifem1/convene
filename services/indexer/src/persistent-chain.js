import { DatabaseSync } from 'node:sqlite';
import { createChain, reconcile, publicLogs } from './canonical-chain.js';

// Public chain data only. The caller must authenticate its RPC source, request
// every relevant log and choose a trustworthy anchor. Depth is not finality.
export class PersistentChain {
  constructor(path,config) {
    const initial=createChain(config);
    this.db=new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS chain (id INTEGER PRIMARY KEY CHECK(id=1),state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS index_metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    this.db.prepare('INSERT OR IGNORE INTO chain VALUES(1,?)').run(JSON.stringify(initial));
    const stored=this.snapshot();
    if(stored.chainId!==initial.chainId||stored.anchor.number!==initial.anchor.number||stored.anchor.hash!==initial.anchor.hash||stored.confirmations!==initial.confirmations){
      this.db.close();throw Error('Stored checkpoint differs from configuration');
    }
  }
  snapshot(){return JSON.parse(this.db.prepare('SELECT state FROM chain WHERE id=1').get().state);}
  watchedAddresses(){const row=this.db.prepare("SELECT value FROM index_metadata WHERE key='addresses'").get();return row?JSON.parse(row.value):null;}
  bindAddresses(addresses){
    if(!Array.isArray(addresses)||addresses.length<1||addresses.some(a=>typeof a!=='string'||!/^0x[0-9a-f]{40}$/.test(a))||new Set(addresses).size!==addresses.length)throw Error('Invalid watched addresses');
    const value=JSON.stringify([...addresses].sort());
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const stored=this.db.prepare("SELECT value FROM index_metadata WHERE key='addresses'").get();
      if(stored&&stored.value!==value)throw Error('Watched addresses differ: resync from a trusted anchor');
      // A previous checkpoint without an address binding cannot establish
      // whether it included every log for the newly supplied addresses.
      if(!stored){
        if(this.snapshot().blocks.length!==0)throw Error('Unbound historical checkpoint: resync from a trusted anchor');
        this.db.prepare("INSERT INTO index_metadata(key,value) VALUES ('addresses',?)").run(value);
      }
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  apply(candidate){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const result=reconcile(this.snapshot(),candidate);
      const watched=this.watchedAddresses();
      if(watched&&result.state.blocks.some(block=>block.logs.some(log=>!watched.includes(log.address))))throw Error('Log outside watched addresses');
      this.db.prepare('UPDATE chain SET state=? WHERE id=1').run(JSON.stringify(result.state));
      this.db.exec('COMMIT');
      return {removed:result.removed,added:result.added};
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  logs(){const state=this.snapshot();if(state.blocks.length&&!this.watchedAddresses())throw Error('Unbound historical checkpoint: resync from a trusted anchor');return publicLogs(state);}
  close(){this.db.close();}
}
