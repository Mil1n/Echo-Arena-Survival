// Local production-build test adapter. Only built client assets and the worker
// root are served; no remote app deployment, database, or outbound requests.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../dist/server/index.js";

const dir=fileURLToPath(new URL("../dist/client/",import.meta.url));
const types={".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".json":"application/json",".webmanifest":"application/manifest+json",".png":"image/png",".svg":"image/svg+xml",".woff2":"font/woff2",".woff":"font/woff",".jpg":"image/jpeg",".webp":"image/webp"};
async function staticAsset(request){
  const pathname=new URL(request.url).pathname;
  if(pathname==="/"||pathname.includes("..")||!/^\/(?:assets\/[A-Za-z0-9._/-]+|sw\.js|manifest\.webmanifest|icon-192\.png|icon-512\.png|og\.png)$/.test(pathname))return new Response("Not found",{status:404});
  const file=resolve(dir,"."+pathname);
  if(!file.startsWith(dir.endsWith(sep)?dir:dir+sep))return new Response("Not found",{status:404});
  try{const info=await stat(file);if(!info.isFile())throw Error();return new Response(await readFile(file),{headers:{"content-type":types[extname(file)]||"application/octet-stream"}});}
  catch{return new Response("Not found",{status:404});}
}
const server=createServer(async(req,res)=>{
  try{
    const origin="http://127.0.0.1:"+server.address().port;
    const url=new URL(req.url,origin),request=new Request(url,{headers:req.headers,method:req.method});
    const response=url.pathname==="/"?await worker.fetch(request,{ASSETS:{fetch:staticAsset}},{waitUntil(){},passThroughOnException(){}}):await staticAsset(request);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){console.error(error);res.writeHead(500);res.end("Fixture server error");}
});
server.listen(0,"127.0.0.1",()=>console.log("PORT "+server.address().port));
