import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflowSource = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
const assemblerSource = readFileSync(new URL('../src/lib/prompt-assembler.js', import.meta.url), 'utf8');

test('Web and API start from the same approved prompt and preserve reference roles', () => {
  assert.match(
    workflowSource,
    /copiedPrompt = prepareWebCopyPrompt\(finalPrompt\);[\s\S]*?navigator\.clipboard\.writeText\(copiedPrompt\)/,
    'manual Web copy must use the same reference preparation as the API'
  );
  assert.match(
    workflowSource,
    /const\s+editablePrompt\s*=\s*overridePrompt\s*\?\?\s*finalPrompt\s*;/,
    'API generation must start from finalPrompt unless a policy retry supplies an explicit replacement'
  );
  assert.match(
    workflowSource,
    /generateImageCandidate\(\s*currentPrompt,\s*\{\s*readBackgroundStage: previzEnabled \? \(\) => getMangaStageForPrompt\(promptAssemblyRunRef\.stage, generationScenario, editablePrompt\) : null,[\s\S]*?\}\)/,
    'initial API generation must send the edited final prompt'
  );
  assert.match(
    workflowSource,
    /const transportSource = repair\s*\? appendOpenAIReferencePrompt\(stripImageReferenceManifest\(prompt\), referencePlan\)\s*: prompt;\s*const compactPrompt = prepareOpenAIMangaImagePrompt\(transportSource, referencePlan\.imageInputs\);\s*const baseApiPrompt = !repair && qualityMode !== 'single-image' \? applyMonochromeMangaPrintFinish\(compactPrompt\) : compactPrompt;\s*const inkPrompt = finishReferencedColorManga\(baseApiPrompt,images\);[\s\S]*?metadataPrompt = apiPrompt;[\s\S]*?generateImageWithOpenAI\(apiPrompt,/,
    'OpenAI starts with the complete approved text, compacts only at transport, and stores the submitted text'
  );
  assert.match(
    workflowSource,
    /const transportSource = repair \|\| additionalGeminiReferences\.length\s*\? buildGeminiImageApiPrompt\(stripImageReferenceManifest\(prompt\), referencePlan\) : prompt;\s*const baseApiPrompt = !repair && qualityMode !== 'single-image' \? applyMonochromeMangaPrintFinish\(transportSource\) : transportSource;[\s\S]*?metadataPrompt = apiPrompt;[\s\S]*?generateImageWithImagen\(apiPrompt,/,
    'Gemini starts with the complete approved text, applies the same print guidance, and stores the submitted text'
  );
});

test('prompt assembly only branches by Gemini-family vs ChatGPT-family, not Web vs API', () => {
  assert.match(
    assemblerSource,
    /PROMPT_PROVIDER_FAMILIES/,
    'prompt provider families must be explicit constants'
  );
  assert.match(
    assemblerSource,
    /normalizePromptProviderFamily/,
    'prompt assembly must normalize providerFamily before selecting prompt structure'
  );
  assert.match(
    assemblerSource,
    /if\s*\(\s*isChatGPTFamily\s*\)/,
    'provider-family selection should branch on the normalized provider family'
  );
  assert.doesNotMatch(
    assemblerSource,
    /if\s*\(\s*enableChatGPTMode\s*\)/,
    'provider-family selection must not be controlled by the legacy ChatGPT-mode boolean'
  );
  assert.match(
    workflowSource,
    /getCurrentPromptProviderFamily/,
    'workflow must derive a providerFamily from the active engine/API state'
  );
  assert.match(
    workflowSource,
    /providerFamily:\s*effectiveProviderFamily/,
    'workflow must pass the explicit providerFamily into prompt assembly'
  );
  assert.doesNotMatch(
    assemblerSource,
    /\b(?:webPrompt|apiPrompt|promptForWeb|promptForApi|chatGPTWeb|openAIAPI|geminiWeb|geminiAPI)\b/i,
    'do not split prompts into Web-specific and API-specific variants'
  );
  assert.doesNotMatch(
    workflowSource,
    /\b(?:setWebPrompt|setApiPrompt|setPromptForWeb|setPromptForApi)\b/i,
    'workflow must not introduce separately editable Web/API prompt state'
  );
  assert.match(workflowSource, /appendOpenAIWebReferencePrompt\(applyOpenAIImageEngineWatermark\(prompt, openAIImageQuality\)/);
  assert.doesNotMatch(workflowSource, /setFinalPrompt\(\s*apiPrompt\s*\)/);
});
