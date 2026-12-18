/* Uncompressed ZIP archive. No third-party dependencies or network calls. */
(() => {
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({length:256}, (_,n) => {
    for(let k=0;k<8;k++) n=n&1 ? 0xedb88320^(n>>>1) : n>>>1;
    return n>>>0;
  });
  const crc32 = bytes => {
    let c=0xffffffff;
    for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);
    return (c^0xffffffff)>>>0;
  };
  function zipStore(files) {
    const parts=[], directory=[];
    let offset=0, directorySize=0;
    function header(size) { const a=new Uint8Array(size); return [a,new DataView(a.buffer)]; }
    const now=new Date();
    const date=((Math.max(1980,now.getFullYear())-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
    for(const file of files) {
      const name=encoder.encode(file.name), data=typeof file.data==='string'?encoder.encode(file.data):file.data;
      if(name.length>65535||data.length>0xffffffff) throw new Error('File too large for ZIP.');
      const crc=crc32(data);
      const [local,l]=header(30);
      l.setUint32(0,0x04034b50,true); l.setUint16(4,20,true); l.setUint16(6,0x800,true);
      l.setUint16(10,time,true); l.setUint16(12,date,true); l.setUint32(14,crc,true);
      l.setUint32(18,data.length,true); l.setUint32(22,data.length,true); l.setUint16(26,name.length,true);
      const [central,c]=header(46);
      c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x800,true);
      c.setUint16(12,time,true); c.setUint16(14,date,true); c.setUint32(16,crc,true);
      c.setUint32(20,data.length,true); c.setUint32(24,data.length,true); c.setUint16(28,name.length,true);
      c.setUint32(42,offset,true);
      parts.push(local,name,data); directory.push(central,name);
      offset+=local.length+name.length+data.length; directorySize+=central.length+name.length;
    }
    if(files.length>65535||offset+directorySize>0xffffffff) throw new Error('Archive too large.');
    const [end,e]=header(22);
    e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true);
    e.setUint32(12,directorySize,true); e.setUint32(16,offset,true);
    return new Blob([...parts,...directory,end],{type:'application/zip'});
  }
  if(typeof module!=='undefined') module.exports={zipStore,crc32};
  else window.zipStore=zipStore;
})();
