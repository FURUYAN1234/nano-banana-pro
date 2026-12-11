
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBookFinalReviewPrompt, parseBookFinalReview, confirmRoomObservationIdentities, renderBookInOrder, reviewSavedPages } from '../src/lib/mcp/render-book.js';
import { inspectBookFrameBridges } from '../src/lib/mcp/book-frame-evidence.js';

test('a positive checkbox cannot contradict what the observer actually described', async () => {
  const seen = {panel:2,landmark:'wall sign',status:'seen',evidence:'A brass kettle has a spout and handle.'};
  const review={status:'pass',findings:[],roomObservations:[seen]};
  let calls=0;
  const read=decision=>async prompt=>{
    calls++;assert.ok(prompt.includes(seen.evidence));assert.ok(prompt.includes('wall sign'));
    return JSON.stringify([{id:1,identity:decision,reason:'The object described has a spout and handle.'}]);
  };
  assert.equal((await confirmRoomObservationIdentities(review,read('different'))).status,'defect');
  assert.equal((await confirmRoomObservationIdentities(review,read('unclear'))).status,'unverified');
  assert.equal((await confirmRoomObservationIdentities(review,read('same'))).status,'pass');
  await assert.rejects(confirmRoomObservationIdentities(review,async()=>JSON.stringify([])));
  const unrelated={status:'pass',findings:[]};
  assert.equal(await confirmRoomObservationIdentities(unrelated,read('same')),unrelated);
  assert.equal(calls,3);
});

test('a mapped reveal needs evidence in the actual panel, while incidental scenery can stay out of view', () => {
  const checks=[{panel:2,landmark:'wall sign',previousBlocker:'pillar'}];
  const reply = observations => JSON.stringify({checked:true,findings:[],roomObservations:observations});
  const observation={panel:2,landmark:'wall sign',evidence:'A brass kettle with a handle occupies the wall opening.'};
  assert.throws(()=>parseBookFinalReview(reply([]),4,checks));
  assert.throws(()=>parseBookFinalReview(reply([{...observation,panel:1,status:'seen'}]),4,checks));
  assert.throws(()=>parseBookFinalReview(reply([{...observation,status:'seen',evidence:''}]),4,checks));
  assert.equal(parseBookFinalReview(reply([{...observation,status:'wrong_or_missing'}]),4,checks).status,'defect');
  assert.equal(parseBookFinalReview(reply([{...observation,status:'uncertain'}]),4,checks).status,'unverified');
  assert.equal(parseBookFinalReview(reply([{...observation,status:'incidental'}]),4,checks).status,'pass');
  assert.equal(parseBookFinalReview(reply([{...observation,status:'seen',evidence:'A rectangular sign with lettering hangs above the opening.'}]),4,checks).status,'pass');
  const prompt=buildBookFinalReviewPrompt({page:{index:1,kind:'comic',panelCount:4},scenario:'',references:[{role:'background'}],roomReveals:checks});
  assert.match(prompt,/roomObservations/);
  assert.match(prompt,/wall sign/);
});

function bookRun({ faultyPage, cancelled, noSavedImage } = {}) {
  const pages = [
    { id: 'cover', index: 0, kind: 'illustration' },
    { id: 'first', index: 1, kind: 'manga', panelCount: 4 },
    { id: 'last', index: 2, kind: 'manga', panelCount: 4 },
  ];
  const saved = new Set(['cover']);
  const operations = [];
  const context = {
    throwIfCancelled() {
      if (cancelled && operations.includes('review:cover:none')) {
        throw Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
      }
    },
    async loadPage(pageId) {
      operations.push('load:' + pageId);
      return { pageId, page: pages.find(page => page.id === pageId), expectedScenario: pageId,
        snapshot: saved.has(pageId) ? { accepted: true, generatedImage: 'saved-' + pageId } : undefined };
    },
    async invoke({ operation, pageId }) {
      operations.push(operation + ':' + pageId);
      if (operation === 'image' && pageId !== noSavedImage) saved.add(pageId);
      return { success: true };
    },
  };
  const run = renderBookInOrder({
    job: { project: { pages } }, context,
    async reviewPage({ pageId, snapshot }, previous) {
      assert.equal(snapshot.generatedImage, 'saved-' + pageId);
      operations.push('review:' + pageId + ':' + (previous?.scenario ?? 'none'));
      return { status: pageId === faultyPage ? 'defect' : 'pass', imageSha256: pageId };
    },
  });
  return { run, operations };
}

