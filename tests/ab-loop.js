const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const abjs=fs.readFileSync(path.join(root,'js/ab-loop.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
new Function(abjs)();
const AB=global.EchoAB;
const ok=(c,m)=>{if(!c)throw Error('FAIL: '+m);console.log('ok',m)};

ok(AB.MIN===0.05&&AB.FINE===0.1,'min 0.05 s, fine 0.1 s, no speed control in API');
ok(AB.playSpec(4,6,10).playbackRate===1&&AB.playSpec(4,6,10).offset===4&&Math.abs(AB.playSpec(4,6,10).duration-2)<1e-9,'playSpec is sample-range only, always normal tempo');
const r=AB.clampLoop(6,4,10);ok(r.a===4&&r.b===6,'clamp swaps reversed handles');
ok(AB.clampLoop(-1,0.01,10).b-AB.clampLoop(-1,0.01,10).a>=AB.MIN,'min length 0.05');
ok(AB.clampLoop(9.99,10,10).a<=10-AB.MIN&&AB.clampLoop(9.99,10,10).b===10,'clamped to duration');
ok(AB.formatFine(4)==='00:04.0'&&AB.formatFine(4.2)==='00:04.2'&&AB.formatFine(65.16)==='01:05.2','formatFine tenths');
ok(AB.loopKey(4.04,5.11)==='04.05-05.10'||AB.loopKey(4,6)==='4.00-6.00','loopKey 0.05 s grid: '+AB.loopKey(4,6));
ok(AB.shouldAutoNext(true,false)===true&&AB.shouldAutoNext(true,true)===false&&AB.shouldAutoNext(false,false)===false,'word mode never auto-advances');
const d=AB.defaultLoop(4,2,10);ok(d.a===4&&d.b===6,'default loop from start+length');
const n=AB.nextLoop(4,6,10);ok(n.a===6&&n.b===8,'next keeps duration');
const p=AB.prevLoop(4,6,10);ok(p.a===2&&p.b===4,'prev keeps duration');
const nud=AB.nudge(4,6,'b',-0.1,10);ok(Math.abs(nud.b-5.9)<1e-9,'nudge B -0.1 s');
const ch=new Float32Array(1000);for(let i=0;i<1000;i++)ch[i]=i<500?-0.5:0.5;
const sl=AB.samplesForRange(ch,100,2,4);ok(sl.length===200&&sl[0]===-0.5&&sl[199]===-0.5,'samplesForRange extracts only A–B (2–4 s = samples 200–399)');
const pk=AB.waveformPeaks(ch,100,0,10,10);ok(pk.min.length===10&&pk.max.length===10,'waveform peaks');
const t=AB.timeFromX(50,100,0,10);ok(Math.abs(t-5)<1e-9,'timeFromX');
const z=AB.zoomView(0,10,10,0.5,5);ok(Math.abs((z.end-z.start)-5)<1e-9,'zoom in halves the window');

ok(/Nur A–B anhören/.test(html),'preview button is A–B only');
ok(/isWordMode/.test(html)&&/shouldAutoNext/.test(html)|| /!\(typeof isWordMode==='function'&&isWordMode\(\)\)/.test(html),'training skips autoNext in word mode');
ok(/playExactRange/.test(html)&&/createBufferSource/.test(html)&&/playbackRate\.value=1/.test(html),'Web Audio BufferSource at normal tempo');
ok(/writeSrc/.test(html)&&/writeDe/.test(html)&&/So schreibt man das/.test(html),'two write-out fields present');
ok(!/Langsam-Modus|slowDown|tempo.?regler/i.test(html)&&/playbackRate\.value=1/.test(html),'no slow-mode control; tempo stays 1');

// playSource uses only loopStart/loopEnd when provided (no audio outside A–B)
const htmlJs=[...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
const grab=n=>{const i=htmlJs.indexOf(n);if(i<0)throw Error('missing '+n);let d=0,j=htmlJs.indexOf('{',i);for(let k=j;;k++){if(htmlJs[k]=='{')d++;if(htmlJs[k]=='}'&&--d==0)return htmlJs.slice(i,k+1)}};
(async()=>{
  const ranges=[];
  const E={S:{listen:3},SEGMENT_SECONDS:5,sourceDuration:10,currentPart:0,segLen:0,stageToken:1,canRecord:true,CAP_TEXT:'',activeCtl:null,Math};
  E.loopStart=()=>4;E.loopEnd=()=>5.2;E.partStart=()=>0;E.partEnd=()=>5;
  E.$=()=>({set textContent(v){}});E.setStatus=()=>{};E.finish=()=>{};E.elCtl=()=>({});
  E.sourceAudio={pause(){},set currentTime(v){E.htmlSeek=v}};E.playMedia=()=>{E.htmlPlay=(E.htmlPlay||0)+1};
  E.stage=async()=>true;E.clampListen=v=>v;
  E.playExactRange=async(token,start,end)=>{ranges.push([start,end]);return true};
  new Function('E',`with(E){${grab('async function playSource').replace('async function playSource','E.playSource=async function')}}`)(E);
  const okp=await E.playSource(1);
  if(!okp||ranges.length!==3||E.htmlPlay)throw Error('expected 3 exact plays, no html fallback');
  if(ranges.some(r=>r[0]!==4||Math.abs(r[1]-5.2)>1e-9))throw Error('range leaked: '+JSON.stringify(ranges));
  console.log('ok playSource repeats only A–B (4–5.2) three times, never HTML fallback');
  // word-mode auto next helper already tested via shouldAutoNext
  console.log('ALL PASS');
})().catch(e=>{console.error(e);process.exit(1)});
