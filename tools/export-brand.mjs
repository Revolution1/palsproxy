import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import opentype from 'opentype.js';
import pngToIco from 'png-to-ico';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(root, 'assets/brand');
const require = createRequire(import.meta.url);
const source = await readFile(resolve(directory, 'source/mark.svg'), 'utf8');
const mark = source.match(/<g[\s\S]*<\/g>/)?.[0].replace('fill="#171717"', '');
if (!mark) throw new Error('Missing approved mark geometry');
const fontBytes = await readFile(require.resolve('@fontsource/inter/files/inter-latin-800-normal.woff'));
const font = opentype.parse(fontBytes.buffer.slice(fontBytes.byteOffset, fontBytes.byteOffset + fontBytes.byteLength));
// This fixed Latin wordmark needs glyph outlines and kerning, not contextual substitutions.
const wordPath = new opentype.Path();
const glyphs = [...'PalsProxy'].map(letter => font.charToGlyph(letter));
let pen = 0;
for (const [index,glyph] of glyphs.entries()) {
  wordPath.extend(glyph.getPath(pen, 0, 180));
  pen += ((glyph.advanceWidth ?? 0) + (glyphs[index+1] ? font.getKerningValue(glyph,glyphs[index+1]) : 0)) * 180 / font.unitsPerEm;
}
const box = wordPath.getBoundingBox();
const word = wordPath.toSVG(3).replace(/ fill="[^"]*"/g, '');
const scale = 142 / (box.y2 - box.y1);
const wordWidth = (box.x2 - box.x1) * scale;
const horizontalWidth = Math.ceil(358 + wordWidth);
const wordAt = (x,y,s=scale) => `<g transform="translate(${x} ${y}) scale(${s}) translate(${-box.x1} ${-box.y1})">${word}</g>`;
const svg = (width,height,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;
const variants = [];
for (const [tone,color] of [['black','#171717'],['white','#ffffff']]) {
  variants.push({name:`mark-${tone}`,width:304,height:294,body:`<g fill="${color}">${mark}</g>`,sizes:[32,64,128,256,512,1024],square:true});
  variants.push({name:`wordmark-${tone}`,width:Math.ceil(wordWidth),height:142,body:`<g fill="${color}">${wordAt(0,0)}</g>`,sizes:[256,512,1024,2048]});
  variants.push({name:`lockup-horizontal-${tone}`,width:horizontalWidth,height:294,body:`<g fill="${color}">${mark}${wordAt(358,76)}</g>`,sizes:[256,512,1024,2048]});
  const stackedScale=scale*.6, stackedWordWidth=wordWidth*.6, stackedWidth=Math.ceil(Math.max(384,stackedWordWidth));
  variants.push({name:`lockup-stacked-${tone}`,width:stackedWidth,height:424,body:`<g fill="${color}"><g transform="translate(${(stackedWidth-304)/2} 0)">${mark}</g>${wordAt((stackedWidth-stackedWordWidth)/2,338,stackedScale)}</g>`,sizes:[256,512,1024]});
}
for (const [tone,background,foreground] of [['dark','#171717','#ffffff'],['light','#ffffff','#171717']]) {
  variants.push({name:`app-icon-${tone}`,width:384,height:384,body:`<rect width="384" height="384" rx="76" fill="${background}"/><g fill="${foreground}" transform="translate(74 78) scale(.78)">${mark}</g>`,sizes:[16,24,32,48,64,128,180,192,256,512,1024],square:true});
}
const files=[];
async function save(relative,bytes,details={}) {
 const target=resolve(directory,relative);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
 files.push({file:relative,bytes:Buffer.byteLength(bytes),sha256:createHash('sha256').update(bytes).digest('hex'),...details});
}
for (const variant of variants) {
 const content=svg(variant.width,variant.height,variant.body);
 await save(`svg/${variant.name}.svg`,content,{width:variant.width,height:variant.height,format:'svg'});
 for(const width of variant.sizes) {
   const resize={width,...(variant.square?{height:width,fit:'contain',background:{r:0,g:0,b:0,alpha:0}}:{})};
   const {data,info}=await sharp(Buffer.from(content)).resize(resize).png().toBuffer({resolveWithObject:true});
   await save(`png/${variant.name}-${width}.png`,data,{width:info.width,height:info.height,format:'png'});
   if(width>=256)await save(`webp/${variant.name}-${width}.webp`,await sharp(data).webp({lossless:true}).toBuffer(),{width:info.width,height:info.height,format:'webp'});
 }
}
const ico=await pngToIco(await Promise.all([16,32,48].map(size=>readFile(resolve(directory,`png/app-icon-dark-${size}.png`)))));
await save('favicon/favicon.ico',ico,{format:'ico',sizes:[16,32,48]});
const app=await readFile(resolve(directory,'svg/app-icon-dark.svg'));
await save('favicon/favicon.svg',app,{format:'svg',width:384,height:384});
for (const [name,size] of [['apple-touch-icon',180],['android-chrome-192',192],['android-chrome-512',512]]) {
 const input=await readFile(resolve(directory,`png/app-icon-dark-${size}.png`));
 await save(`favicon/${name}.png`,await sharp(input).flatten({background:'#171717'}).png().toBuffer(),{format:'png',width:size,height:size});
}
await save('favicon/site.webmanifest',JSON.stringify({name:'PalsProxy',short_name:'PalsProxy',start_url:'/',display:'standalone',background_color:'#ffffff',theme_color:'#171717',icons:[192,512].map(size=>({src:`android-chrome-${size}.png`,sizes:`${size}x${size}`,type:'image/png',purpose:'any'}))},null,2)+'\n');
const cards=variants.map(v=>`<article class="${v.name.endsWith('-white')||v.name==='app-icon-light'?'dark':''}"><img src="svg/${v.name}.svg" alt="${v.name}"/><p>${v.name}</p><a href="svg/${v.name}.svg">SVG</a> · <a href="png/${v.name}-512.png">PNG 512</a></article>`).join('');
await save('preview.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PalsProxy 品牌资产</title><style>body{font:15px system-ui;margin:40px;background:#fafafa;color:#171717}main{max-width:1120px;margin:auto}h1{font-size:28px}p{line-height:1.7}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}article{border:1px solid #ddd;border-radius:16px;padding:24px;background:white}article img{width:100%;height:160px;object-fit:contain}article p{margin:20px 0 8px}a{color:inherit}.dark{background:#171717;color:white;border-color:#171717}</style><main><h1>PalsProxy 品牌资产</h1><p>已确认的相扣双 P · 黑白 Neutral · SVG 字标已转路径。横版字标采用 Inter ExtraBold，与原始概念图未知字体不保证逐像素一致。PNG / WebP 均按文件名尺寸导出；透明标志保持居中与原比例。</p><section class="grid">${cards}</section><p>favicon：<a href="favicon/favicon.ico">ICO 16/32/48</a> · <a href="favicon/apple-touch-icon.png">Apple 180</a> · <a href="favicon/site.webmanifest">安装图标示例</a>。完整规格见 manifest.json 和 README.md。</p></main></html>\n`);
await writeFile(resolve(directory,'manifest.json'),JSON.stringify({schema_version:1,source:'source/mark.svg',reference:'../../docs/brand/approved-logo-reference.png',wordmark:'Inter ExtraBold 800 (OFL); paths, no runtime font dependency',color_space:'sRGB',files},null,2)+'\n');
// Only the two assets currently consumed by the SPA are copied to its public bundle.
await copyFile(resolve(directory,'svg/mark-black.svg'),resolve(root,'apps/web/public/brand/palsproxy-mark.svg'));
await copyFile(resolve(directory,'svg/app-icon-dark.svg'),resolve(root,'apps/web/public/brand/palsproxy-icon.svg'));
console.log(`Exported ${files.length} brand assets; manifest and source retained in assets/brand.`);
