import test from 'node:test';import assert from 'node:assert/strict';import{buildBookPresentation,buildBookIllustrationPrompt}from'../src/lib/book-presentation.js';import{validateBookPresentation}from'../src/lib/mcp/contract.js';
test('optional authorName validates as page-scoped text with the existing 200-character boundary',()=>{assert.deepEqual(validateBookPresentation({authorName:'FURU'}),{authorName:'FURU'});assert.equal(validateBookPresentation({authorName:'作'.repeat(200)}).authorName.length,200);for(const authorName of[17,'作'.repeat(201),null])assert.throws(()=>validateBookPresentation({authorName}),{code:'INVALID_PRESENTATION'});});
test('cover author credit survives title/watermark toggles and remains separate from application attribution',()=>{for(const showTitle of[true,false])for(const showWatermarks of[true,false]){const prompt=buildBookIllustrationPrompt({direction:'Approved scene',castList:'Original cast',colorMode:'monochrome',showTitle,showWatermarks,pageIndex:1,presentation:{authorName:'FURU',logoText:'Approved title'}});assert.match(prompt,/Cover author credit: print exactly "FURU"/);assert.match(prompt,/lower-right negative space/);assert.match(prompt,/avoid faces, title lettering, necessary actions and dialogue/);assert.match(prompt,/independent of the title\/logo and watermark switches/);assert.equal(prompt.includes('Cover/title lettering:'),showTitle);if(!showWatermarks)assert.match(prompt,/No watermark or application attribution\. Permit only the explicitly specified author credit/);}});
test('author is neither a product default nor implicitly repeated on body pages',()=>{const prompt=buildBookIllustrationPrompt({direction:'Approved scene',castList:'Cast',showTitle:false,showWatermarks:false,presentation:{}});assert.doesNotMatch(prompt,/Cover author credit|FURU/);assert.doesNotMatch(buildBookPresentation({presentation:{authorName:'Custom author'},pageIndex:2,kind:'comic'}),/Custom author|Cover author credit/);assert.match(buildBookPresentation({presentation:{authorName:'Custom author'},pageIndex:1,kind:'comic',showTitle:false}),/"Custom author"/);assert.doesNotMatch(buildBookPresentation({presentation:{authorName:'  '},pageIndex:1}),/Cover author credit/);});
test('first titled comic page sets the byline once beside the title, above panel one',()=>{
  const prompt=buildBookPresentation({presentation:{authorName:'Test Author'},pageIndex:1,kind:'comic',showTitle:true});
  assert.equal(prompt.split('Test Author').length-1,1);
  assert.match(prompt,/title.*above (?:the )?first (?:comic )?panel/i);
  assert.doesNotMatch(prompt,/lower-right negative space/i);
});

test('an author can choose the byline location independently of the title and watermark defaults',()=>{
  const presentation = validateBookPresentation({authorName:'A. Pine',authorPosition:'upper left beside the window'});
  for (const kind of ['illustration','comic']) {
    const prompt = buildBookPresentation({presentation,kind,pageIndex:1,showTitle:true});
    assert.equal(prompt.split('A. Pine').length - 1, 1);
    assert.match(prompt,/upper left beside the window/);
    assert.doesNotMatch(prompt,/lower-right|bottom right/i);
  }
  assert.doesNotMatch(buildBookPresentation({presentation:{authorPosition:'upper left'},kind:'comic',pageIndex:1}), /upper left/);
});
