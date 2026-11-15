import {fromBinary,toBinary,toJson} from '@bufbuild/protobuf';
import {z} from 'zod';
import {mieruPatternDescriptor,mieruPatternEnums} from './generated/mieru-pattern.ts';

// Bounds mirror the pinned upstream trafficpattern.Validate. Wire decoding uses
// the generated descriptor and the Workers-compatible protobuf runtime.
const bound=(max:number)=>z.number().int().min(0).max(max).optional();
const semantic=z.object({
 seed:z.number().int().min(-2147483648).max(2147483647).optional(),
 unlockAll:z.boolean().optional(),
 tcpFragment:z.object({enable:z.boolean().optional(),maxSleepMs:bound(100)}).strict().optional(),
 nonce:z.object({type:z.union([z.string(),z.number().int()]).optional(),applyToAllUDPPacket:z.boolean().optional(),minLen:bound(12),maxLen:bound(12),customHexStrings:z.array(z.string().regex(/^(?:[a-fA-F0-9]{2}){0,12}$/)).optional()}).strict().refine(v=>v.minLen===undefined||v.maxLen===undefined||v.minLen<=v.maxLen).optional(),
 padding:z.object({maxMiddlePaddingLen:bound(255),maxEndPaddingLen:bound(255)}).strict().optional(),
 lowEntropy:z.object({mode:z.enum(mieruPatternEnums.LowEntropyMode).optional(),maskRotation:z.enum(mieruPatternEnums.LowEntropyMaskRotation).optional()}).strict().optional(),
}).strict();
export function validMieruTrafficPattern(value:string):boolean{
 try{
  if(!value||value.length>8192||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))return false;
  const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const message=fromBinary(mieruPatternDescriptor,bytes);
  const canonical=toBinary(mieruPatternDescriptor,message,{writeUnknownFields:false});
  if(canonical.length!==bytes.length||!canonical.every((v,i)=>v===bytes[i]))return false;
  return semantic.safeParse(toJson(mieruPatternDescriptor,message)).success;
 }catch{return false;}
}
export const mieruTrafficPatternSchema=z.string().max(8192).refine(validMieruTrafficPattern);