test('book renders and saves all pending pages before reviewing every saved page in order', async () => {
  const { run, operations } = bookRun();
  const outcome = await run;
  assert.equal(outcome.success, true);
  assert.deepEqual(outcome.result.completed, [
    { pageId: 'cover', retained: true }, { pageId: 'first', retained: false }, { pageId: 'last', retained: false },
  ]);
  assert.deepEqual(operations.filter(op => !op.startsWith('load:')), [
    'apply_page:first', 'prompt:first', 'image:first',
    'apply_page:last', 'prompt:last', 'image:last',
    'review:cover:none', 'review:first:cover', 'review:last:first',
  ]);
  assert.equal(outcome.result.finalReview.status, 'pass');
});

test('final defects preserve saved pages and do not prevent reviewing subsequent pages', async () => {
  const { run } = bookRun({ faultyPage: 'first' });
  const result = await run;
  assert.equal(result.success, false);
  assert.equal(result.result.complete, false);
  assert.equal(result.result.finalReview.status, 'needs_review');
  assert.deepEqual(result.result.finalReview.pages.map(page => page.status), ['pass', 'defect', 'pass']);
});

test('saved-page review touches only the selected originals, in book order, with no image generation', async () => {
  const pages = [{id:'a',index:1},{id:'b',index:2},{id:'c',index:3}];
  const calls = [];
  const context = {throwIfCancelled(){},invoke(){throw new Error('No image operation is allowed');},
    async loadPage(id) {calls.push(`load:${id}`);return {snapshot:{accepted:id!=='b',generatedImage:`saved:${id}`}};}};
  const reviewPage = async ({snapshot}, previous) => {
    assert.equal(previous,null);
    calls.push(snapshot.generatedImage);
    return {status:'pass',imageSha256:snapshot.generatedImage};
  };
  const run = pageIds => reviewSavedPages({job:{project:{pages},input:{pageIds}},context,reviewPage});
  const selected = await run(['c','a']);
  assert.equal(selected.success,true);
  assert.equal(selected.result.finalReview.scope,'selected_pages');
  assert.deepEqual(calls,['load:a','saved:a','load:c','saved:c']);
  await assert.rejects(run(['a','a']),{code:'INVALID_REVIEW_PAGE_SELECTION'});
  await assert.rejects(run(['absent']),{code:'INVALID_REVIEW_PAGE_SELECTION'});
  await assert.rejects(run({includes:true}),{code:'INVALID_REVIEW_PAGE_SELECTION'});
  const missing = await run(['b','c']);
  assert.equal(missing.error.code,'BOOK_FINAL_REVIEW_INCOMPLETE');
  assert.deepEqual(missing.result.finalReview.pages.map(({pageId,status,code})=>[pageId,status,code]),
    [['b','unverified','BOOK_FINAL_REVIEW_SOURCE_MISSING'],['c','pass',undefined]]);
  assert.deepEqual(calls,['load:a','saved:a','load:c','saved:c','load:b','load:c','saved:c']);
});

test('a missing saved page and an explicit cancellation cannot give a completed review', async () => {
  const missing = await bookRun({ noSavedImage: 'last' }).run;
  assert.equal(missing.error.code, 'BOOK_FINAL_REVIEW_SOURCE_MISSING');
  await assert.rejects(bookRun({ cancelled: true }).run, { code: 'CANCELLED' });
});

