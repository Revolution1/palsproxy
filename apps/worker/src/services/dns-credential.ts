import type {Bindings} from '../types.ts';
import {unseal} from '../crypto/secrets.ts';
export const dnsCredentialPurpose=(id:string,owner:string,revision:number)=>JSON.stringify(['dns-connection',id,owner,revision]);
export type DNSCredentialRow={id:string;owner_id:string;revision:number;token_sealed:string;zone_id:string;zone_name:string;names:string};
export async function decodeDNSCredential(env:Bindings,row:DNSCredentialRow){return {token:await unseal(env.DATA_ENCRYPTION_KEY,row.token_sealed,dnsCredentialPurpose(row.id,row.owner_id,row.revision)),zone_id:row.zone_id,zone_name:row.zone_name,names:JSON.parse(row.names) as string[]};}
