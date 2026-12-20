import {readDiagnostics} from './lib/diagnostics.js';
import {readMcpDiagnostics} from './lib/mcp/diagnostics.js';
import {preserveMcpRecognitionScenario,assertMcpApplyCommitted,assertMcpRecognitionReady} from './lib/mcp/page-state.js';
import { getBuiltinPanelMediumReference } from './lib/builtin-panel-medium-reference.js';
import React, { useState, useEffect, useRef, useCallback } from 'react';

import {
  CheckCircle2
} from 'lucide-react';
// --- Imports ---
import { getOpenAIApiKey } from './lib/openai';

// --- Refactored Imports (Phase 1-2) ---
import { SYSTEM_VERSION, getPunchlineLabel } from './lib/constants';

// --- Custom Hook (all business logic) ---
import useMangaWorkflow from './hooks/useMangaWorkflow';

// --- UI Components ---
import ApiKeyModal from './components/ApiKeyModal';
import ErrorBoundary from './components/ErrorBoundary';
import Step1Panel from './components/Step1Panel';
import SampleCharacterSheetsButton from './components/SampleCharacterSheetsButton';
import Step2Panel from './components/Step2Panel';
import ModelSelectionPanel from './components/ModelSelectionPanel';
import Step3Panel from './components/Step3Panel';
import ExplanationPanel from './components/ExplanationPanel';
import Step4Panel from './components/Step4Panel';
import { getEffectiveEngine } from './lib/engine-state';
import { hasStep1WorkflowInput, shouldScrollToEmptyStep1, scheduleWorkflowScroll, scrollToWorkflowAction, scrollToWorkflowStep } from './lib/step-navigation.js';
import { isEmergencyStopWorkActive } from './lib/emergency-stop-ui.js';
import { getApiWorkSignal } from './lib/api-work-cancellation.js';
import ControlBar from './components/ControlBar';
import SystemHeader from './components/SystemHeader';
import GenerationPreview from './components/GenerationPreview';
import GenerationHistory from './components/GenerationHistory';
import RelatedAppLink from './components/RelatedAppLink';
import McpAssetGallery from './components/McpAssetGallery.jsx';
import McpControlPanel from './components/McpControlPanel.jsx';
import { assertAppliedMcpPage } from './lib/mcp/contract.js';
import { renderBookInOrder, reviewSavedPages } from './lib/mcp/render-book.js';

