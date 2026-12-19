/* Runs in the extension's isolated world on the selected page. */
(() => {
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const state={targets:new Map(),scrolls:new Map(),count:0};
  const interactive='input:not([type=hidden]),select,textarea,[role=slider],[role=spinbutton],[role=switch],[role=tablist],video,audio,form,[contenteditable=true]';
  const norm=s=>String(s??'').replace(/\s+/g,' ').trim();
  const textOf=e=>String(e?.innerText??e?.textContent??'');
  const visible=e=>{
    if(e.getAttribute('aria-hidden')==='true'||e.hidden)return false;
    const s=getComputedStyle(e);
    return s.display!=='none'&&s.visibility!=='hidden';
  };
  // Prefer semantic message roles, then rendered assistant content. Different
  // signed-in and signed-out Share Link layouts expose different attributes.
  const assistantSelector='[data-message-role="assistant"],[data-message-author-role="assistant"],[data-author-role="assistant"],[data-role="assistant"],[data-turn="assistant"],[data-testid="assistant-message"]';
  const bodySelector='[data-assistant-markdown-root],[data-assistant-markdown],section[aria-label="DIL content"],.markdown';
  function uniqueOuter(elements){
    const usable=[...new Set(elements)].filter(e=>visible(e)&&(norm(textOf(e)).length>0||e.querySelector('img,canvas,svg')));
    return usable.filter(e=>!usable.some(other=>other!==e&&other.contains(e)));
  }
  // Open shadow DOM is allowed; fall back only if the ordinary page has no result.
  function openScopes(){
    const scopes=[document];
    for(let i=0;i<scopes.length;i++)
      for(const el of scopes[i].querySelectorAll('*'))
        if(el.shadowRoot)scopes.push(el.shadowRoot);
    return scopes;
  }
  function rootsIn(scope){
    const roles=uniqueOuter([...scope.querySelectorAll(assistantSelector)]);
    if(roles.length)return roles;
    const explicit=uniqueOuter([...scope.querySelectorAll('[data-assistant-markdown-root],[data-assistant-markdown]')]);
    if(explicit.length)return explicit;
    // Attribution can be aria-label, screen-reader text, or normal heading.
    const labels=[...scope.querySelectorAll('[data-message-attribution],h1,h2,h3,h4,h5,h6,[role=heading]')].filter(e=>
      /^(?:ChatGPT (?:said|responded)|Assistant|ChatGPT 说|ChatGPT 回复)[:：]?$/i.test(norm(e.getAttribute('aria-label')||textOf(e))));
    const attributed=uniqueOuter(labels.map(e=>{
      const turn=e.closest('li,article,[data-testid^="conversation-turn"],[data-message-role],[data-message-author-role]');
      if(turn)return turn;
      // Find nearest message-sized ancestor, not the whole conversation.
      for(let p=e.parentElement,n=0;p&&n<6;p=p.parentElement,n++){
        if(p.querySelector(bodySelector)||p.querySelector('p,pre,table,[data-d-component]'))return p;
      }
      return null;
    }).filter(Boolean));
    if(attributed.length)return attributed;
    const rich=uniqueOuter([...scope.querySelectorAll('section[aria-label="DIL content"],section:has([data-d-component="title"]),[data-d-component="markdown"]')]);
    if(rich.length)return rich;
    const md=uniqueOuter([...scope.querySelectorAll('.markdown,.prose')].filter(e=>
      !e.closest('[data-message-role="user"],[data-message-author-role="user"]')));
    if(md.length)return md;
    // Last-resort structural fallback: a long answer containing headings and
    // ordinary paragraphs, only inside the conversation/main region.
    const region=scope.querySelector('[data-conversation-transcript],[aria-label="Conversation"],main,[role="main"]')||scope;
    return uniqueOuter([...region.querySelectorAll('article,section')].filter(e=>
      norm(textOf(e)).length>=100 && e.querySelector('h1,h2,h3') && e.querySelector('p') &&
      !e.querySelector('article,section:has(h1,h2,h3)') &&
      !e.closest('[data-message-role="user"],[data-message-author-role="user"]')));
  }
  function roots(){
    const direct=rootsIn(document);
    if(direct.length)return direct;
    return uniqueOuter(openScopes().slice(1).flatMap(rootsIn));
  }
  function probe(){
    const items=roots();
    return {count:items.length,chars:items.reduce((n,e)=>n+textOf(chooseBody(e)).length,0),
      assistantRoles:document.querySelectorAll(assistantSelector).length,
      assistantRoots:document.querySelectorAll('[data-assistant-markdown-root],[data-assistant-markdown]').length,
      richSections:document.querySelectorAll('section[aria-label="DIL content"]').length,
      headings:document.querySelectorAll('h1,h2,h3,h4').length,
      frames:document.querySelectorAll('iframe').length};
  }
  const escapeInline=s=>s.replace(/([\\`*_[\]])/g,'\\$1');
  const longestTicks=s=>Math.max(0,...(s.match(/`+/g)||[]).map(t=>t.length));
  const inlineCode=s=>{const t='`'.repeat(Math.max(1,longestTicks(s)+1));return t+(s.startsWith('`')||s.endsWith('`')?' '+s+' ':s)+t;};
  const safeURL=s=>{try{const u=new URL(s,location.href);return ['https:','http:','mailto:'].includes(u.protocol)?u.href.replace(/[() ]/g,c=>encodeURIComponent(c)):'';}catch{return '';}};
  const imageLike=e=>e.tagName==='IMG'&&(e.matches('[data-d-component="svg"]')||e.alt||e.naturalWidth>=80||e.getBoundingClientRect().width>=80)&&e.getBoundingClientRect().width>=45&&e.getBoundingClientRect().height>=30;
  const richVisual='[data-d-component="box"],[data-d-component="card"],[data-d-component="grid"],[data-d-component="row"],[data-d-component="carousel"]';
  const widget='[data-d-component="slider"],[data-d-component="button"],[data-d-component="input"],[data-d-component="select"],[data-d-component="checkbox"],[data-d-component="radio-group"],[data-d-component="segmented-control"]';
  const toolbar='[data-message-content-controls],[role=toolbar],[data-code-copy-state]';
  const codeBlock='pre,code[data-code-language],code[class*="language-"],.cm-content';
  function renderCode(e){
    const code=e.querySelector('.cm-content,code')||e;
    const lines=code.querySelectorAll('.cm-line');
    const raw=lines.length?[...lines].map(line=>line.textContent).join('\n'):code.textContent;

    let lang=code.dataset.codeLanguage||e.dataset.codeLanguage||code.dataset.language||e.dataset.language||
      (code.className?.toString().match(/(?:language|lang)-([\w+#.-]+)/)||[])[1]||'';
    if(!/^[\w+#.-]+$/.test(lang))lang='';
    if(!lang){
      const candidate=norm(e.previousElementSibling?.innerText||'').replace(/^Copy code\s*/i,'');
      if(/^(http|mermaid|java|javascript|typescript|python|bash|sh|shell|sql|json|html|css|xml|yaml|text|cpp|c\+\+|c|go|rust|kotlin|ruby|swift)$/i.test(candidate))lang=candidate;
    }
    return fencedCode(raw,lang);
  }
  function fencedCode(raw,lang){
    const content=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'');
    if(!lang&&/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\S+\s+HTTP\/\d/i.test(content.trim()))lang='http';
    if(!lang&&/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|mindmap)\b/.test(content.trim()))lang='mermaid';
    const fence='`'.repeat(Math.max(3,longestTicks(content)+1));
    return '\n\n'+fence+lang+'\n'+content+'\n'+fence+'\n\n';
  }
  // Some clients draw code with styled divs and toolbar SVGs, without a pre.
  // Identify the nearest complete panel before any ancestor can claim it as a diagram.
  function findCodePanels(root){
    const panels=new WeakMap(),parents=new WeakSet();
    const controls='button,[role=button],[data-code-copy-state],svg';
    for(const control of root.querySelectorAll(controls)){
      for(let el=control.parentElement;el&&el!==root;el=el.parentElement){
        if(panels.has(el)||parents.has(el)||el.querySelector(codeBlock)||el.matches('article,section,p,li,table'))break;
        if(!el.matches('div,figure,[data-d-component]')||el.querySelector('p,table,img,canvas,iframe,h1,h2,h3,h4'))continue;
        const text=textOf(el).replace(/\r\n?/g,'\n');
        const match=text.match(/^\s*([\w+#.-]{1,32})[ \t]*(?:\n|$)/);
        const lang=match?.[1].toLowerCase();
        const body=text.slice(match?.[0].length||0).replace(/^(?:Copy code|Copy|Wrap lines|Run|运行|复制代码|复制)\n/i,'');
        // A toolbar can have its own lines ("Python", "Run") above the actual source.
        if(!body.trim()||/^(?:run|运行|execute)$/i.test(body.trim()))continue;
        const http=/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\S+\s+HTTP\/\d/i.test(body);
        const copy=el.querySelector('[aria-label*="copy" i],[aria-label*="复制"],[data-code-copy-state],[data-testid*="copy-code"]');
        const source=el.querySelector('code,[style*="white-space: pre"],[class*="whitespace-pre"],[class*="font-mono"],[data-code-language]');
        if(!http&&!(lang&&(copy||source)))continue;
        const raw=source&&norm(textOf(source))===norm(body)?textOf(source):body;
        panels.set(el,fencedCode(raw,http?'http':lang));
        for(let parent=el.parentElement;parent&&parent!==root;parent=parent.parentElement)parents.add(parent);
        break;
      }
    }
    return {panels,parents};
  }
  function standaloneRichVisual(e){
    if(!e.matches(richVisual)||!e.parentElement)return false;
    if(e.parentElement.closest(richVisual))return false;
    if(e.querySelector('pre,table,[role=table]'))return false;
    const images=[...e.querySelectorAll('img')].filter(imageLike);
    // A single embedded SVG + caption is exported directly, not as a screenshot.
    if(images.length===1&&[...e.children].every(c=>c===images[0]||c.matches('[data-d-component="caption"]')))return false;
    return images.length>0||e.querySelector('canvas,iframe,[data-d-component="grid"],[data-d-component="icon"]')||e.matches('[data-d-component="card"],[data-d-component="grid"],[data-d-component="carousel"]');
  }
  const remember=e=>{
    const id=++state.count;
    state.targets.set(id,e);
    const name='assets/visual-'+String(id).padStart(3,'0')+'.png';
    const label=norm(e.alt||e.getAttribute('aria-label')||(e.tagName==='IMG'?'Image':'Visual diagram')).replace(/[\[\]\n]/g,'');
    return '\n\n!['+(label||'Visual diagram')+']('+name+')\n\n';
  };
  function isVisual(e){
    if(e.matches('svg')){
      if(e.closest(toolbar+',button,[role=button]')||!visible(e))return false;
      const r=e.getBoundingClientRect();return r.width>=80&&r.height>=50;
    }
    if(e.matches('canvas,iframe'))return true;
    if(e.querySelector('canvas,iframe') && !e.querySelector('h1,h2,h3,h4,h5,h6,pre,table,[role=table]'))return true;
    if(e.matches('img'))return imageLike(e);
    if(e.tagName!=='DIV'&&e.tagName!=='FIGURE')return false;
    if(e.querySelector('table,[role=table],pre,h1,h2,h3,h4,h5,h6,img'))return false;
    // Copy and expand icons often come in pairs, even on an otherwise empty table toolbar.
    return [...e.querySelectorAll('svg')].some(isVisual);
  }
  const isInteractive=e=>e.matches(interactive+','+widget)||!!e.querySelector(interactive+','+widget)||
    [...e.querySelectorAll('button,[role=button]')].some(b=>/^(next|previous|play|pause|reset|start|stop|下一个|上一个|播放|暂停|重置)/i.test(norm(b.innerText||b.getAttribute('aria-label'))));
  function renderList(e,opts,depth=0){
    const items=[...e.children].filter(n=>n.tagName==='LI'||n.getAttribute('role')==='listitem');
    let seq=Number(e.getAttribute('start'))||1;
    return '\n'+items.map(li=>{
      const nested=[], content=[];
      for(const n of li.childNodes){
        if(n.nodeType===1&&(n.matches('ul,ol,[role=list]')))nested.push(renderList(n,opts,depth+1));
        else content.push(render(n,opts,true));
      }
      const marker=e.tagName==='OL'?(seq++)+'. ':'- ';
      const line=content.join('').trim().replace(/\n+/g,'\n'+'  '.repeat(depth+1));
      return '  '.repeat(depth)+marker+line+nested.map(s=>'\n'+s.trimEnd()).join('');
    }).join('\n')+'\n\n';
  }
  function renderTable(e,opts){
    const rows=[...e.querySelectorAll('tr,[role=row]')].map(row=>[...row.children].filter(c=>c.matches('td,th,[role=cell],[role=columnheader],[role=rowheader]')).map(c=>renderChildren(c,opts,true).trim().replace(/\r?\n+/g,'<br>').replace(/\|/g,'\\|')));
    const nonempty=rows.filter(r=>r.length);
    if(!nonempty.length)return '';
    const width=Math.max(...nonempty.map(r=>r.length));
    const row=r=>'| '+Array.from({length:width},(_,i)=>r[i]||'').join(' | ')+' |';
    return '\n\n'+[row(nonempty[0]),row(Array(width).fill('---')),...nonempty.slice(1).map(row)].join('\n')+'\n\n';
  }
  function renderChildren(e,opts,inline=false){return [...e.childNodes].map(n=>render(n,opts,inline)).join('');}
  function render(node,opts,inline=false){
    if(node.nodeType===3)return escapeInline(node.nodeValue.replace(/\s+/g,' '));
    if(node.nodeType!==1||!visible(node))return '';
    const e=node,tag=e.tagName.toLowerCase();
    if(['script','style','noscript','path','use','defs'].includes(tag))return '';
    if(e.matches('[data-assistant-reasoning-summary],[data-assistant-message-actions],[data-message-actions],[data-message-attribution],[data-conversation-content-end],[role=status],[data-d-component="popover-trigger"]'))return '';
    if(e.matches(toolbar))return '';
    if(opts.panels.has(e))return opts.panels.get(e);
    if(e.matches(codeBlock))return renderCode(e);
    // Share pages show the language above the pre as well as in its metadata.
    const next=e.nextElementSibling;
    if(next?.matches('pre')&&e.parentElement.querySelector('[data-code-copy-state]')&&
       norm(e.textContent).toLowerCase()===next.querySelector('code')?.dataset.codeLanguage?.toLowerCase())return '';
    // Walk through code containers even when their toolbar looks like a widget or graphic.
    const containsCode=opts.parents.has(e)||!!e.querySelector(codeBlock);
    if(!containsCode&&e.matches(richVisual)&&isInteractive(e)&&!e.parentElement?.closest(richVisual)){
      if(opts.interactive)return remember(e);
      opts.skipped++;return '\n\n<!-- Interactive widget omitted -->\n\n';
    }
    if(!containsCode&&!inline&&standaloneRichVisual(e))return remember(e);
    if(e.matches('button,[role=button]')){
      const caption=norm(e.innerText);
      return inline&&caption&&!/^copy|^share|^open/i.test(caption)?' ('+escapeInline(caption)+')':'';
    }
    if(tag==='svg')return isVisual(e)?remember(e):'';
    if(tag==='img')return imageLike(e)?remember(e):'';
    if(tag==='hr')return '\n\n---\n\n';
    if(tag==='br')return '\n';
    if(tag==='code')return inlineCode(e.textContent);
    if(e.matches('table,[role=table]'))return renderTable(e,opts);
    if(e.matches('ul,ol,[role=list]'))return renderList(e,opts);
    if(/^h[1-6]$/.test(tag)){
      if(/^(?:You said|ChatGPT said)[:：]$/i.test(norm(e.getAttribute('aria-label')||textOf(e))))return '';
      return '\n\n'+'#'.repeat(Number(tag[1]))+' '+renderChildren(e,opts,true).trim()+'\n\n';
    }
    if(tag==='blockquote')return '\n\n'+renderChildren(e,opts).trim().split('\n').map(s=>'> '+s).join('\n')+'\n\n';
    if(tag==='p')return '\n\n'+renderChildren(e,opts,true).trim()+'\n\n';
    if(tag==='a'){
      const label=renderChildren(e,opts,true).trim();const url=safeURL(e.getAttribute('href'));
      return url&&label?'['+label+']('+url+')':label;
    }
    if(tag==='strong'||tag==='b')return '**'+renderChildren(e,opts,true)+'**';
    if(tag==='span'&&e.matches('[data-d-inline]')){
      const cs=getComputedStyle(e),parent=e.parentElement?getComputedStyle(e.parentElement):null;
      const child=renderChildren(e,opts,true);
      if(Number(cs.fontWeight)>=600&&Number(parent?.fontWeight||400)<600)return '**'+child+'**';
      if(cs.fontStyle==='italic'&&parent?.fontStyle!=='italic')return '*'+child+'*';
      return child;
    }
    if(e.matches('[data-d-component="caption"]'))return '\n\n*'+renderChildren(e,opts,true).trim()+'*\n\n';
    if(tag==='em'||tag==='i')return '*'+renderChildren(e,opts,true)+'*';
    if(tag==='s'||tag==='del')return '~~'+renderChildren(e,opts,true)+'~~';
    const block=!inline&&['div','section','figure','article','aside','iframe','canvas'].includes(tag);
    if(block&&!containsCode&&!e.querySelector('h1,h2,h3,h4,h5,h6,pre,table,[role=table]')&&isInteractive(e)){
      if(opts.interactive)return remember(e);
      opts.skipped++;
      return '\n\n<!-- Interactive widget omitted -->\n\n';
    }
    if(block&&!containsCode&&isVisual(e))return remember(e);
    if(!containsCode&&!block&&e.matches(interactive))return '';
    const child=renderChildren(e,opts,inline);
    return block?'\n'+child+'\n':child;
  }
  function chooseBody(root){
    if(root.matches('section[aria-label="DIL content"]'))return root;
    const rich=[...root.querySelectorAll('section[aria-label="DIL content"]')];
    if(rich.length===1 && norm(textOf(rich[0])).length>=norm(textOf(root)).length*.80)return rich[0];
    if(root.matches('[data-assistant-markdown-root],.markdown'))return root;
    const candidates=[...root.querySelectorAll('[data-assistant-markdown-root],.markdown')];
    if(candidates.length===1){
      const candidate=candidates[0];
      const outsideVisual=[...root.querySelectorAll('img,svg,canvas,iframe')].some(e=>!candidate.contains(e)&&isVisual(e));
      if(!outsideVisual && norm(textOf(candidate)).length>=norm(textOf(root)).length*.85)return candidate;
    }
    return root;
  }
  function clean(md) {
    // Preserve blank lines inside fenced code. Collapse excess line breaks only outside fences.
    let fenced=false,fence='',lines=[];
    for(const line of md.split('\n')){
      const m=line.match(/^(`{3,})([^\n]*)$/);
      if(m&&(!fenced||m[1]===fence&&m[2]==='')){
        if(!fenced){fenced=true;fence=m[1];}
        else {fenced=false;fence='';}
        lines.push(line); continue;
      }
      if(fenced){lines.push(line);continue;}
      const t=line.replace(/[ \t]+$/,'');
      if(!t&&lines.at(-1)==='')continue;
      lines.push(t);
    }
    return lines.join('\n').trim();
  }
  async function prepare(options){
    let last='',stable=0;
    for(let i=0;i<60;i++){
      const current=roots().map(r=>textOf(chooseBody(r)).length).join(',');
      if(current&&current===last&&roots().every(r=>textOf(chooseBody(r)).trim().length>15))stable++;
      else stable=0;
      if(stable>=3)break;
      last=current;await sleep(350);
    }
    const messages=roots();
    if(!messages.length)throw Error('No assistant response found. Page diagnostics: '+JSON.stringify(probe()));
    const known=messages.filter(r=>textOf(chooseBody(r)).trim().length>0);
    if(known.length!==messages.length)throw Error('Some responses have not loaded. Wait and retry.');
    state.targets.clear();state.scrolls.clear();state.count=0;
    const opts={...options,skipped:0};
    const title=(document.title||'').replace(/\s*[|–-]\s*ChatGPT\s*$/i,'').trim()||'ChatGPT conversation';
    const out=['# '+escapeInline(title),'[Original conversation]('+location.href+')'];
    for(const [index,root] of known.entries()){
      const body=chooseBody(root);
      if(options.questions){
        const turn=root.closest('li,article,[data-message-author-role],[data-message-role]');
        let prior=turn?.previousElementSibling;
        if(prior){const q=norm(prior.innerText);if(q)out.push('> **Question:** '+escapeInline(q));}
      }
      Object.assign(opts,findCodePanels(body));
      const text=clean(renderChildren(body,opts));
      if(text)out.push(text);
      if(index<known.length-1)out.push('---');
    }
    if(!out.slice(2).some(s=>s!=='---'))throw Error('Unable to convert the loaded responses.');
    return {title,markdown:out.join('\n\n')+'\n',targets:[...state.targets].map(([id,e])=>({id,name:'assets/visual-'+String(id).padStart(3,'0')+'.png',label:norm(e.alt||e.getAttribute('aria-label')||'Visual diagram'),embedded:e.tagName==='IMG'&&/^data:image\//i.test(e.currentSrc||e.src||'')})),skipped:opts.skipped,responses:known.length};
  }
  function scroller(e){
    const a=[];
    for(let p=e.parentElement;p;p=p.parentElement){
      const cs=getComputedStyle(p);
      if(/auto|scroll/.test(cs.overflowY)&&p.scrollHeight>p.clientHeight+2)a.push(p);
    }
    return a[0]||document.scrollingElement;
  }
  function saveScroll(e){
    for(let p=e;p;p=p.parentElement){if(p.scrollHeight>p.clientHeight+2&&!state.scrolls.has(p))state.scrolls.set(p,[p.scrollTop,p.scrollLeft]);}
    const doc=document.scrollingElement;if(!state.scrolls.has(doc))state.scrolls.set(doc,[doc.scrollTop,doc.scrollLeft]);
  }
  async function shot(id,offset){
    const e=state.targets.get(id);if(!e||!e.isConnected)throw Error('Visual element is no longer available.');
    const s=scroller(e);saveScroll(s);
    if(offset===0)e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    await sleep(180);
    let r=e.getBoundingClientRect();
    const vpW=innerWidth,vpH=innerHeight;
    const safeTop=Math.min(76,vpH*.13),safeBottom=vpH-Math.min(76,vpH*.13);
    const desired=safeTop-offset;
    if(Math.abs(r.top-desired)>3)s.scrollTop+=r.top-desired;
    await sleep(180);r=e.getBoundingClientRect();
    let top=Math.max(0,safeTop,r.top+offset);
    const bottom=Math.min(r.bottom,safeBottom);
    const left=Math.max(0,r.left),right=Math.min(vpW,r.right);
    if(bottom<=top+1||right<=left+1)throw Error('Element is outside the capture area.');
    let screenX=left,screenY=top,screenW=vpW,screenH=vpH;
    if(window!==window.top){
      try{
        let w=window;
        while(w!==w.top){
          const frame=w.frameElement,fr=frame.getBoundingClientRect();
          screenX+=fr.left+frame.clientLeft;screenY+=fr.top+frame.clientTop;
          w=w.parent;
        }
        screenW=w.innerWidth;screenH=w.innerHeight;
        if(screenX<0||screenY<0||screenX+right-left>screenW||screenY+bottom-top>screenH)
          throw Error('Frame extends outside the visible browser area.');
      }catch{throw Error('The visual is in a frame that cannot be captured safely.');}
    }
    return {vpW:screenW,vpH:screenH,x:screenX,y:screenY,width:right-left,height:bottom-top,fullW:r.width,fullH:r.height,atX:left-r.left,atY:top-r.top,next:bottom-r.top,complete:bottom>=r.bottom-2};
  }
  function embeddedImage(id){
    const e=state.targets.get(id);
    if(!e||e.tagName!=='IMG')return null;
    const src=e.currentSrc||e.src||'';
    if(!/^data:image\/(?:svg\+xml|png|jpeg|webp|gif);/i.test(src))return null;
    const r=e.getBoundingClientRect();
    return {src,width:r.width,height:r.height};
  }
  function restore(){
    for(const [el,[y,x]] of [...state.scrolls].reverse())if(el.isConnected){el.scrollTop=y;el.scrollLeft=x;}
    state.scrolls.clear();
  }
  // Async work stays within the page's isolated world; the popup requests
  // small serializable chunks with synchronous executeScript calls.
  const jobs=new Map(), methods={prepare,shot,restore,embeddedImage};
  function startJob(id,method,args){
    if(!Object.hasOwn(methods,method))throw Error('Unknown exporter operation: '+method);
    const job={state:'pending'};
    jobs.set(id,job);
    Promise.resolve().then(()=>methods[method](...args)).then(
      result=>{job.json=JSON.stringify(result??null);job.state='done';},
      error=>{job.error=String(error?.message||error);job.state='error';}
    ).catch(error=>{job.error=String(error?.message||error);job.state='error';});
    return true;
  }
  function jobStatus(id){
    const job=jobs.get(id);
    if(!job)throw Error('Export job was lost. The page may have reloaded.');
    return {state:job.state,length:job.json?.length??0,error:job.error??null};
  }
  function jobChunk(id,offset,length){
    const job=jobs.get(id);
    if(job?.state!=='done')throw Error('Export result is not ready.');
    return job.json.slice(offset,offset+length);
  }
  function finishJob(id){return jobs.delete(id);}
  window.__chatMarkdownExporter={prepare,shot,restore,probe,startJob,jobStatus,jobChunk,finishJob};
})();
