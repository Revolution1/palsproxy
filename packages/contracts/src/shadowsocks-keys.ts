import {z} from "zod";
export const shadowsocksCipherSchema=z.enum(["aes-128-gcm","aes-256-gcm","chacha20-ietf-poly1305","2022-blake3-aes-128-gcm","2022-blake3-aes-256-gcm","2022-blake3-chacha20-poly1305"]);
export const sourceShadowsocksCipherSchema=shadowsocksCipherSchema;
export function shadowsocksKeySize(cipher:string):number {return cipher==="2022-blake3-aes-128-gcm"?16:(cipher==="2022-blake3-aes-256-gcm"||cipher==="2022-blake3-chacha20-poly1305")?32:0;}
export function validShadowsocksKey(cipher:string,key:string):boolean {
 try {const size=shadowsocksKeySize(cipher),raw=atob(key);return size>0 && raw.length===size && btoa(raw)===key;}catch{return false;}
}
export function validShadowsocksPassword(cipher:string,password:string):boolean {
 if(!shadowsocksKeySize(cipher))return true;
 const keys=password.split(":");return (cipher!=="2022-blake3-chacha20-poly1305"||keys.length===1) && keys.length<=8 && keys.every(key=>validShadowsocksKey(cipher,key));
}
