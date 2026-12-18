const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','page.js'),'utf8');
function el({text='A long assistant response with diagrams and meaningful content.',matches=[],query={}}={}){
  return {innerText:text,hidden:false,shadowRoot:null,getAttribute(){return null;},
    matches(selector){return matches.some(m=>selector.includes(m));},
    querySelectorAll(selector){for(const [key,value] of Object.entries(query))if(key==='*'?selector==='*':selector.includes(key))return value;return [];},
    querySelector(selector){return this.querySelectorAll(selector)[0]||null;},
    contains(other){return Object.values(query).flat().includes(other);}};
}
function probeDoc(map){
  const document=el({query:map});
  const context={document,window:{},getComputedStyle:()=>({display:'block',visibility:'visible'}),setTimeout,Map,Promise};
  vm.createContext(context);vm.runInContext(source,context);
  return context.window.__chatMarkdownExporter.probe();
}
test('current Share Link data-message-role works without old Markdown markers',()=>{
  const body=el({matches:['section[aria-label="DIL content"]']});
  const turn=el({query:{'section[aria-label="DIL content"]':[body]}});
  const result=probeDoc({'[data-message-role="assistant"]':[turn]});
  assert.equal(result.count,1);assert.equal(result.assistantRoles,1);
  assert.equal(result.chars,body.innerText.length);
});
test('rich-content section fallback works without assistant roles or markdown class',()=>{
  const body=el({matches:['section[aria-label="DIL content"]']});
  const result=probeDoc({'section[aria-label="DIL content"]':[body]});
  assert.equal(result.count,1);assert.equal(result.richSections,1);
});
test('older data-assistant-markdown-root response still works',()=>{
  const body=el({matches:['[data-assistant-markdown-root]']});
  const result=probeDoc({'[data-assistant-markdown-root]':[body]});
  assert.equal(result.count,1);assert.equal(result.assistantRoots,1);
});
test('open shadow DOM fallback finds an otherwise hidden response root',()=>{
  const body=el({matches:['[data-assistant-markdown-root]']});
  const shadow=el({query:{'[data-assistant-markdown-root]':[body]}});
  const host=el();host.shadowRoot=shadow;
  const result=probeDoc({'*':[host]});
  assert.equal(result.count,1);
});
