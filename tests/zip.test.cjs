const {test}=require('node:test');
const assert=require('node:assert/strict');
const {zipStore,crc32}=require('../zip.js');
test('standard CRC-32 test vector',()=>assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926));
test('ZIP local header, UTF-8 names, directory entries and end record',async()=>{
  const files=[{name:'笔记.md',data:'# Hello 中文\n'},{name:'assets/visual-001.png',data:new Uint8Array([137,80,78,71])}];
  const blob=zipStore(files); const b=new Uint8Array(await blob.arrayBuffer());const v=new DataView(b.buffer);
  assert.equal(v.getUint32(0,true),0x04034b50);
  assert.equal(v.getUint16(6,true),0x800);
  assert.equal(new TextDecoder().decode(b.slice(30,30+v.getUint16(26,true))),'笔记.md');
  assert.equal(v.getUint32(b.length-22,true),0x06054b50);
  assert.equal(v.getUint16(b.length-12,true),2);
  assert.equal(v.getUint32(v.getUint32(b.length-6,true),true),0x02014b50);
});