function App() {
  const [mcpControlState,setMcpControlState]=useState(null);
  const imageSaveRef = useRef(null);
  const [savingFormat, setSavingFormat] = useState(null);
  const [embedProduction, setEmbedProduction] = useState(true);
  useEffect(() => () => imageSaveRef.current?.abort(), []);
  const [experimentEnabled, setExperimentEnabled] = useState(true);
  // --- All 113 variables from useMangaWorkflow (auto-audited, zero omissions) ---
  const workflow = useMangaWorkflow({experimentalEnabled:experimentEnabled,onAutoPageModeChange:setExperimentEnabled,embedProduction});
  const {
    scenarioModeValid,
    analyzeThought,
    apiKey,
    assemblePrompt,
    assembleThought,
    bg360Analysis,
    bg360CameraWork,
    bg360CroppedPanels,
    bg360Enabled,
    bg360Image,
    castList,
    categories,
    colorMode,
    mosaicCopyrightedCharacters,
    setMosaicCopyrightedCharacters,
    showWatermarks,
    setShowWatermarks,
    watermarkTexts,
    setWatermarkText,
    showTitle,
    setShowTitle,
    showBubblePeriods,
    setShowBubblePeriods,
    setColorMode,
    isColorModeLocked,
    copyPrompt,
    prepareWebCopyPrompt,
    webCopyPartLengths,
    copiedPartIndex,
    isTextSaved,
    currentStep,
    customLocation,
    customOutfit,
    enableChatGPTMode,
    enableOpenAIApi,
    enhanceBackgrounds,
    enhanceBodyLang,
    enhanceCameraWork,
    enhanceDialogue,
    enhanceGag,
    enhanceEffects,
    enhanceExpressions,
    enhanceLog,
    enhanceScenario,
    finalPrompt,
    setFinalPrompt,
    fullAutoStep,
    genLog,
    genLogRef,
    mangaPrevizProgress,
    previzEnabled,
    setPrevizEnabled,
    generateScenarioFromNews,
    generatedImage,
    normalizeDisplayedPage,
    normalizeDisplayedGeminiPage,
    editGeneratedImage,
    preparePanelStyleEditor,
    generatePanelStyleEdit,
    adoptPanelStyleEdit,
    discardPanelStyleEdit,
    generationHistory,
    handleFullAutoToggle,
    fullAutoQueuedStep,
    getManualWorkflowRun,
    runManualStep,
    handleSetKey,
    hardReset,
    imageResultRef,
    images,
    referenceAssets,
    editReferenceItem,
    editCastList,
    castEditorText,
    editBackground,
    imageEditDrafts,
    setImageEditDraft,
    recognitionText,
    setRecognitionText,
    referenceEditorError,
    imageInputBudget,
    imageInputError,
    inputMode,
    is360Analyzing,
    is360CameraWorking,
    isAborting,
    isApiProcessing,
    pendingAutomaticWork,
    stopApiProcessing,
    isAnalyzing,
    isInspectingPanels,
    isAssembling,
    isCastListCopied,
    isCopied,
    isDragging,
    isEndlessMode,
    isEndlessModeRef,
    isEnhancePanelOpen,
    isEnhancing,
    isFallbackUsed,
    isFixPromptCopied,
    isFixingPolicy,
    isFullAutoMode,
    isGeneratingImage,
    isMetaSaved,
    isPolicyCopied,
    isPolicyPanelOpen,
    showPolicyChoice,
    policyAutoRetrying,
    handlePolicyAutoFix,
    handlePolicySwitchToWeb,
    MAX_POLICY_RETRIES,
    isScenarioCopied,
    isSearching,
    mangaTitle,
    manualTopic,
    originalScenario,
    outputRef,
    partialReset,
    policyErrorMsg,
    policyFixLog,
    policyPromptHistory,
    processFiles,
    punchlineType,
    effectivePunchlineType,
    regenerateImage,
    openAIImageQuality,
    openAIImageSize,
    setOpenAIImageSize,
    openAIImageVerificationWarning,
    allowImageQualityRepair,
    setAllowImageQualityRepair,
    stopQualityRetries,
    setOpenAIImageQuality,
    regenerateSafePrompt,
    revertScenario,
    scenario,
    explanation,
    setExplanation,
    explanationNotice,
    scenarioThought,
    analysisModelId,
    scenarioModelId,
    promptModelId,
    repairDecisionModelId,
    selectedEngine,
    setBg360Enabled,
    setCastList,
    setCustomLocation,
    setCustomOutfit,
    setEnableOpenAIApi,
    setEnhanceBackgrounds,
    setEnhanceBodyLang,
    setEnhanceCameraWork,
    setEnhanceDialogue,
    setEnhanceGag,
    setEnhanceEffects,
    setEnhanceExpressions,
    setGeneratedImage,
    setGenerationHistory,
    setImages,
    setInputMode,
    setIsCastListCopied,
    setIsDragging,
    setIsEndlessMode,
    setIsEnhancePanelOpen,
    setIsFixPromptCopied,
    setIsMetaSaved,
    setIsPolicyCopied,
    setIsPolicyPanelOpen,
    setIsScenarioCopied,
    setManualTopic,
    flushManualTopicChanges,
    setPolicyErrorMsg,
    setPunchlineType,
    setScenario,
    setAnalysisModelId,
    setScenarioModelId,
    setPromptModelId,
    setRepairDecisionModelId,
    setShowModal,
    setShowOpenAIKeyModal,
    setTargetDate,
    showModal,
    showOpenAIKeyModal,
    showStatus,
    step1Reset,
    status,
    step2Ref,
    step3Ref,
    styleJson,
    setStyleJson,
    targetDate,
    toggleCategory,
  } = workflow;
  const beginImageSave = format => {
    if (imageSaveRef.current || isAborting || mcpControlState?.claimed) return null;
    if (format !== 'png' && isApiProcessing) return null;
    const controller = new AbortController();
    imageSaveRef.current = controller;
    setSavingFormat(format);
    return controller;
  };
  const finishImageSave = controller => {
    if (imageSaveRef.current !== controller) return;
    imageSaveRef.current = null;
    setSavingFormat(null);
  };
  const stopActiveWork = () => {
    const activeSave = imageSaveRef.current;
    activeSave?.abort();
    if (!activeSave || isApiProcessing) stopApiProcessing();
  };
  const isOpenAIRoute = getEffectiveEngine(selectedEngine, enableOpenAIApi) === 'openai';
  const executeMcpOperation = async (job, context) => {
    if (imageSaveRef.current && job.operation !== 'read_state') {
      throw Object.assign(new Error('画像を保存中です。保存が終わるまでお待ちください。'), {code: 'APP_BUSY'});
    }
    const operationStartedAt=Date.now();
    context.throwIfCancelled?.();
    if(isApiProcessing&&job.operation!=='read_state')throw Object.assign(new Error('Wait for the current manual/application API operation to finish.'),{code:'APP_BUSY'});
    if (job.operation === 'review_saved_book_page') return workflow.reviewMcpBookPage(job, job.previousPage);
    context.reportProgress?.({operation:job.operation,pageIndex:job.project.pages.find(page=>page.id===job.pageId)?.index});
    if (job.operation === 'render_book' || job.operation === 'review_saved_pages') {
      const run = job.operation === 'render_book' ? renderBookInOrder : reviewSavedPages;
      return run({ job, context, reviewPage: (loaded, previousPage) =>
        context.invoke({ ...job, ...loaded, operation: 'review_saved_book_page', previousPage }) });
    }
    if (job.operation === 'plan_story') return { result: await workflow.runMcpPlan(job.project, job.input) };
    if (job.operation === 'read_state') return { result: { state: workflow.captureMcpState(), recovery: job.input?.recoverJobId?workflow.readMcpRecovery(job.input.recoverJobId):null, ...(job.input?.includeDiagnostics===true?{diagnostics:await readMcpDiagnostics(readDiagnostics)}:{}) } };
    if (job.operation === 'generate_assets') return {result:await workflow.generateMcpAssets(job.project,{...job.input,onAsset:asset=>context.checkpointAssets([asset])})};
    if (job.operation === 'apply_page') {
      const result = workflow.applyMcpPage(job);
      await workflow.waitForMcpCommit({throwIfCancelled:context.throwIfCancelled});
      return { result, snapshot: assertMcpApplyCommitted(result,workflow.captureMcpState(),job.projectId,job.pageId) };
    }
    const finish = async result => {
      await workflow.waitForMcpCommit({throwIfCancelled:context.throwIfCancelled});
      const snapshot=workflow.captureMcpState();
      if(result!==false&&result!=null)workflow.markMcpCompletion(job,{completed:true,value:result});
      const failureDiagnostics=result===false||result==null?await readMcpDiagnostics(readDiagnostics,{since:operationStartedAt}):null;
      const failure=failureDiagnostics?.events?.findLast(event=>event.severity==='error');
      return {success:result!==false&&result!=null,result:{completed:result!==false&&result!=null,value:result},snapshot,
        ...(result===false||result==null?{error:{code:'WORKFLOW_ACTION_FAILED',message:'The application operation did not complete. Retained state was checkpointed; no automatic retry was made.', ...(failure?.failureContext?{failureContext:failure.failureContext}:{}), ...(failure?{diagnosticEventId:failure.id,diagnosticRunId:failure.runId,diagnosticErrorCode:failure.errorCode}:{})}}:{})};
    };
    if(!['recognition'].includes(job.operation))assertAppliedMcpPage(job,workflow.captureMcpState());
    if(['scenario','enhance','prompt','image','image_edit'].includes(job.operation))assertMcpRecognitionReady(workflow.captureMcpState());
    if (job.operation === 'prompt') return finish(workflow.bookPageContext?.kind==='illustration'?workflow.assembleMcpCover():await assemblePrompt());
    if (job.operation === 'scenario') return finish(await generateScenarioFromNews());
    if (job.operation === 'enhance') return finish(await enhanceScenario());
    if (job.operation === 'image') return finish(await workflow.runMcpImage(context.savePage));
    if (job.operation === 'image_edit') return finish(await workflow.runMcpImage(context.savePage,{instruction:job.input.instruction}));
    if(job.operation==='edit_state')return finish(await workflow.editMcpState(job.input,{savePage:context.savePage}));
    if (job.operation === 'recognition') {
      if(!job._recognitionApplied){
        await context.invoke({...job,operation:'apply_page'});
        return context.invoke({...job,_recognitionApplied:true});
      }
      if(!job._recognitionPrepared) {
        const recognitionSource=workflow.captureMcpState();
        workflow.prepareMcpRecognition(job.project);
        await workflow.waitForMcpCommit({throwIfCancelled:context.throwIfCancelled});
        return context.invoke({...job,_recognitionPrepared:true,_recognitionSource:recognitionSource});
      }
      const files=job.assets.map(asset=>{
        const [header,base64]=asset.dataUrl.split(','),bytes=Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
        const type=header.match(/^data:([^;]+)/)[1];
        return new File([bytes],`${asset.slotId}.${type==='image/png'?'png':type==='image/jpeg'?'jpg':'webp'}`,{type});
      });
      const completed=await processFiles(files);
      const output=await finish(completed);
      preserveMcpRecognitionScenario(output.snapshot,job._recognitionSource,job.project,job.pageId);
      if(output.success) {
        const state=output.snapshot;
        if(job.recognitionReset)output.result.recognitionReset=job.recognitionReset;
        output.result.recognition={images:state.images,referenceAssets:state.referenceAssets,castList:state.castList};
        // Recognition invalidates derived page output. Restore the approved script explicitly,
        // then let the next apply_page combine this common recognition with that script.
      }
      return output;
    }
    throw Object.assign(new Error('This operation is not yet available in the connected application.'), { code: 'OPERATION_UNAVAILABLE' });
  };
  const nativePageModeEnabled = isOpenAIRoute ? experimentEnabled : workflow.geminiNativePageMode;
  const isApiModalOpen = showModal || showOpenAIKeyModal;
  const isMainLocked = !apiKey || isApiModalOpen;
  const step1HasInput = hasStep1WorkflowInput({ images, referenceAssets, castEditorText, castList, recognitionText, bg360Image, styleJson });
  const workflowScrollBusy = isAnalyzing || is360Analyzing || isSearching || isAssembling || isEnhancing
    || is360CameraWorking || isGeneratingImage || isFixingPolicy || isAborting;
  const emptyStep1ScrollBusy = workflowScrollBusy || isFullAutoMode || isEndlessMode;
  const emergencyStopActive = isEmergencyStopWorkActive({ isAnalyzing, isInspectingPanels, is360Analyzing, isSearching, isEnhancing,
    isAssembling, isGeneratingImage, isFixingPolicy, is360CameraWorking, policyAutoRetrying, isAborting,
    pendingAutomaticWork }, getApiWorkSignal());
  const nextActionReady = currentStep === 2 || (currentStep === 3 && scenarioModeValid && !isColorModeLocked)
    || (currentStep === 4 && Boolean(finalPrompt?.trim()));
  const enhancementViewOpen = !isFullAutoMode && isEnhancePanelOpen && scenario.length > 20;
  // Logs are cleared with a new scenario/reset and retained for every settled outcome.
  // Busy wins during retry; opening a completed run must not conceal its next action.
  const enhancementFocusActive = enhancementViewOpen && (isEnhancing || !enhanceLog);

  useEffect(() => {
    if (isFullAutoMode) setIsEnhancePanelOpen(false);
  }, [isFullAutoMode, isEnhancePanelOpen, setIsEnhancePanelOpen]);

  const [fixedHeaderHeight, setFixedHeaderHeight] = useState(70);
  const measuredHeaderHeightRef = useRef(fixedHeaderHeight);
  const [autoSaveCheckStatus, setAutoSaveCheckStatus] = useState('pending');
  const autoSaveVerified = autoSaveCheckStatus === 'passed';
  const [fixedHeaderElement, setFixedHeaderElement] = useState(null);
  const captureFixedHeader = useCallback(element => {
    setFixedHeaderElement(element);
  }, []);
  const [diagnosticHost, setDiagnosticHost] = useState(null);
  const [step1ResetScrollEpoch, requestStep1ResetScroll] = useState(0);
  const previousStep1ViewRef = useRef(null);
  const step2ActionRef = useRef(null);
  const step3ActionRef = useRef(null);
  const step4ActionRef = useRef(null);
  const step1ProgressRef = useRef(null);
  const step2ProgressRef = useRef(null);
  const scenarioEnhanceToggleRef = useRef(null);
  const scenarioEnhanceActionRef = useRef(null);
  const scenarioEnhanceProgressRef = useRef(null);
  const [requestedStepNavigation, setRequestedStepNavigation] = useState(null);
  const previousEnhancementViewOpenRef = useRef(enhancementViewOpen);
  const handleStep1Reset = () => {
    step1Reset();
    requestStep1ResetScroll(epoch => epoch + 1);
  };

  useEffect(() => {
    if (!fixedHeaderElement) return;
    const measure = () => {
      // HMR can replace the element without changing the workflow state.
      // Ignore a detached old bar's zero-height notification and bind the new node.
      if (!fixedHeaderElement.isConnected) return;
      const height = fixedHeaderElement.getBoundingClientRect().height;
      if (Number.isFinite(height) && height > 0) {
        measuredHeaderHeightRef.current = Math.ceil(height);
        setFixedHeaderHeight(measuredHeaderHeightRef.current);
      }
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(fixedHeaderElement);
    return () => {
      resizeObserver.disconnect();
    };
  }, [fixedHeaderElement]);

  useEffect(() => {
    const next = { step: currentStep, empty: !step1HasInput, unlocked: !isMainLocked, busy: emptyStep1ScrollBusy, intent: step1ResetScrollEpoch };
    const shouldScroll = shouldScrollToEmptyStep1(previousStep1ViewRef.current, next);
    previousStep1ViewRef.current = next;
    if (!shouldScroll) return;
    return scheduleWorkflowScroll(() => scrollToWorkflowStep(1, { currentStep, browserWindow: window }), window);
  }, [currentStep, step1HasInput, isMainLocked, emptyStep1ScrollBusy, step1ResetScrollEpoch]);

  useEffect(() => {
    if (isAnalyzing) {
      return scheduleWorkflowScroll(() => {
        step1ProgressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, window);
    }
    if (isSearching) {
      return scheduleWorkflowScroll(() => {
        step2ProgressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, window);
    }
  }, [isAnalyzing, isSearching]);

  useEffect(() => {
    if (!isGeneratingImage) return;
    const frame = requestAnimationFrame(() => {
      imageResultRef.current?.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [isGeneratingImage, imageResultRef]);

  useEffect(() => {
    const wasEnhancementOpen = previousEnhancementViewOpenRef.current;
    previousEnhancementViewOpenRef.current = enhancementViewOpen;
    // An intentional reopen is for editing enhancement controls, not a new STEP arrival.
    if (!wasEnhancementOpen && enhancementViewOpen && !enhancementFocusActive) return;
    if (currentStep < 2 || !nextActionReady || isMainLocked || workflowScrollBusy || enhancementFocusActive) return;
    const activeActionRef = currentStep === 2
      ? step2ActionRef
      : currentStep === 3
        ? step3ActionRef
        : currentStep === 4
          ? step4ActionRef
          : null;

    return scheduleWorkflowScroll(() => {
      scrollToWorkflowAction(activeActionRef?.current, { browserWindow: window, headerOffset: measuredHeaderHeightRef.current });
    }, window);
  }, [currentStep, nextActionReady, isMainLocked, workflowScrollBusy, enhancementFocusActive, enhancementViewOpen]);

  useEffect(() => {
    if (!enhancementFocusActive || isMainLocked) return;
    return scheduleWorkflowScroll(() => scrollToWorkflowAction(scenarioEnhanceActionRef.current,
      { browserWindow: window, headerOffset: measuredHeaderHeightRef.current }), window);
  }, [enhancementFocusActive, isMainLocked]);

  useEffect(() => {
    if (!enhancementFocusActive || !isEnhancing || isMainLocked) return;
    return scheduleWorkflowScroll(() => scrollToWorkflowAction(scenarioEnhanceProgressRef.current,
      { browserWindow: window, headerOffset: measuredHeaderHeightRef.current }), window);
  }, [enhancementFocusActive, isEnhancing, isMainLocked]);

  const apiKeyForUnlockedUi = isMainLocked ? "" : apiKey;
  const isStepNavigationDisabled = isMainLocked || isApiProcessing || isAborting || isFullAutoMode;
  const handleNavigateToStep = step => {
    if (isStepNavigationDisabled || !Number.isInteger(step) || step < 1 || step > 4 || step > currentStep) return false;
    if (step >= 3 && enhancementFocusActive) {
      setIsEnhancePanelOpen(false);
      setRequestedStepNavigation(step);
      return true;
    }
    return scrollToWorkflowStep(step, {
    currentStep, disabled: isStepNavigationDisabled, browserWindow: window,
    headerOffset: fixedHeaderHeight,
    targets: { 2: step2Ref.current, 3: step3Ref.current, 4: outputRef.current },
    });
  };

  useEffect(() => {
    if (requestedStepNavigation === null || enhancementFocusActive) return;
    return scheduleWorkflowScroll(() => {
      scrollToWorkflowStep(requestedStepNavigation, {
        currentStep, disabled: isStepNavigationDisabled, browserWindow: window,
        headerOffset: fixedHeaderHeight,
        targets: { 2: step2Ref.current, 3: step3Ref.current, 4: outputRef.current },
      });
      setRequestedStepNavigation(null);
    }, window);
  }, [requestedStepNavigation, enhancementFocusActive, currentStep, isStepNavigationDisabled, fixedHeaderHeight, step2Ref, step3Ref, outputRef]);

  return (
    <div inert={savingFormat ? true : undefined} className="app-shell min-h-screen bg-[#0a0c10] text-slate-100 font-sans selection:bg-blue-500/30">
      <ApiKeyModal isOpen={showModal} onSave={handleSetKey} provider="google" />
      <ApiKeyModal 
        isOpen={showOpenAIKeyModal} 
        onSave={handleSetKey}
        onClose={() => {
          setShowOpenAIKeyModal(false);
          if (!getOpenAIApiKey()) {
            setEnableOpenAIApi(false); // 取消時はチェックを外す
          }
        }} 
        provider="openai" 
      />
      <div ref={captureFixedHeader} className="app-fixed-header" data-page-ready={Boolean(generatedImage) || undefined}
        data-gemini-connected={(!isOpenAIRoute && Boolean(apiKeyForUnlockedUi)) || undefined}>
        <div className="app-header-content">
      <ControlBar
        embedded
        diagnosticHost={diagnosticHost}
        connectionDialogOpen={showModal || showOpenAIKeyModal}
        analysisModelId={analysisModelId}
        scenarioModelId={scenarioModelId}
        promptModelId={promptModelId}
        onNavigateToStep={handleNavigateToStep}
        currentStep={currentStep}
        activeStep={isAnalyzing || is360Analyzing ? 1 : isSearching || isEnhancing ? 2
          : isAssembling || is360CameraWorking || isFixingPolicy ? 3 : isGeneratingImage || isInspectingPanels ? 4 : 0}
        imagePhase={isInspectingPanels ? 'コマ解析中' : genLog.some(log => /\[QUALITY QA\]|\[候補比較\]/.test(String(log))) ? '検査中' : '生成中'}
        apiKey={apiKeyForUnlockedUi}
        isEndlessMode={isEndlessMode}
        setIsEndlessMode={setIsEndlessMode}
        isEndlessModeRef={isEndlessModeRef}
        isAborting={isAborting}
        isApiProcessing={isApiProcessing||Boolean(mcpControlState?.claimed)}
        operationLocked={Boolean(mcpControlState?.claimed)}
        savingFormat={savingFormat}
        emergencyStopActive={Boolean(savingFormat) || emergencyStopActive}
        onStopApiProcessing={stopActiveWork}
        handleFullAutoToggle={handleFullAutoToggle}
            fullAutoQueuedStep={fullAutoQueuedStep}
            getManualWorkflowRun={getManualWorkflowRun}
        isFullAutoMode={isFullAutoMode}
        autoSaveVerified={autoSaveVerified}
        onAutoSaveVerified={() => setAutoSaveCheckStatus('passed')}
        showStatus={showStatus}
      />
        <div className="system-header-with-diagnostics"><SystemHeader
          SYSTEM_VERSION={SYSTEM_VERSION}
          apiKey={apiKeyForUnlockedUi}
          selectedEngine={selectedEngine}
          enableOpenAIApi={enableOpenAIApi}
          partialReset={()=>mcpControlState?.claimed?showStatus('MCP接続を解除してからリセットしてください。'):partialReset()}
          step1Reset={()=>mcpControlState?.claimed?showStatus('MCP接続を解除してからリセットしてください。'):handleStep1Reset()}
          hardReset={()=>mcpControlState?.claimed?showStatus('MCP接続を解除してからリセットしてください。'):hardReset()}
        />
        <div ref={setDiagnosticHost} className="diagnostic-slot" />
        </div>
        </div>
      </div>
      
        
         {/* 背景装飾 */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-900/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-900/10 blur-[120px] rounded-full" />
      </div>

      <div 
        style={{ paddingTop: `${fixedHeaderHeight}px` }}
        className="relative z-10 max-w-5xl mx-auto px-4 pb-4 space-y-8 md:px-10 md:pb-10"
      >
        <AutoSaveSettingsButton autoSaveVerified={autoSaveVerified} onVerified={() => setAutoSaveCheckStatus('passed')} />
        <McpControlPanel manualSaveActive={Boolean(savingFormat)} execute={executeMcpOperation} cancel={stopApiProcessing} capture={workflow.captureMcpUiBackup} restore={workflow.restoreMcpState} onConnectionChange={setMcpControlState} operations={['read_state', 'apply_page', 'plan_story','generate_assets','recognition','scenario','enhance','prompt','image','image_edit','render_book','review_saved_pages','edit_state']} />
        {mcpControlState?.claimed&&<p className="mcp-manual-lock-notice" role="status">AI操作中・手動操作は停止中（スクロールと結果の確認はできます）</p>}
        {mcpControlState?.claimed&&<McpAssetGallery assets={workflow.mcpGeneratedAssets} />}
        <main inert={mcpControlState?.claimed||undefined} className={mcpControlState?.claimed?'mcp-manual-locked':''} style={{ filter: isMainLocked ? 'blur(10px)' : 'none', pointerEvents: isMainLocked ? 'none' : 'auto', transition: 'filter 0.5s ease' }}>
          <fieldset disabled={isInspectingPanels || Boolean(savingFormat)} className="space-y-8" style={{ minWidth: 0, margin: 0, padding: 0, border: 0 }}>
          {getEffectiveEngine(selectedEngine, enableOpenAIApi) === 'openai' && (
            <ModelSelectionPanel
              analysisModelId={analysisModelId} setAnalysisModelId={setAnalysisModelId}
              scenarioModelId={scenarioModelId} setScenarioModelId={setScenarioModelId}
              promptModelId={promptModelId} setPromptModelId={setPromptModelId}
              repairDecisionModelId={repairDecisionModelId} setRepairDecisionModelId={setRepairDecisionModelId}
              disabled={isApiProcessing}
            />
          )}
          {!mcpControlState?.claimed&&<aside className="workflow-edit-notice"><strong>✎ 白い入力欄は、生成後も編集できます</strong><p>人物情報・台本・描画指示に手を入れてから次のSTEPへ進めます。自動処理を使う場合は「緊急停止」で止めてから編集してください。</p></aside>}
          <div  className="grid grid-cols-1 md:grid-cols-2 gap-8">

            <SampleCharacterSheetsButton processFiles={processFiles} disabled={workflowScrollBusy || policyAutoRetrying || pendingAutomaticWork} />

            {/* 01: キャラクター入力 (Dynamic Style) */}
            <Step1Panel
              setShowModal={setShowModal}
              isDragging={isDragging}
              setIsDragging={setIsDragging}
              apiKey={apiKeyForUnlockedUi}
              processFiles={isInspectingPanels ? () => showStatus('コマ解析が終わってから素材を追加してください。') : processFiles}
              imageInputBudget={imageInputBudget}
              imageInputError={imageInputError}
              currentStep={currentStep}
              isAnalyzing={isAnalyzing}
              analysisProgressRef={step1ProgressRef}
              images={images}
              referenceAssets={referenceAssets}
              editReferenceItem={editReferenceItem}
              castList={castList}
              editCastList={editCastList}
              castEditorText={castEditorText}
              bg360Analysis={bg360Analysis}
              editBackground={editBackground}
              showStatus={showStatus}
              recognitionText={recognitionText}
              setRecognitionText={setRecognitionText}
              referenceEditorError={referenceEditorError}
              setImages={setImages}
              bg360Image={bg360Image}
              bg360Enabled={bg360Enabled}
              analyzeThought={analyzeThought}
              isCastListCopied={isCastListCopied}
              setIsCastListCopied={setIsCastListCopied}
              styleJson={styleJson}
              setStyleJson={setStyleJson}
            />


            {/* 02: シナリオ設定 (Static Layout) */}
            <div hidden={isAnalyzing}><Step2Panel
              bookPanelCount={workflow.bookPageContext?.scenarioMode?.match(/book-page-(\d)/)?.[1]}
              bookPageKind={workflow.bookPageContext?.kind}
              experimentEnabled={nativePageModeEnabled}
              fullAutoPanelCount={workflow.fullAutoPanelCount}
              onFullAutoPanelCountChange={workflow.setFullAutoPanelCount}
              isFullAutoPanelCountLocked={isApiProcessing || isFullAutoMode || isAborting || Boolean(mcpControlState?.claimed)}
              mosaicCopyrightedCharacters={mosaicCopyrightedCharacters}
              setMosaicCopyrightedCharacters={setMosaicCopyrightedCharacters}
              isRenderOptionsLocked={isColorModeLocked}
              step2Ref={step2Ref}
              currentStep={currentStep}
              isAnalyzing={isAnalyzing}
              selectedEngine={selectedEngine}
              enableOpenAIApi={enableOpenAIApi}
              inputMode={inputMode}
              setInputMode={setInputMode}
              targetDate={targetDate}
              setTargetDate={setTargetDate}
              categories={categories}
              toggleCategory={toggleCategory}
              manualTopic={manualTopic}
              setManualTopic={setManualTopic}
              flushManualTopicChanges={flushManualTopicChanges}
              bg360Image={bg360Image}
              bg360Enabled={bg360Enabled}
              setBg360Enabled={setBg360Enabled}
              bg360Analysis={bg360Analysis}
              is360Analyzing={is360Analyzing}
              customLocation={customLocation}
              setCustomLocation={setCustomLocation}
              customOutfit={customOutfit}
              setCustomOutfit={setCustomOutfit}
              punchlineType={punchlineType}
              effectivePunchlineType={effectivePunchlineType}
              setPunchlineType={setPunchlineType}
              isSearching={isSearching}
              scenarioActionRef={step2ActionRef}
              scenarioProgressRef={step2ProgressRef}
              scenarioEnhanceToggleRef={scenarioEnhanceToggleRef}
              scenarioEnhanceActionRef={scenarioEnhanceActionRef}
              scenarioEnhanceProgressRef={scenarioEnhanceProgressRef}
              enhancementControlsDisabled={isApiProcessing || isFullAutoMode || isAborting}
              generateScenarioFromNews={() => runManualStep(2, generateScenarioFromNews)}
              scenarioThought={scenarioThought}
              scenario={scenario}
              setScenario={setScenario}
              isScenarioCopied={isScenarioCopied}
              setIsScenarioCopied={setIsScenarioCopied}
              originalScenario={originalScenario}
              isEnhancePanelOpen={isEnhancePanelOpen}
              setIsEnhancePanelOpen={setIsEnhancePanelOpen}
              enhanceExpressions={enhanceExpressions}
              setEnhanceExpressions={setEnhanceExpressions}
              enhanceBodyLang={enhanceBodyLang}
              setEnhanceBodyLang={setEnhanceBodyLang}
              enhanceEffects={enhanceEffects}
              setEnhanceEffects={setEnhanceEffects}
              enhanceBackgrounds={enhanceBackgrounds}
              setEnhanceBackgrounds={setEnhanceBackgrounds}
              enhanceCameraWork={enhanceCameraWork}
              setEnhanceCameraWork={setEnhanceCameraWork}
              enhanceDialogue={enhanceDialogue}
              setEnhanceDialogue={setEnhanceDialogue}
              enhanceGag={enhanceGag}
              setEnhanceGag={setEnhanceGag}
              isEnhancing={isEnhancing}
              enhanceScenario={() => runManualStep(2, enhanceScenario)}
              revertScenario={revertScenario}
              enhanceLog={enhanceLog}
              showStatus={showStatus}
              styleJson={styleJson}
            /></div>
          </div>

          {!isAnalyzing && !isSearching && !enhancementFocusActive && currentStep >= 3 && (
            <>
              <GenerationPreview
                scenario={scenario}
                bg360Image={bg360Image}
                bg360Analysis={bg360Analysis}
                bg360Enabled={bg360Enabled}
                customLocation={customLocation}
                customOutfit={customOutfit}
                punchlineType={punchlineType}
                getPunchlineLabel={getPunchlineLabel}
              />
            </>
          )}
          {!isAnalyzing && !isSearching && !enhancementFocusActive && currentStep >= 3 && <ExplanationPanel value={explanation} onChange={setExplanation} notice={explanationNotice} busy={isSearching} />}
          {!isAnalyzing && !isSearching && !enhancementFocusActive && currentStep >= 3 && (
              <div ref={step3Ref} className="flex flex-col gap-4">

                {/* 03: プロンプト生成 - Tailwind p-8等がJITで無視されるためインラインスタイルで適用 */}
                <Step3Panel
                  bookPanelCount={workflow.bookPageContext?.scenarioMode?.match(/book-page-(\d)/)?.[1]}
                  bookPageKind={workflow.bookPageContext?.kind}
                  showTitle={showTitle}
                  setShowTitle={setShowTitle}
                  showWatermarks={showWatermarks}
                  setShowWatermarks={setShowWatermarks}
                  showBubblePeriods={showBubblePeriods}
                  setShowBubblePeriods={setShowBubblePeriods}
                  watermarkTexts={watermarkTexts}
                  setWatermarkText={setWatermarkText}
                  colorMode={colorMode}
                  setColorMode={setColorMode}
                  isColorModeLocked={isColorModeLocked}
                  currentStep={currentStep}
                  isSearching={isSearching}
                  isAnalyzing={isAnalyzing}
                  isEnhancing={isEnhancing}
                  is360CameraWorking={is360CameraWorking}
                  experimentEnabled={nativePageModeEnabled}
                  scenarioModeValid={scenarioModeValid}
                  assemblePrompt={() => runManualStep(3, workflow.bookPageContext?.kind === 'illustration' ? workflow.assembleMcpCover : assemblePrompt)}
                  assembleThought={assembleThought}
                  isAssembling={isAssembling}
                  promptActionRef={step3ActionRef}
                />
              </div>
          )}


          {/* 出力結果 */}
          {!enhancementFocusActive && Boolean(finalPrompt?.trim() || generatedImage) && (<div>
          {!isAnalyzing && !isSearching && !isAssembling && Boolean(finalPrompt?.trim() || generatedImage) && (<Step4Panel
              reviewImageConcern={workflow.reviewImageConcern}
              savingFormat={savingFormat}
              embedProduction={embedProduction}
              setEmbedProduction={setEmbedProduction}
              beginImageSave={beginImageSave}
              finishImageSave={finishImageSave}
              onNavigateToStep={handleNavigateToStep}
              isStepNavigationDisabled={isStepNavigationDisabled}
              experimentalEnabled={nativePageModeEnabled}
              geminiImageOptions={workflow.geminiImageOptions}
              changeGeminiImageOption={workflow.changeGeminiImageOption}
              fixedHeaderHeight={fixedHeaderHeight}
              retryImageReview={workflow.retryImageReview}
              getGeminiReferenceItems={workflow.getGeminiReferenceItems}
              referenceAssets={referenceAssets}
              imageEditDrafts={imageEditDrafts}
              setImageEditDraft={setImageEditDraft}
              outputRef={outputRef}
              currentStep={currentStep}
              isSearching={isSearching}
              isAnalyzing={isAnalyzing}
              isEnhancing={isEnhancing}
              finalPrompt={finalPrompt}
              setFinalPrompt={setFinalPrompt}
              copyPrompt={copyPrompt}
              prepareWebCopyPrompt={prepareWebCopyPrompt}
              mediumReference={getBuiltinPanelMediumReference({scenario,colorMode,styleJson,punchlineType})}
              webCopyPartLengths={webCopyPartLengths}
              copiedPartIndex={copiedPartIndex}
              isTextSaved={isTextSaved}
              enableChatGPTMode={enableChatGPTMode}
              selectedEngine={selectedEngine}
              bg360Image={bg360Image}
              bg360Analysis={bg360Analysis}
              bg360Enabled={bg360Enabled}
              bg360CameraWork={bg360CameraWork}
              bg360CroppedPanels={bg360CroppedPanels}
              isCopied={isCopied}
              isMetaSaved={isMetaSaved}
              setIsMetaSaved={setIsMetaSaved}
              castList={castList}
              scenario={scenario}
              punchlineType={effectivePunchlineType}
              colorMode={colorMode}
              enhanceExpressions={enhanceExpressions}
              enhanceBodyLang={enhanceBodyLang}
              enhanceEffects={enhanceEffects}
              enhanceBackgrounds={enhanceBackgrounds}
              enhanceCameraWork={enhanceCameraWork}
              enhanceDialogue={enhanceDialogue}
              enhanceGag={enhanceGag}
              SYSTEM_VERSION={SYSTEM_VERSION}
              isAssembling={isAssembling}
               regenerateImage={() => runManualStep(4, regenerateImage)}
              openAIImageQuality={openAIImageQuality}
              openAIImageSize={openAIImageSize}
              setOpenAIImageSize={setOpenAIImageSize}
              openAIImageVerificationWarning={openAIImageVerificationWarning}
              stopQualityRetries={stopQualityRetries}
              allowImageQualityRepair={allowImageQualityRepair}
              setAllowImageQualityRepair={setAllowImageQualityRepair}
              setOpenAIImageQuality={setOpenAIImageQuality}
              isGeneratingImage={isGeneratingImage}
              imageActionRef={step4ActionRef}
              isFixPromptCopied={isFixPromptCopied}
              setIsFixPromptCopied={setIsFixPromptCopied}
              isPolicyPanelOpen={isPolicyPanelOpen}
              setIsPolicyPanelOpen={setIsPolicyPanelOpen}
              isPolicyCopied={isPolicyCopied}
              setIsPolicyCopied={setIsPolicyCopied}
              policyErrorMsg={policyErrorMsg}
              setPolicyErrorMsg={setPolicyErrorMsg}
              regenerateSafePrompt={regenerateSafePrompt}
              isFixingPolicy={isFixingPolicy}
              policyFixLog={policyFixLog}
              policyPromptHistory={policyPromptHistory}
              genLogRef={genLogRef}
              genLog={genLog}
              mangaPrevizProgress={mangaPrevizProgress}
              previzEnabled={previzEnabled}
              setPrevizEnabled={setPrevizEnabled}
              imageResultRef={imageResultRef}
              generatedImage={generatedImage}
              images={images}
              normalizeDisplayedPage={normalizeDisplayedPage}
              normalizeDisplayedGeminiPage={normalizeDisplayedGeminiPage}
              editGeneratedImage={editGeneratedImage}
              preparePanelStyleEditor={preparePanelStyleEditor}
              generatePanelStyleEdit={generatePanelStyleEdit}
              adoptPanelStyleEdit={adoptPanelStyleEdit}
              discardPanelStyleEdit={discardPanelStyleEdit}
              isFullAutoMode={isFullAutoMode}
              fullAutoStep={fullAutoStep}
              mangaTitle={mangaTitle}
              isFallbackUsed={isFallbackUsed}
              enableOpenAIApi={enableOpenAIApi}
              setGeneratedImage={setGeneratedImage}
              generationHistory={generationHistory}
              setGenerationHistory={setGenerationHistory}
              showPolicyChoice={showPolicyChoice}
              policyAutoRetrying={policyAutoRetrying}
              handlePolicyAutoFix={handlePolicyAutoFix}
              handlePolicySwitchToWeb={handlePolicySwitchToWeb}
              MAX_POLICY_RETRIES={MAX_POLICY_RETRIES}
            historyPanel={<GenerationHistory
              generationHistory={generationHistory}
              setGenerationHistory={setGenerationHistory}
              generatedImage={generatedImage}
              setGeneratedImage={setGeneratedImage}
              isSearching={isSearching}
              isAssembling={isAssembling}
              isGeneratingImage={isGeneratingImage}
              isEnhancing={isEnhancing}
              isFullAutoMode={isFullAutoMode}
              fullAutoStep={fullAutoStep}
            />}
            />)}


          
          </div>)}
          </fieldset>
          <div className="mt-6">
            <RelatedAppLink app="nazori" />
          </div>
        </main>

        {!isAnalyzing && !isSearching && !isAssembling && <footer className="text-center text-slate-500 text-[9px] font-bold tracking-[0.3em] uppercase py-10 px-4">
          &copy; 2026 FURU <span className="mx-2 sm:mx-4">|</span> SUPER FURU AI 4-KOMA SYSTEM
        </footer>}
      </div >

      {/* 通知 (日本語) */}
      {
        status && (
          <div className="fixed bottom-10 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur-md text-black px-8 py-4 rounded-[2rem] text-xs font-bold flex items-center gap-3 shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-[100] border border-white/20 animate-in fade-in slide-in-from-bottom-10">
            <CheckCircle2 size={18} className="text-green-600" /> {status}
          </div>
        )
      }

      {/* (OpenAI API Key Modal was unified with standard ApiKeyModal) */}

      <style dangerouslySetInnerHTML={{
        __html: `
          .custom-scrollbar::-webkit-scrollbar { width: 4px; }
          .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
          .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(59, 130, 246, 0.2); border-radius: 10px; }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(59, 130, 246, 0.4); }
    `}} />
    </div >
  );
}

export default function AppWrapper() {
  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
import { AutoSaveSettingsButton } from './components/AutoSaveGuide';
