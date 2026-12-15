
const A=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process'), http=require('node:http'), os=require('node:os');
const ts=require('typescript'), {createInstrumenter}=require('istanbul-lib-instrument'), C=require('istanbul-lib-coverage'), {chromium}=require('playwright');
(async()=>{
process.chdir(path.resolve(__dirname,'../..'));

const qa=fs.mkdtempSync(path.join(os.tmpdir(),'mahjong-coverage-'));
try {
const nodeReport=path.join(qa,'model.json'), roots=['game-core.ts','game.ts'], layouts={}, derived={};
for(const file of roots){
 const inst=createInstrumenter({parserPlugins:['typescript'],esModules:false,coverageVariable:'__mahjongCoverage__'});
 const compiled=ts.transpileModule(inst.instrumentSync(fs.readFileSync(file,'utf8'),file),{fileName:file,compilerOptions:{module:ts.ModuleKind.None,target:ts.ScriptTarget.ES2022,strict:true},reportDiagnostics:true});
 A.deepEqual(compiled.diagnostics,[]);layouts[file]=inst.lastFileCoverage();derived[file.replace(/\.ts$/,'.js')]=compiled.outputText;
}
const merge=C.createCoverageMap({});
const combine=raw=>{for(const [filename,value] of Object.entries(raw)){A.ok(roots.includes(filename));for(const k of ['statementMap','fnMap','branchMap'])A.deepEqual(JSON.parse(JSON.stringify(value[k])),JSON.parse(JSON.stringify(layouts[filename][k])));}merge.merge(raw);};
const model=path.join(qa,'model');fs.mkdirSync(path.join(model,'test'),{recursive:true});
fs.writeFileSync(path.join(model,'game-core.js'),derived['game-core.js']);
fs.copyFileSync('test/game-core.test.js',path.join(model,'test','game-core.test.js'));
fs.writeFileSync(path.join(model,'receipt.cjs'),'process.on("exit", () => require("node:fs").writeFileSync('+JSON.stringify(nodeReport)+', JSON.stringify(globalThis.__mahjongCoverage__)));');
const modelLog=cp.execFileSync(process.execPath,['--require','./receipt.cjs','./test/game-core.test.js'],{cwd:model,encoding:'utf8'});
A.match(modelLog,/ pass 7\b/);fs.writeFileSync(path.join(qa,'instrumented-model-results.txt'),modelLog);
combine(JSON.parse(fs.readFileSync(nodeReport,'utf8')));
const dist=new Map([['/mahjong/',['text/html',fs.readFileSync('index.html')]],['/mahjong/styles.css',['text/css',fs.readFileSync('styles.css')]],...Object.entries(derived).map(([name,text])=>['/mahjong/'+name,['text/javascript',text]])]);
const server=http.createServer((req,res)=>{const asset=dist.get(req.url); if(!asset){res.writeHead(404).end();return;} res.writeHead(200,{'Content-Type':asset[0]+';charset=utf-8'}).end(asset[1]);});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
let browser;
try{
browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1280,height:820}}), errors=[], checks=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(3000);
const url='http://127.0.0.1:'+server.address().port+'/mahjong/';
await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
A.equal((await page.goto(url)).status(),200);
const id=x=>page.locator('#'+x), text=x=>id(x).innerText(), press=x=>id(x).click();
const rule=(name)=>page.getByRole('button',{name});
const phase=()=>text('phase-label');
const log=()=>text('activity-log');
A.equal(await phase(),'Ready');A.equal(await id('draw-button').isEnabled(),false);
await press('play-round-button');
A.equal(await phase(),'playing');A.match(await log(),/Fresh Round starts/);
A.equal(await id('human-hand').getByRole('button').count(),14);
A.match(await id('seat-1').innerText(),/concealed/);
const pre=Number(await text('wall-count'));await press('draw-button');
A.ok(Number(await text('wall-count'))<pre);A.match(await log(),/You draw/);
const first=await id('human-hand').getByRole('button').first().innerText();
await id('human-hand').getByRole('button').first().click();
A.match(await log(),/You discard/);
A.ok((await id('seat-0').innerText()).includes(first));
if(await id('pass-button').isEnabled()) await press('pass-button');
checks.push('live four-seat deal, concealment, draw, human discard and claim audit');

await press('guided-demo-button');A.match(await log(),/West Win Claim is legal/);
A.equal(await rule('West may win on 3B').isVisible(),true);
A.match(await text('blocked-actions'),/Pung waits until all Win Claims pass/);
await press('pass-button');A.equal(await rule('Across may pung 3B').isVisible(),true);
A.match(await text('blocked-actions'),/Chow waits until all Pung claims pass/);
await press('pass-button');A.equal(await rule('Next may chow 3B').isVisible(),true);
await press('pass-button');A.match(await log(),/fully resolved/);
await rule('Next may chow 3B').click();A.match(await log(),/claim resolves/);
A.equal(await id('pass-button').isEnabled(),false);
await press('guided-demo-button');await press('pass-button');await rule('Across may pung 3B').click();
A.equal(await phase(),'playing');A.match(await log(),/claim resolves/);
await press('guided-demo-button');await rule('West may win on 3B').click();
A.equal(await phase(),'won');A.equal(await id('draw-button').isEnabled(),false);
checks.push('priority demo covers blocked reasons, all three pass transitions, and winning/Pung/Chow claims');
await press('play-round-button');
for(let n=0;n<156&&await id('draw-button').isEnabled();n++)await id('draw-button').evaluate(el=>el.click());
A.equal(await phase(),'draw');A.match(await log(),/exhaustive draw/);
A.match(await id('seat-0').innerText(),/F[1-8]/);
checks.push('wall exhaustion and revealed Flores');

await page.evaluate(()=>{
 const core=window.FilipinoMahjonggCore;
 const create=core.createDemoRound;
 core.createDemoRound=options=>{
  core.createDemoRound=create;
  const front=options.wall.filter(tile=>tile!=='E');
  const east=options.wall.filter(tile=>tile==='E');
  if(east.length!==4)throw Error('Expected four east tiles');
  front.splice(52,0,east[0]);
  front.push(...east.slice(1));
  return create({...options,wall:front});
 };
});
await press('play-round-button');
const before=Number(await text('wall-count'));
await id('human-hand').getByRole('button',{name:'E',exact:true}).click();
const turnLog=await log();
A.match(turnLog,/No one claims E/);
A.match(turnLog,/Next draws.*discards/);
A.match(turnLog,/Across draws.*discards/);
A.match(turnLog,/West draws.*discards/);
A.match(turnLog,/Your turn returns/);
A.ok(Number(await text('wall-count'))<before);
checks.push('unclaimed discard steps all three opponents and returns human turn');

// Seat 0 receives alternating draws and the extra tile at position 52.
const arrangeDeal=(entries,{reserve=[],cutoff}={})=>page.evaluate(({entries,reserve,cutoff})=>{
 const core=window.FilipinoMahjonggCore, create=core.createDemoRound;
 core.createDemoRound=options=>{
  core.createDemoRound=create;
  const rest=[...options.wall], fixed=new Map(entries);
  for(const tile of fixed.values()){
   const i=rest.indexOf(tile);
   if(i<0)throw Error('Fixture exceeds the tile inventory: '+tile);
   rest.splice(i,1);
  }
  // Keep flowers out of the initial deals so the specified draws don't shift.
  const drawable=rest.filter(tile=>!core.isFlower(tile)&&!reserve.includes(tile)), tail=rest.filter(tile=>core.isFlower(tile)||reserve.includes(tile));
  const limit=Math.max(...fixed.keys())+1;
  const wall=Array.from({length:limit},(_,i)=>fixed.get(i)??drawable.shift());
  return create({...options,wall:[...wall,...drawable,...tail].slice(0,cutoff)});
 };
},{entries,reserve,cutoff});

await arrangeDeal([[2,'E'],[6,'E'],[52,'E']]);
await press('play-round-button');
await id('human-hand').getByRole('button',{name:'E',exact:true}).click();
A.equal(await rule('Across may pung E').isVisible(),true);
A.match(await log(),/Across may pung E/);
A.equal(await phase(),'playing');
checks.push('an actual discard opens a live Pung claim');

const winning=['1B','2B','3B','1C','2C','3C','4C','5C','6C','7D','8D','9D','E','E'];
await arrangeDeal([...winning.map((tile,i)=>[i*4,tile]),[53,'S']]);
await press('play-round-button');
await press('draw-button');
await id('human-hand').getByRole('button',{name:'S',exact:true}).click();
A.equal(await phase(),'won');
A.match(await log(),/You win:.*pair E-E/);
A.equal(await id('draw-button').isEnabled(),false);
checks.push('a complete live winning hand ends the round after the extra tile is discarded');

// Exercise genuine live Chow and Win Claim discovery, not just the tutorial.
await arrangeDeal([[1,'1B'],[5,'2B'],[52,'3B']],{reserve:['3B']});
await press('play-round-button');
await id('human-hand').getByRole('button',{name:'3B',exact:true}).last().click();
A.equal(await rule('Next may chow 3B').isVisible(),true);
await press('pass-button');
A.match(await log(),/Claim Window remains visible as an audit record/);

const waiting=['1B','2B','3B','1C','2C','3C','4C','5C','6C','7D','8D','9D','E'];
const nextHand=waiting.map((tile,i)=>[i*4+1,tile]);
await arrangeDeal([...nextHand,[52,'E']],{reserve:['E']});
await press('play-round-button');
await id('human-hand').getByRole('button',{name:'E',exact:true}).click();
A.equal(await rule('Next may win on E').isVisible(),true);
await rule('Next may win on E').click();
A.equal(await phase(),'won');

await arrangeDeal([...nextHand,[52,'S'],[53,'E']],{reserve:['S','E']});
await press('play-round-button');
await id('human-hand').getByRole('button',{name:'S',exact:true}).click();
A.equal(await phase(),'won');
A.match(await log(),/Next wins by self-draw:.*pair E-E/);
A.equal(await id('draw-button').isEnabled(),false);

await arrangeDeal([[52,'E']],{reserve:['E'],cutoff:53});
await press('play-round-button');
A.equal(await text('wall-count'),'0');
await id('human-hand').getByRole('button',{name:'E',exact:true}).click();
A.equal(await phase(),'draw');
A.match(await log(),/No one claims E/);
A.match(await log(),/exhaustive draw/);
A.doesNotMatch(await log(),/Your turn returns/);
// Three opponents take the last three tiles. The human's automatic return draw must fail cleanly.
await arrangeDeal([[52,'1B']],{reserve:['1B','2B','3B'],cutoff:56});
await press('play-round-button');
A.equal(await text('wall-count'),'3');
await id('human-hand').getByRole('button',{name:'1B',exact:true}).click();
A.equal(await phase(),'draw');
A.match(await log(),/No one claims 1B/);
for(const seat of ['Next','Across','West'])A.match(await log(),new RegExp(seat+' draws.*discards'));
A.match(await log(),/exhaustive draw/);
A.doesNotMatch(await log(),/Your turn returns/);
checks.push('live Chow, rejected Chow, discard wins, self-draw, and wall exhaustion during AI and human turns');

await press('guided-demo-button');
await rule('West may win on 3B').click();
A.equal(await phase(),'won');
const beforeEnd=Number(await text('wall-count'));
const transcript=await log();
for(const target of ['draw-button','pass-button']){
 A.equal(await id(target).isEnabled(),false);
 await id(target).dispatchEvent('click');
}
await id('human-hand').getByRole('button').first().dispatchEvent('click');
A.equal(await phase(),'won');A.equal(Number(await text('wall-count')),beforeEnd);A.equal(await log(),transcript);
checks.push('stale draw, discard and pass cannot change a finished hand');

const edge=await page.evaluate(()=>{
 const m=window.FilipinoMahjonggCore;
 const defaultRound=m.createDemoRound();
 const trio=m.evaluateStandardWinningShape(['1B','1B','1B','2C','2C','2C','3D','3D','3D','4C','4C','4C','E','E']);
 const ties=m.resolveClaimWindow({discard:'3B',candidates:[{player:3,type:'win'},{player:1,type:'win'}]});
 const empty=m.createDemoRound({wall:[]});
 const noTile=m.revealFlores(empty,0);
 const notFlower=m.createDemoRound({wall:['1B']});
 const plain=m.revealFlores(notFlower,0);
 const lastFlower=m.createDemoRound({wall:['F1']});
 const noReplacement=m.revealFlores(lastFlower,0);
 return [Array.isArray(defaultRound.wall),trio.isWin===true,ties.availableActions[0].player===1,noTile.revealed===null,plain.revealed===null&&plain.replacement==='1B',noReplacement.replacement===null,lastFlower.phase==='draw',
   m.evaluateStandardWinningShape(['1B']).isWin===false,
   m.evaluateStandardWinningShape(['1B','2B','3B','1C','2C','3C','4C','5C','6C','8D','9D','9D','E','E']).isWin===false,
   m.resolveClaimWindow({discard:'1B'}).availableActions.length===0,
   m.sortTiles(['XQ','2B','N','F1']).length===4];
});
A.deepEqual(edge,edge.map(()=>true));
combine(await page.evaluate(()=>window.__mahjongCoverage__));
A.deepEqual(errors,[]);A.deepEqual(merge.files().sort(),roots.sort());
const files=Object.fromEntries(roots.map(r=>[r,merge.fileCoverageFor(r).toSummary().toJSON()]));
const total=merge.getCoverageSummary().toJSON();
console.log(JSON.stringify({browser:browser.version(),scope:'full authored browser game.ts and rules game-core.ts; generated JS, static markup/styles and tooling excluded',metrics:total,files,nodeTests:7,checks,missing:Object.fromEntries(roots.map(name=>{const v=merge.fileCoverageFor(name);return [name,Object.entries(v.branchMap).flatMap(([id,b])=>v.b[id].flatMap((n,k)=>n?[]:[{line:b.loc.start.line,type:b.type,alternative:k}]))];}))},null,2));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}finally{const dir=fs.realpathSync(qa);A.equal(path.dirname(dir),fs.realpathSync(os.tmpdir()));A.match(path.basename(dir),/^mahjong-coverage-/);fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
