const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const wjs=fs.readFileSync(path.join(root,'js/writeout.js'),'utf8');
const abjs=fs.readFileSync(path.join(root,'js/ab-loop.js'),'utf8');
const store={};
const ls={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)}};
global.localStorage=ls;
new Function(abjs)();
new Function(wjs)();
const W=global.EchoWrite;
const ok=(c,m)=>{if(!c)throw Error('FAIL: '+m);console.log('ok',m)};

ok(W.audioKey(3,'x',10)==='id:3'&&W.audioKey(null,'Uebungston.wav',10).indexOf('Uebungston.wav')>=0,'audioKey prefers id, else file+duration');
ok(!W.getNote('id:1',1,2),'empty store has no note');
const rec=W.setNote('id:1',4,5.2,{src:'hello',de:'hallo',auto:true,lang:'en'});
ok(rec.src==='hello'&&rec.de==='hallo'&&rec.auto===true,'setNote stores src+de');
const got=W.getNote('id:1',4,5.2);ok(got&&got.src==='hello','getNote exact key');
const near=W.getNote('id:1',4.02,5.18);ok(near&&near.src==='hello','getNote nearby 0.15 s still finds it');
W.setNote('id:1',4,5.2,{src:'Hello!',de:'Hallo!',auto:false});
ok(W.getNote('id:1',4,5.2).auto===false&&W.getNote('id:1',4,5.2).src==='Hello!','hand edit overwrites and marks auto=false');
ok(/Modell wird geladen: 40 %/.test(W.progressDe({status:'progress',progress:40,file:'model.onnx'})),'progress text is German and includes percent');
ok(/Einmalig/.test(W.progressDe({status:'initiate'})),'initiate mentions one-time download');
ok(W.OPUS_DE.en&&W.OPUS_DE.fr&&W.WHISPER.indexOf('whisper-tiny')>=0,'whisper-tiny + opus-mt-en-de (and other pairs) configured');
ok(!W.OPUS_DE.de,'no translation model needed for German source');

// recognize with stubbed transformers (no network)
let sawProg=false;
W._loadTf=async()=>({
  env:{},
  pipeline:async(task,model,opts)=>{
    if(opts&&opts.progress_callback)opts.progress_callback({status:'progress',progress:50,file:'stub.onnx'});
    if(task==='automatic-speech-recognition')return async()=>({text:'  bonjour  ',language:'fr'});
    if(task==='translation')return async()=>[{translation_text:'Guten Tag'}];
    throw new Error('unknown task '+task);
  }
});
(async()=>{
  const samples=new Float32Array(16000);
  const r=await W.recognize(samples,16000,p=>{if(p&&p.status==='progress')sawProg=true},{device:'wasm'});
  ok(r.src==='bonjour'&&r.lang==='fr'&&r.de==='Guten Tag','recognize transcribes and translates via stub');
  ok(sawProg,'progress callback fired');
  // German source: de field copies text, no MT required
  W.resetModels();
  W._loadTf=async()=>({env:{},pipeline:async(task)=>{
    if(task==='automatic-speech-recognition')return async()=>({text:'Guten Morgen',language:'de'});
    throw new Error('MT should not load for German');
  }});
  const r2=await W.recognize(samples,16000,()=>{});
  ok(r2.src==='Guten Morgen'&&r2.de==='Guten Morgen','German source fills both fields without MT');
  console.log('ALL PASS');
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
