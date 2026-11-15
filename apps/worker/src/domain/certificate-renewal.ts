/** Lifetime-relative fallback until the configured issuer supplies a CA renewal window. */
export function certificateRenewalAt(notBefore:string,notAfter:string){
 const start=Date.parse(notBefore),end=Date.parse(notAfter);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new Error('Invalid certificate validity');
 return Math.floor((start+(end-start)*2/3)/1000);
}
