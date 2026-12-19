const statusBox=document.querySelector('#status');
const startButton=document.querySelector('#export');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cleanName=s=>s.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/\s+/g,' ').replace(/[. ]+$/,'').trim().slice(0,100)||'ChatGPT conversation';
// Use synchronous, JSON-only messages to avoid browser-specific problems with
// executeScript serializing async results or silently returning null on errors.
let targetFrame=0;
const bridge=async(tabId,op,args)=>{
  const frames=await chrome.scripting.executeScript({
    target:{tabId,frameIds:[targetFrame]},
    func:(op,args)=>{
      try{
        const api=window.__chatMarkdownExporter;
        if(!api || typeof api[op]!=='function')throw Error('Exporter page script is not ready. Refresh the Share Link and retry.');
        return JSON.stringify({ok:true,value:api[op](...args)});
      }catch(e){return JSON.stringify({ok:false,error:String(e?.message||e)});}
    },args:[op,args]
  });
  const raw=frames?.[0]?.result;
  if(typeof raw!=='string')throw Error('The browser did not return a valid response from the page ('+op+'). Refresh the page and retry.');
  const reply=JSON.parse(raw);
  if(!reply.ok)throw Error(reply.error);
  return reply.value;
};
async function findResponseFrame(tabId){
  targetFrame=0;
  let frameProbes=[];
  const probe=async target=>{
    const frames=await chrome.scripting.executeScript({target,func:()=>{
      try{
        return JSON.stringify(window.__chatMarkdownExporter?.probe()||null);
      }catch(e){return JSON.stringify({error:String(e?.message||e)});}
    }});
    return frames.map(frame=>{
      try{return {frameId:frame.frameId??0,...JSON.parse(frame.result)};}
      catch{return {frameId:frame.frameId??0,error:'No page probe result'};}
    });
  };
  // Try all permitted frames, including same-origin content frames.
  try{
    await chrome.scripting.executeScript({target:{tabId,allFrames:true},files:['page.js']});
    frameProbes=await probe({tabId,allFrames:true});
  }catch{
    await chrome.scripting.executeScript({target:{tabId},files:['page.js']});
    frameProbes=await probe({tabId});
  }
  const best=frameProbes.filter(f=>f.count>0).sort((a,b)=>b.chars-a.chars)[0];
  if(best)targetFrame=best.frameId;
  return frameProbes;
}
let sequence=0;
const callPage=async(tabId,method,args=[])=>{
  const id=Date.now().toString(36)+'-'+(++sequence);
  await bridge(tabId,'startJob',[id,method,args]);
  try{
    const timeout=Date.now()+(method==='prepare'?60000:20000);
    let status;
    do{
      status=await bridge(tabId,'jobStatus',[id]);
      if(status?.state==='error')throw Error(method+': '+status.error);
      if(status?.state==='done')break;
      if(status?.state!=='pending')throw Error('Unexpected page status during '+method+'.');
      if(Date.now()>timeout)throw Error('Timed out while '+method+'. Wait for the page to finish loading and retry.');
      await sleep(method==='prepare'?200:75);
    }while(true);
    let json='';
    for(let offset=0;offset<status.length;offset+=65536){
      const chunk=await bridge(tabId,'jobChunk',[id,offset,65536]);
      if(typeof chunk!=='string'||!chunk.length)throw Error('Incomplete page response during '+method+'.');
      json+=chunk;
    }
    if(json.length!==status.length)throw Error('Incomplete page response during '+method+'.');
    return JSON.parse(json);
  }finally{
    try{await bridge(tabId,'finishJob',[id]);}catch{}
  }
};
// Embedded data images (including rendered SVG diagrams) can be rasterized
// without scrolling the page or taking browser screenshots.
async function embeddedPNG(tab,id){
  const original=await callPage(tab.id,'embeddedImage',[id]);
  if(!original?.src||!original.width||!original.height)return null;
  const img=new Image();
  await new Promise((resolve,reject)=>{
    img.onload=resolve;img.onerror=()=>reject(Error('Unable to decode embedded image.'));
    img.src=original.src;
  });
  const scale=Math.min(2,12000/original.width,12000/original.height,Math.sqrt(36000000/(original.width*original.height)));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(original.width*scale));
  canvas.height=Math.max(1,Math.round(original.height*scale));
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
  if(!blob)throw Error('Unable to rasterize image.');
  return new Uint8Array(await blob.arrayBuffer());
}
// Scan strips to bound memory even for tall, stitched screenshots.
function blankScreenshot(ctx,width,height){
  let first;
  for(let y=0;y<height;y+=64){
    const pixels=ctx.getImageData(0,y,width,Math.min(64,height-y)).data;
    const colors=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length/4);
    first??=colors[0];
    for(const color of colors)if(color!==first)return false;
  }
  return true;
}
let lastCapture=0;
async function capture(tab,id){
  let output=null,ctx=null,offset=0,scale=1,lastOffset=-1;
  for(let i=0;i<50;i++){
    const part=await callPage(tab.id,'shot',[id,offset]);
    if(part.atY>offset+3) throw Error('A portion of this visual is covered or outside the viewport. Try a larger browser window.');
    if(part.atX>2||part.atX+part.width<part.fullW-2)throw Error('Visual extends beyond the visible width. Try a wider window.');
    await sleep(Math.max(0,625-(Date.now()-lastCapture)));
    const active=(await chrome.tabs.query({active:true,windowId:tab.windowId}))[0];
    if(active?.id!==tab.id)throw Error('The active tab changed. Return to the original tab and retry.');
    const screenshot=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'png'});
    lastCapture=Date.now();
    const bitmap=await createImageBitmap(await (await fetch(screenshot)).blob());
    const xRatio=bitmap.width/part.vpW,yRatio=bitmap.height/part.vpH;
    if(!output){
      // Limit exceptionally huge visuals to avoid excessive canvas memory.
      scale=Math.min(xRatio,2,12000/part.fullW,12000/part.fullH,Math.sqrt(36000000/(part.fullW*part.fullH)));
      output=document.createElement('canvas');
      output.width=Math.max(1,Math.round(part.fullW*scale));
      output.height=Math.max(1,Math.round(part.fullH*scale));
      ctx=output.getContext('2d');
    }
    ctx.drawImage(bitmap,part.x*xRatio,part.y*yRatio,part.width*xRatio,part.height*yRatio,part.atX*scale,part.atY*scale,part.width*scale,part.height*scale);
    bitmap.close();
    if(part.complete) {
      if(blankScreenshot(ctx,output.width,output.height))throw Error('Screenshot was blank. Wait for the visual to load and retry.');
      const blob=await new Promise(r=>output.toBlob(r,'image/png'));
      if(!blob)throw Error('Unable to encode PNG.');
      return new Uint8Array(await blob.arrayBuffer());
    }
    lastOffset=offset;
    // Small overlap protects against rounding gaps during stitching.
    offset=Math.max(offset+1,part.next-2);
    if(offset<=lastOffset+1)throw Error('Cannot scroll to the remaining visual.');
  }
  throw Error('Visual is too tall to capture automatically.');
}
startButton.addEventListener('click',async()=>{
  startButton.disabled=true; statusBox.textContent='Finding the conversation…';
  let tab,probes=[];
  try{
    [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id||!/^https:\/\/(?:www\.)?(?:chatgpt\.com|chat\.openai\.com)\/share\//i.test(tab.url||''))throw Error('Open a ChatGPT Share Link in the current tab first.');
    probes=await findResponseFrame(tab.id);
    const result=await callPage(tab.id,'prepare',[{
      questions:document.querySelector('#questions').checked,
      interactive:document.querySelector('#interactive').checked
    }]);
    if(!result || typeof result.markdown!=='string' || !Array.isArray(result.targets))
      throw Error('The page returned an incomplete Markdown export. Refresh the Share Link and retry.');
    const files=[],warnings=[];
    let md=result.markdown;
    for(const [i,target] of result.targets.entries()){
      statusBox.textContent='Captured '+i+'/'+result.targets.length+' visuals. Please keep this popup open and stay on this tab.';
      try{
        let data=null;
        if(target.embedded)try{data=await embeddedPNG(tab,target.id);}catch{}
        if(!data)data=await capture(tab,target.id);
        files.push({name:target.name,data});
      }catch(error){
        warnings.push(target.name+': '+error.message);
        // Never deliver a broken image link silently.
        md=md.replace(new RegExp('!\\[[^\\]]*\\]\\('+target.name.replace(/[.]/g,'\\.')+'\\)','g'),'[Visual not captured — see export-warnings.txt]');
      }
    }
    const title=cleanName(result.title);
    files.unshift({name:title+'.md',data:md});
    if(warnings.length)files.push({name:'export-warnings.txt',data:warnings.join('\n')+'\n'});
    statusBox.textContent='Packaging '+files.length+' files…';
    const archive=window.zipStore(files);
    const url=URL.createObjectURL(archive);
    try{
      await chrome.downloads.download({url,filename:title+'.zip',conflictAction:'uniquify',saveAs:false});
      statusBox.textContent='Exported '+result.responses+' response(s), '+(result.targets.length-warnings.length)+' visual(s) and skipped '+result.skipped+' interactive widget(s).\n'+(warnings.length?'Some visuals could not be captured; see export-warnings.txt.':'Check your Downloads folder and unzip the archive.');
    } finally {setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }catch(error){statusBox.textContent='Export failed: '+(error.message||error)
      +(probes.length?'\n\nFrame diagnostics: '+JSON.stringify(probes):'');}
  finally{
    if(tab?.id)try{await callPage(tab.id,'restore');}catch{}
    startButton.disabled=false;
  }
});
