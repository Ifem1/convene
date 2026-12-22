import {createServer} from 'node:http';

// Kept independent of a deployment provider. The relay validates all calldata.
// Proxies must suppress access logs and enforce TLS and ingress rate limits.
export function createRelayServer(relay,{maxBytes=65536,allowedOrigin}={}){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>65536)throw Error('Invalid request limit');
  if(allowedOrigin && (!/^https:\/\/[^/]+$/.test(allowedOrigin) || new URL(allowedOrigin).origin!==allowedOrigin))throw Error('Invalid allowed origin');
  const json=(response,status,body)=>{
    response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    response.end(JSON.stringify(body));
  };
  return createServer(async(request,response)=>{
    try{
      if(request.headers.origin && request.headers.origin!==allowedOrigin)return json(response,403,{error:'Origin not allowed'});
      if(request.headers.origin){response.setHeader('Access-Control-Allow-Origin',allowedOrigin);response.setHeader('Vary','Origin');}
      if(request.method==='OPTIONS'){
        if(!['/v1/relay','/v1/status'].includes(request.url)||!request.headers.origin||request.headers['access-control-request-method']!=='POST'||(request.headers['access-control-request-headers']??'').toLowerCase()!=='content-type')return json(response,403,{error:'Preflight not allowed'});
        response.writeHead(204,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'});return response.end();
      }
      const url=new URL(request.url,'http://localhost');
      if(url.search || url.hash)return json(response,404,{error:'Not found'});
      if(request.method==='GET'&&url.pathname==='/health')return json(response,200,{status:'ok'});
      if(request.method!=='POST'||!['/v1/relay','/v1/status'].includes(url.pathname))return json(response,404,{error:'Not found'});
      if(request.headers['content-type']!=='application/json')return json(response,415,{error:'Expected JSON'});
      const chunks=[];let size=0;
      for await(const chunk of request){
        size+=chunk.length;
        if(size>maxBytes)return json(response,413,{error:'Request too large'});
        chunks.push(chunk);
      }
      let payload;
      try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return json(response,422,{error:'Invalid request'});}
      if(url.pathname==='/v1/status'){
        if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).join()!=='id'||typeof payload.id!=='string'||!/^0x[a-f0-9]{64}$/.test(payload.id))return json(response,422,{error:'Invalid request'});
        const result=await relay.status(payload.id);return json(response,result.status,result);
      }
      const result=await relay.submit(payload);
      return json(response,result.status,result);
    }catch{return json(response,503,{error:'Service unavailable'});}
  });
}
