import {z} from 'zod';

function boundedInteger(value:string,minimum:number,maximum:number):boolean {
 const number=Number(value);
 return Number.isInteger(number)&&String(number)===value&&number>=minimum&&number<=maximum;
}

/** Limit frame allocations while retaining the library's range/check syntax. */
export const anytlsPaddingSchema=z.array(z.string().min(1).max(512).regex(/^[^\r\n\u0000]+$/)).max(128).default([]).refine(lines=>{
 if(lines.length===0)return true;
 if(lines.join('\n').length>16384)return false;
 const seen=new Set<string>();
 for(const line of lines){
  const separator=line.indexOf('=');
  if(separator<1)return false;
  const key=line.slice(0,separator),value=line.slice(separator+1);
  if(seen.has(key))return false;
  seen.add(key);
  if(key==='stop'){
   if(!boundedInteger(value,0,128))return false;
   continue;
  }
  if(!boundedInteger(key,0,127))return false;
  let total=0;
  for(const part of value.split(',')){
   if(part==='c')continue;
   const range=part.split('-');
   if(range.length!==2||!boundedInteger(range[0],1,65535)||!boundedInteger(range[1],1,65535))return false;
   total+=Math.max(Number(range[0]),Number(range[1]));
   if(total>65535)return false;
  }
 }
 return seen.has('stop');
});
