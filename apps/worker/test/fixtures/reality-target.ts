import {createServer} from 'node:tls';
import type {Socket} from 'node:net';
import type {TestContext} from 'node:test';

/** Local TLS 1.3 target for real Reality transport integration. */
export async function realityTarget(t:TestContext,key:Buffer,cert:Buffer):Promise<string> {
 const sockets=new Set<Socket>();
 const server=createServer({key,cert,minVersion:'TLSv1.3',ALPNProtocols:['h2','http/1.1']},socket=>socket.resume());
 server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));socket.setTimeout(10000,()=>socket.destroy());});
 server.on('tlsClientError',()=>{});
 t.after(async()=>{for(const socket of sockets)socket.destroy();await new Promise<void>(resolve=>server.close(()=>resolve()));});
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolve();});});
 return '127.0.0.1:'+(server.address() as {port:number}).port;
}
