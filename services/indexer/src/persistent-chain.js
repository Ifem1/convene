import { DatabaseSync } from 'node:sqlite';
import { createChain, reconcile, publicLogs } from './canonical-chain.js';

// Public chain data only. The caller must authenticate its RPC source, request
// every relevant log and choose a trustworthy anchor. Depth is not finality.
export class PersistentChain {
  constructor(path,config) {
    const initial=createChain(config);
    this.db=new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS chain (id INTEGER PRIMARY KEY CHECK(id=1),state TEXT NOT NULL)');
    this.db.prepare('INSERT OR IGNORE INTO chain VALUES(1,?)').run(JSON.stringify(initial));
    const stored=this.snapshot();
    if(stored.chainId!==initial.chainId||stored.anchor.number!==initial.anchor.number||stored.anchor.hash!==initial.anchor.hash||stored.confirmations!==initial.confirmations){
      this.db.close();throw Error('Stored checkpoint differs from configuration');
    }
  }
  snapshot(){return JSON.parse(this.db.prepare('SELECT state FROM chain WHERE id=1').get().state);}
  apply(candidate){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const result=reconcile(this.snapshot(),candidate);
      this.db.prepare('UPDATE chain SET state=? WHERE id=1').run(JSON.stringify(result.state));
      this.db.exec('COMMIT');
      return {removed:result.removed,added:result.added};
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  logs(){return publicLogs(this.snapshot());}
  close(){this.db.close();}
}
