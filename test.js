// Tests the page against a pretend GitHub. Needs Playwright: node test.js
const {chromium,devices}=require('playwright'),http=require('http'),fs=require('fs'),assert=require('assert');
const dir=__dirname+'/',S=fs.mkdtempSync(require('os').tmpdir()+'/books-');require('child_process').execFileSync('node',[dir+'make-preview.js',S+'/books-preview.html']);
(async()=>{
 const srv=http.createServer((q,r)=>{const f=q.url.split('?')[0]==='/'?'index.html':q.url.split('?')[0].slice(1);if(!fs.existsSync(dir+f)){r.writeHead(404);return r.end()}r.setHeader('content-type',f.endsWith('js')?'text/javascript':f.endsWith('css')?'text/css':'text/html');r.end(fs.readFileSync(dir+f))}).listen(0);
 const url='http://localhost:'+srv.address().port+'/';
 const br=await chromium.launch(),ctx=await br.newContext({...devices['iPhone 13'],defaultBrowserType:undefined}),p=await ctx.newPage();
 const errs=[];p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load/.test(m.text()))errs.push(m.text())});
 let dlg=true;p.on('dialog',d=>dlg?d.accept():d.dismiss());
 // demo
 await p.goto('file://'+S+'/books-preview.html');await p.screenshot({path:S+'/main.png',fullPage:true});
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sideways scroll');
 await p.click('text=Finished');await p.waitForTimeout(100);await p.screenshot({path:S+'/book.png'});
 await p.fill('[name="private.overall"]','Lovely');await p.click('dialog button[type=submit]');
 assert.match(await p.textContent('tbody tr:first-child'),/Lamplighter/);
 await p.click('#add');await p.screenshot({path:S+'/add.png'});await p.click('dialog >> text=Cancel');
 // fake GitHub
 let file=null,sha=0,priv=true,fail=false,sneak=null,puts=0;
 await ctx.route('https://api.github.com/**',async r=>{const q=r.request(),h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const send=(s,b)=>r.fulfill({status:s,headers:h,json:b});
  if(fail)return r.abort();if(q.method()==='OPTIONS')return r.fulfill({status:204,headers:h});
  if(!q.url().includes('/contents/'))return send(200,{private:priv});
  if(q.method()==='GET')return file===null?send(404,{}):send(200,{encoding:'base64',sha:'s'+sha,content:Buffer.from(file).toString('base64').replace(/(.{60})/g,'$1\n')});
  const b=q.postDataJSON();if(sneak){sneak();sneak=null}
  if(file!==null&&b.sha!=='s'+sha)return send(409,{});file=Buffer.from(b.content,'base64').toString();sha++;puts++;send(200,{})});
 const doc=()=>JSON.parse(file),ok=()=>p.waitForFunction(()=>document.getElementById('sync').textContent==='Saved to GitHub');
 await p.goto(url);priv=false;await p.fill('[name=repo]','me/x');await p.fill('[name=key]','k');await p.click('button[type=submit]');await p.waitForSelector('text=is public');
 priv=true;await p.click('button[type=submit]');await p.waitForSelector('text=Reading now');await ok();
 await p.click('#add');await p.fill('[name=title]','Café <b>x</b> ’n');await p.fill('[name=author]','Zoë Q');await p.click('dialog button[type=submit]');await p.waitForTimeout(200);await ok();
 assert.equal(doc().books[0].title,'Café <b>x</b> ’n');
 await p.click('.name >> text=Café');await p.click('dialog >> text="Reading"');await p.click('dialog button[type=submit]');await p.waitForTimeout(200);await ok();assert.equal(doc().books[0].status,'reading');
 // simultaneous edit elsewhere
 sneak=()=>{const d=doc();d.books[0].private.misc='from Claude';d.books.push({id:'c',title:'Other',author:'A',type:'fiction',status:'want',private:{}});file=JSON.stringify(d);sha++};
 await p.click('text=Add a note');await p.fill('textarea','my note');await p.click('dialog button[type=submit]');await p.waitForTimeout(400);await ok();
 assert.match(doc().books[0].private.misc,/^from Claude\n\n\d+ \w+ \d{4}: my note$/);assert.equal(doc().books.length,2);
 // same box clash keeps both
 await p.click('.current .title');await p.fill('[name="private.prose"]','mine');sneak=()=>{const d=doc();d.books[0].private.prose='theirs';file=JSON.stringify(d);sha++};
 await p.click('dialog button[type=submit]');await p.waitForTimeout(400);await ok();assert.match(doc().books[0].private.prose,/theirs[^]*mine/);
 // offline, reload, recover
 fail=true;await p.click('text=Add a note');await p.fill('textarea','on the tube');await p.click('dialog button[type=submit]');await p.waitForSelector('text=safe on this device');
 await p.reload();await p.waitForSelector('text=safe on this device');fail=false;await p.evaluate(()=>dispatchEvent(new Event('online')));await ok();assert.match(doc().books[0].private.misc,/on the tube$/);
 // draft survives reload
 await p.click('.current .title');await p.fill('[name="private.structure"]','half written');await p.reload();await p.waitForSelector('.current .title');await p.click('.current .title');
 assert.equal(await p.inputValue('[name="private.structure"]'),'half written');await p.click('dialog >> text=Cancel');
 // missing file must not be recreated over
 const keep=file,n=puts;file=null;await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForSelector('text=missing from GitHub');assert.equal(puts,n);file=keep;
 // read-before-tracking option
 await p.evaluate(()=>dispatchEvent(new Event('online')));await ok();
 await p.click('#add');await p.fill('[name=title]','Long ago');await p.click('dialog >> text="Read"');await p.click('dialog >> text=Before I started tracking');
 assert(await p.isDisabled('[name=dateRead]'));await p.click('dialog button[type=submit]');await p.waitForTimeout(300);await ok();
 const old=()=>doc().books.find(b=>b.title==='Long ago');assert.equal(old().dateRead,'old');
 assert(await p.isChecked('[name=old]'));await p.click('dialog >> text=Cancel');assert.match(await p.textContent('tbody'),/Before tracking/);
 await p.click('.name >> text=Long ago');await p.click('dialog >> text=Before I started tracking');await p.fill('[name=dateRead]','2026-01-05');await p.click('dialog button[type=submit]');await p.waitForTimeout(300);await ok();assert.equal(old().dateRead,'2026-01-05');
 // opening an undated finished book and saving must not invent a date
 file=JSON.stringify({books:[...doc().books,{id:'u',title:'Undated',author:'A',type:'fiction',status:'read',dateRead:'',private:{}}]});sha++;
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.click('.name >> text=Undated');assert.equal(await p.inputValue('[name=dateRead]'),'');await p.click('dialog button[type=submit]');assert.equal(doc().books.find(b=>b.id==='u').dateRead,'');
 // filters, search and sorting on the made-up books
 {const q=await br.newPage({viewport:{width:360,height:800}});q.on('pageerror',e=>errs.push(e.message));await q.goto('file://'+S+'/books-preview.html');
 const titles=()=>q.$$eval('tbody .name',n=>n.map(e=>e.textContent));
 assert(await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sideways scroll at 360');
 const byDate=await titles();assert.equal(byDate[0],'A Short Walk to Winter');
 await q.click('#sort-date');const rev=await titles();assert.equal(rev[0],'How Joints Hold');assert.equal(rev[3],'A Short Walk to Winter');assert.equal(rev.length,7);
 await q.click('#sort-title');const az=await titles();await q.click('#sort-title');assert.deepEqual(await titles(),[...az].reverse());
 await q.click('#status-read');await q.click('#type-fiction');assert.deepEqual(await titles(),['A Short Walk to Winter']);
 await q.click('#type-all');assert.equal((await titles()).length,3);await q.click('#status-all');
 await q.fill('#search','harbour');assert.deepEqual(await titles(),["The Lamplighter's Ledger"]);
 await q.fill('#search','');await q.type('#search','lind');assert.deepEqual(await titles(),['How Joints Hold']);assert.equal(await q.evaluate(()=>document.activeElement.id),'search');
 await q.close();}
 // researched books and research requests
 {await p.evaluate(()=>dispatchEvent(new Event('online')));await ok();
 file=JSON.stringify({books:[...doc().books,{id:'r',title:'Zed Researched',author:'Q',type:'fiction',status:'researched',dateRead:'',private:{},synopsis:'A <i>blurb</i>',wordCount:95000,research:{liking:'Maybe',why:'Because',about:'spies',style:'plain',format:'first person'},lessons:[{goal:'Dialogue',note:'Shows it well'}]}]});sha++;
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForSelector('#status-researched:has-text("1")');
 assert.equal(await p.locator('.name >> text=Zed Researched').count(),0);
 await p.fill('#search','zed');await p.click('.name >> text=Zed Researched');
 assert.match(await p.textContent('.about'),/A <i>blurb<\/i>.*95,000 words.*Maybe\. Because.*first person/s);
 assert.match(await p.textContent('.about'),/What it can teachDialogue: Shows it well/);
 await p.click('dialog >> text=Research again');await p.waitForTimeout(300);await ok();assert(doc().books.find(b=>b.id==='r').researchRequested);
 await p.click('dialog >> text=Cancel request');await p.waitForTimeout(300);await ok();assert.equal(doc().books.find(b=>b.id==='r').researchRequested,'');
 await p.click('dialog .bar >> text=Cancel');await p.fill('#search','');
 await p.click('#status-researched');assert.equal(await p.locator('.name').count(),1);await p.click('#status-all');}
 // up next: a shortlist within Want to read, cleared when the status changes
 {const byId=()=>doc().books.find(b=>b.id==='n');file=JSON.stringify({books:[...doc().books,{id:'n',title:'Nextish',author:'Q',type:'fiction',status:'want',dateRead:'',private:{}}]});sha++;
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForSelector('.name >> text=Nextish');assert.equal(await p.locator('.next').count(),0);
 await p.click('tbody .name >> text=Nextish');const n=puts;await p.click('dialog button[type=submit]');await p.waitForTimeout(200);assert.equal(puts,n);
 await p.click('tbody .name >> text=Nextish');await p.click('dialog >> text="Up next"');await p.click('dialog button[type=submit]');await p.waitForTimeout(300);await ok();
 assert.equal(byId().upNext,true);assert.equal(byId().status,'want');
 await p.click('.next .name >> text=Nextish');assert(await p.isChecked('[name=upNext]'));await p.click('dialog >> text="Reading"');assert(await p.locator('dialog >> text="Up next"').isHidden());
 await p.click('dialog button[type=submit]');await p.waitForTimeout(300);await ok();assert.equal(byId().upNext,false);assert.equal(byId().status,'reading');assert.equal(await p.locator('.next').count(),0);}
 // series info: shown, searchable, editable
 {file=JSON.stringify({books:[...doc().books,{id:'s',title:'Serial',author:'Q',series:'Dirk Pitt, #9',type:'fiction',status:'want',dateRead:'',private:{}}]});sha++;
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForSelector('.name >> text=Serial');await p.fill('#search','dirk');await p.click('tbody .name >> text=Serial');
 assert.match(await p.textContent('.about'),/Series: Dirk Pitt, #9/);await p.click('dialog >> text=Book details');await p.fill('[name=series]','Dirk Pitt, #10');await p.click('dialog button[type=submit]');await p.waitForTimeout(300);await ok();
 assert.equal(doc().books.find(b=>b.id==='s').series,'Dirk Pitt, #10');await p.fill('#search','');}
 // filters
 await p.evaluate(()=>dispatchEvent(new Event('online')));await ok();await p.click('#type-nonfiction');await p.waitForSelector('text=No books match');await p.click('#type-all');
 await p.click('#disconnect');assert.equal(await p.evaluate(()=>localStorage.length),0);
 assert.deepEqual(errs,[]);console.log('ALL PASSED');await br.close();srv.close();
})().catch(e=>{console.error(e);process.exit(1)});