test('final review requires grounded findings and shares the visual review criteria', () => {
  assert.deepEqual(parseBookFinalReview('{"checked":true,"findings":[]}', 4), { status: 'pass', findings: [] });
  for (const findings of [
    '{"checked":false,"findings":[]}',
    '{"checked":true,"findings":[{"status":"defect","panel":5,"evidence":"loose cuff","expected":"long sleeve"}]}',
    '{"checked":true,"findings":[{"status":"defect","panel":1,"evidence":"","expected":"long sleeve"}]}',
  ]) assert.throws(() => parseBookFinalReview(findings, 4));
  const review = parseBookFinalReview('{"checked":true,"findings":[{"status":"unverified","panel":2,"evidence":"text obscured","expected":"speaker named in script"}]}', 4);
  assert.equal(review.status, 'unverified');
  const prompt = buildBookFinalReviewPrompt({
    page: { index: 2, kind: 'manga', panelCount: 4 },
    scenario: 'keep long sleeves', previousPage: { index: 1, scenario: 'take the key' }, references: [{ role: 'character_sheet' }],
  });
  const evidenceRule='For a handedness finding, trace the visible arm from its shoulder';
  const reviewInputs={page:{index:2,kind:'comic',panelCount:4},scenario:'catch the bookmark',references:[]};
  assert.equal(buildBookFinalReviewPrompt({...reviewInputs,gemini:false}),buildBookFinalReviewPrompt(reviewInputs));
  assert.ok(!prompt.includes(evidenceRule));
  const geminiPrompt=buildBookFinalReviewPrompt({...reviewInputs,gemini:true});
  assert.ok(geminiPrompt.includes(evidenceRule));
  assert.ok(geminiPrompt.includes('above the wrist with exposed forearm is a rolled sleeve'));
  assert.match(prompt, /telephoto compression.*equally sized subjects at different depths/);
  assert.match(prompt, /local motion blur is explicitly requested.*stationary details stay sharp/);
  assert.match(prompt, /Accept a subtle, readable effect when the image is coherent/);
  assert.ok(geminiPrompt.includes('when the same actor, target, action and result remain clear'));
  assert.ok(geminiPrompt.includes('the crossing is present even when the cuff stays within its own panel'));
  assert.ok(geminiPrompt.includes('when its contact, identity or story function depends on that part'));
  assert.ok(geminiPrompt.includes('duplicated anatomy, a missing necessary crossing'));
  for (const phrase of ['LIMB OWNERSHIP', 'SCENE RELATIONSHIPS', 'VISIBLE WARDROBE AND PROPS', 'previous story page', 'take the key', 'character_sheet']) {
    assert.ok(prompt.includes(phrase), phrase);
  }
});

test('Gemini frame evidence requires two observed rules and a painted interruption between them', () => {
  const frame = (painted, turn = false) => {
    const width = 160, height = 200;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const across = turn ? y : x;
        const along = turn ? x : y;
        const rule = across === 70 || across === 76;
        const gutter = across > 70 && across < 76;
        const bridge = painted && along >= 100 && along < 111;
        const rgb = bridge ? [212, 159, 120] : rule ? [25, 25, 25] : gutter ? [255, 255, 255] : [187, 149, 101];
        data.set([...rgb, 255], (y * width + x) * 4);
      }
    }
    return { width, height, data };
  };
  assert.deepEqual(inspectBookFrameBridges(frame(false)), []);
  const [vertical] = inspectBookFrameBridges(frame(true));
  assert.equal(vertical.direction, 'vertical');
  assert.deepEqual(vertical.rules, [70,76]);
  assert.deepEqual(vertical.interrupted, [100,111]);
  const [horizontal] = inspectBookFrameBridges(frame(true,true));
  assert.equal(horizontal.direction, 'horizontal');
  assert.deepEqual(horizontal.interrupted, [100,111]);
});

test('Gemini identifies each evidence crop after previous page and reference images', () => {
  const base = {page:{index:3,kind:'comic',panelCount:3},scenario:'Approved storyboard',
    previousPage:{index:2},references:[{role:'character_sheet'},{role:'prop'}]};
  const frameEvidence = [{direction:'vertical',rules:[70,79],interrupted:[100,111],crop:{x:55,y:80,width:64,height:50}}];
  const prompt = buildBookFinalReviewPrompt({...base,gemini:true,frameEvidence});
  assert.match(prompt, /Image 5 is a native crop of Image 1/);
  assert.match(prompt, /Both are interrupted from 100 to 111/);
  assert.match(prompt, /A fragment without a plausible attachment or a missing required contact still warrants a finding/);
  assert.equal(buildBookFinalReviewPrompt({...base,frameEvidence}), buildBookFinalReviewPrompt(base));
});

test('saved review separates unnumbered covers and printed folios from book positions for both providers', async () => {
  const {resolveBookPageNumber}=await import('../src/lib/book-presentation.js');
  const pages=[{id:'cover',index:1,settings:{pageNumber:false}}, ...Array.from({length:5},(_,i)=>({id:String(i),index:i+2}))];
  const project={pages,settings:{pageNumber:true}};
  for(const gemini of [true,false]) for(const [i,page] of pages.entries()){
    const prompt=buildBookFinalReviewPrompt({page,scenario:'',references:[],gemini,displayPageNumber:resolveBookPageNumber(project,page.id)});
    const {current}=JSON.parse(prompt.split('\n\n').at(-1));
    assert.equal(current.displayPageNumber,i||null);
    assert.equal(current.index,i+1);
    assert.match(prompt,/skipped or repeated/);
    assert.match(prompt,/reversed transfer is a defect/);
    assert.match(prompt,/occlusion or an off-camera actor/);
  }
  pages[1].presentation={pageNumberStart:0};
  assert.equal(resolveBookPageNumber(project,'0'),0);
  assert.equal(resolveBookPageNumber(project,'1'),1);
});
