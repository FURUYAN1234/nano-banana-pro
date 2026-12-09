import test,{before,after}from'node:test';import assert from'node:assert/strict';import{createServer}from'vite';
let server,provider,setResponse,prompts;const calls=[];
before(async()=>{server=await createServer({configFile:false,envFile:false,appType:'custom',logLevel:'silent',plugins:[{name:'news-outbound-fixture',enforce:'pre',resolveId(id,importer){if(id==='virtual:news-outbound'||id==='./ai-provider'&&importer?.endsWith('/scenario-provider.js'))return'\0news-outbound';},load(id){if(id==='\0news-outbound')return'let fn;export const setResponse=value=>{fn=value};export const callAI=(...args)=>fn(...args);';}}],server:{middlewareMode:true,watch:null}});provider=await server.ssrLoadModule('/src/lib/scenario-provider.js');prompts=await server.ssrLoadModule('/src/lib/prompts.js');({setResponse}=await server.ssrLoadModule('virtual:news-outbound'));setResponse(async(...args)=>{calls.push(args);throw Object.assign(new Error('fixture stops before provider HTTP'),{name:'AbortError',code:'CANCELLED'});});});
after(async()=>{await server?.close();});
const args={scenarioMode:'book-page-4-final',castList:'## 1. Nagi\nAdult guide.',inputMode:'news',manualTopic:'',categories:[{id:'science',keywords:'UNIQUE_SCIENCE_CATEGORY',label:'Science',checked:true},{id:'sports',keywords:'UNSELECTED_SPORTS',label:'Sports',checked:false}],targetDate:'2026-11-15',customLocation:'',customOutfit:'',punchlineType:'Surreal',scenarioModelId:'gpt-6-luna',onProgress(){}};
test('real provider request receives selected category/date and news search with empty manual topic',async()=>{
 calls.length=0;await assert.rejects(provider.generateScenario(args));assert.equal(calls.length,1);const[prompt,,, ,options]=calls[0];assert.match(prompt,/UNIQUE_SCIENCE_CATEGORY/);assert.match(prompt,/2026-11-15/);assert.match(prompt,/ニュース入力・検索条件/);assert.match(prompt,/今回の検索結果から1件選定/);assert.doesNotMatch(prompt,/UNSELECTED_SPORTS/);assert.equal(options.useWebSearch,true);assert.equal(options.modelRoute,'scenario');assert.equal(options.scenarioModelId,'gpt-6-luna');
});
test('manual book provider retains literal topic and does not activate news search',async()=>{
 calls.length=0;const topic='Nagi connects the cable. Nagi「Exact supplied dialogue.」';await assert.rejects(provider.generateScenario({...args,inputMode:'manual',manualTopic:topic}));assert.equal(calls.length,1);assert.ok(calls[0][0].includes(topic));assert.doesNotMatch(calls[0][0],/ニュース入力・検索条件|UNIQUE_SCIENCE_CATEGORY|UNSELECTED_SPORTS/);assert.equal(calls[0][4].useWebSearch,false);
});
test('ordinary four-panel news keeps existing selected category/date contract while internal book opt-in adds no manual news instructions',()=>{
 const common={...args,randomCategory:'UNIQUE_SCIENCE_CATEGORY',searchTopicKeywords:'UNIQUE_SCIENCE_QUERY',newsContext:'',ragReactions:''};const ordinary=prompts.getScenarioPrompt({...common,scenarioMode:'four-panel'});assert.match(ordinary,/UNIQUE_SCIENCE_CATEGORY/);assert.match(ordinary,/UNIQUE_SCIENCE_QUERY/);assert.match(ordinary,/2026-11-15/);assert.doesNotMatch(ordinary,/ニュース入力・検索条件/);const book=prompts.getScenarioPrompt({...common,inputMode:'manual',manualTopic:'literal story'});assert.doesNotMatch(book,/ニュース入力・検索条件/);assert.ok(book.includes('literal story'));
});
test('Gemini fixed six uses its JSON response format while OpenAI retains its schema', async () => {
  const request = {...args, inputMode:'manual', manualTopic:'図書室で返却本を探す。', scenarioMode:'four-panel', autoSelectPanelCount:true, fixedPanelCount:6};
  {
    for (const engine of ['gemini','openai']) {
      calls.length=0;
      await assert.rejects(provider.generateScenario({...request,provider:engine}));
      assert.equal(calls.length,1);
      const [prompt,,,,options]=calls[0];
      if (engine === 'gemini') {
        assert.equal(options.responseFormat, 'json_object');
        assert.match(prompt, /"panel_6"/);
      } else {
        assert.equal(options.responseFormat.type, 'json_schema');
        assert.doesNotMatch(prompt, /出力は次のスキーマ/);
      }
    }
  }
});
