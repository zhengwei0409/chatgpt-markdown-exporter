const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
function setup(){
  const popupNodes={status:{},export:{addEventListener(){}},questions:{checked:false},interactive:{checked:false}};
  const page={window:{},document:{querySelectorAll(){return []},querySelector(){return null}},setTimeout:fn=>queueMicrotask(fn),queueMicrotask,Map,Promise};
  vm.createContext(page);
  vm.runInContext(fs.readFileSync(path.join(root,'page.js'),'utf8'),page);
  const popup={document:{querySelector:s=>popupNodes[s.slice(1)]},window:{},setTimeout:fn=>queueMicrotask(fn),Date,JSON,Promise,chrome:{scripting:{async executeScript(req){
    // Execute the exact popup function in the page realm without sharing variables.
    page.args=req.args;
    const result=vm.runInContext('('+req.func.toString()+')(...args)',page);
    return [{result}];
  }}}};
  vm.createContext(popup);
  vm.runInContext(fs.readFileSync(path.join(root,'popup.js'),'utf8')+'\nthis.testCallPage=callPage;',popup);
  return {page,popup};
}
test('real page async job protocol completes and serializes an undefined restore as null',async()=>{
  const {popup}=setup();
  assert.equal(await popup.testCallPage(1,'restore'),null);
});
test('real page job errors are surfaced instead of becoming a null Markdown result',async()=>{
  const {popup}=setup();
  await assert.rejects(popup.testCallPage(1,'prepare',[{}]),/No assistant response found/);
  await assert.rejects(popup.testCallPage(1,'shot',[999,0]),/Visual element is no longer available/);
});
test('popup reconstructs JSON split across many chunks, including unicode',async()=>{
  const {page,popup}=setup();
  const result={title:'长回答',markdown:'网络 🌏'.repeat(20000),targets:[],responses:1,skipped:0};
  const json=JSON.stringify(result);
  page.window.__chatMarkdownExporter={
    startJob:()=>true,jobStatus:()=>({state:'done',length:json.length}),
    jobChunk:(_id,start,len)=>json.slice(start,start+len),finishJob:()=>true
  };
  assert.equal((await popup.testCallPage(1,'prepare',[{}])).markdown,result.markdown);
});
test('null browser response reports the actual failed operation',async()=>{
  const {popup}=setup();
  popup.chrome.scripting.executeScript=async()=>[{result:null}];
  await assert.rejects(popup.testCallPage(1,'prepare',[{}]),/valid response from the page \(startJob\)/);
});
test('blank screenshot detection checks the full canvas across strip boundaries',()=>{
  const {popup}=setup();
  const pixels=new Uint8ClampedArray(80*65*4).fill(255);
  const ctx={getImageData(x,y,w,h){return {data:pixels.subarray(y*w*4,(y+h)*w*4)};}};
  assert.equal(popup.blankScreenshot(ctx,80,40),true);
  pixels[pixels.length-4]=0;
  assert.equal(popup.blankScreenshot(ctx,80,65),false);
});
