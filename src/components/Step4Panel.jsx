import './MangaDrawingControls.css';
import MusePromptCopy from './MusePromptCopy.jsx';
import React from 'react';
import { displayableHistoryImage, isRejectedGeneration } from '../lib/generation-history.js';
import { GEMINI_A4_LAYOUT_VERSION, inspectImageDimensions } from '../lib/manga-page-layout.js';
import { buildRenderOptionsContract, readRenderOptions, readFooterLettering, DEFAULT_LEFT_WATERMARK, NO_PAGE_TITLE, MANGA_BACKGROUND_MODES, readMangaBackgroundMode, setMangaBackgroundMode } from '../lib/render-options.js';
import { INK_FINISHES, readInkFinish, setInkFinish } from '../lib/ink-finish.js';
import { assertImagePromptBudget, normalizeImagePromptForMultipart } from '../lib/image-prompt-budget.js';
import {
  Copy,
  Globe,
  Loader2,
  CheckCircle2,
  Download,
  ImageIcon,
  ChevronDown,
  AlertTriangle,
  Trash2,
  Check,
  BrainCircuit,
  Wand2,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import Panorama360Viewer from './Panorama360Viewer';
import ImageEditForm, { ImageEditSection } from './ImageEditForm';
import PanelStyleEditForm from './PanelStyleEditForm';
import PanelFolders from './PanelFolders.jsx';
import LayeredSvgSaveButton from './LayeredSvgSaveButton';
import PrintExport, {CurrentPaper} from './PrintExport';
import { hasConfiguredPrevizDirectory, createGeneratedImageNames, prepareGeneratedImageSave, saveImageToChosenLocation, saveImageWithPreviz, shouldPreparePrintHalftone } from '../lib/generated-image-save.js';
import { selectMangaPrevizExport } from '../lib/manga-previz-export.js';
import { preparePrintHalftone } from '../lib/save-print-halftone.js';
import { fitPrintHalftone, PRINT_HALFTONE_HEIGHT, PRINT_HALFTONE_WIDTH } from '../lib/manga-print-halftone.js';
import { getReferenceAsset, getReferenceMetadataRole } from '../lib/reference-assets.js';
import { GEMINI_A4_RELAYOUT_PROMPT, GEMINI_2K_REFINEMENT_PROMPT } from '../lib/gemini-image-edit';
import { getEffectiveEngine } from '../lib/engine-state';
import handDrawnSingleImagePrompt from '../assets/chatgpt-handdrawn-single-image.txt?raw';
import { buildSingleImageEmotionalPrompt } from '../lib/single-image-prompt';
import { MINIMAX_H3_COMFYUI_PROMPT } from '../lib/minimax-h3-prompt';
import { SYSTEM_VERSION } from '../lib/constants';
import { applyOpenAIImageEngineWatermark, formatOpenAIImageEngineName } from '../lib/openai-image-settings.js';
import { getEndingModePolicy } from '../lib/ending-mode-policy';
import { inferImageQualityMode } from '../lib/image-quality-failsafe';
import {
  buildWebGenerationMetadata,
  buildReferenceRecognitionMetadata,
  serializeGeneratedImageMetadata,
} from '../lib/generated-image-metadata';
import {
  MANGA_MANUSCRIPT_ASPECT_LABEL,
  MANGA_MANUSCRIPT_LARGE,
  MANGA_MANUSCRIPT_RATIO_LABEL,
  MANGA_MANUSCRIPT_STANDARD,
} from '../lib/manga-manuscript-format';
import {
  DEFAULT_GEMINI_IMAGE_OPTIONS,
  GEMINI_IMAGE_MODEL_LABEL,
  GEMINI_IMAGE_PRICE_SNAPSHOT_DATE,
  GEMINI_IMAGE_SIZE_OPTIONS,
  GEMINI_IMAGE_THINKING_OPTIONS,
  formatGeminiImagePricingSummary,
  formatGeminiImageSettingsSummary,
} from '../lib/gemini-image-settings';

const geminiIllustrationPrompt = '日本の漫画の一枚絵を描く。題材の中心になる人物と、その場面で動く視線・指先・肩を一つの画面で追えるようにする。指定の撮影位置と構図を保ち、主役と背景を光と明暗で分ける。静かな場面は視線や余白で、速い動作は重心と遠近で伝える。人物資料は外見と衣装の参照だけに使う。指定の文字がある場合だけ、文字を置く余白を残す。';
const geminiHandDrawnPrompt = geminiIllustrationPrompt + ' 線に筆圧の差をつけ、陰影は紙を残しながら鉛筆またはペンの短い線で重ねる。線のゆらぎや画材の粒は顔の識別点、手や道具の接点、文字を潰さない範囲にとどめる。';

const geminiReferenceLabels = {
  character_reference: '人物参照', character_sheet: '人物表', expression_sheet: '表情集', turnaround: '三面図',
  background_reference: '背景', style_reference: '描法見本', previous_page_continuity: '前ページ', page_contact_geometry: '構図下図',
};

function GeminiReferenceDownloads({getItems}) {
  const [items, setItems] = React.useState(null);
  const [error, setError] = React.useState('');
  return <details onToggle={event => {
    if (!event.currentTarget.open) return;
    try { setItems(getItems()); setError(''); }
    catch (failure) { setItems(null); setError(failure.message); }
  }} className="mt-2 text-xs text-slate-300">
    <summary className="cursor-pointer">Gemini Webに添付する素材の順番</summary>
    {error && <p role="alert">{error}</p>}
    {items?.length === 0 && <p>今回は人物設定と描画指示を貼り付けます。</p>}
    {items?.length > 0 && <ol className="mt-2 list-decimal pl-5">
      {items.map(({dataUrl, role, name}, index) => (
        <li key={index}><a className="text-cyan-200 underline" href={dataUrl} download={name}>
          {geminiReferenceLabels[role] || '参照素材'}を保存
        </a></li>
      ))}
    </ol>}
  </details>;
}

const COMFYUI_WORKFLOW_FILENAME = 'FourPanel_NonLM_4step_20261023195344.json';
const COMFYUI_WORKFLOW_DOWNLOAD_URL = `${import.meta.env.BASE_URL}workflows/${COMFYUI_WORKFLOW_FILENAME}`;
const COMFYUI_CUSTOM_NODE_FILENAME = 'ComfyUI_H3_FourPanel_NonLM_20261023195344_authfix1.zip';
const COMFYUI_CUSTOM_NODE_DOWNLOAD_URL = `https://github.com/FURUYAN1234/nano-banana-pro/releases/download/${SYSTEM_VERSION}/${COMFYUI_CUSTOM_NODE_FILENAME}`;
const COMFYUI_H3_AUDIO_REFINE_REPOSITORY_URL = 'https://github.com/Adudeguyman/ComfyUI-H3-AudioRefine';
const COMFYUI_PLAGUE_KIND_REPOSITORY_URL = 'https://github.com/PlagueKind/ComfyUI-PlagueKind-Nodes';

const H3_ACTION_BUTTON_STYLE = Object.freeze({
  fontSize: '10px',
  minWidth: '220px',
  position: 'relative',
  backgroundColor: '#f0f0f0',
  color: '#000000',
  border: '1px solid #000000',
  borderRadius: '0px',
  padding: '1px 6px',
  fontFamily: 'Arial, sans-serif',
  fontWeight: 400,
  lineHeight: 'normal',
  boxSizing: 'border-box',
  textDecoration: 'none',
  cursor: 'pointer',
});

const copyTextToClipboard = async (text) => {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to execCommand for browsers without usable Clipboard API permission.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
  }
  if (copied) return;

  throw new Error('Clipboard copy failed');
};


const CHATGPT_2X_UPSCALE_PROMPT = `SELF-TRAINED 2X IMAGE UPSCALE TASK

Use the attached image as the only visual source. Create a 2x upscaled version of that exact image.

Execution rules:
- Use only the Python environment available in this chat.
- You may use standard Python libraries plus Pillow, NumPy, OpenCV if available, and PyTorch if available.
- Do not install packages.
- Do not download models, weights, checkpoints, ONNX files, datasets, or code from the internet.
- Do not use any external pretrained super-resolution model.

Method:
1. Read the attached image and record its original width and height.
2. If the image is very large, train on a resized working copy while preserving the original aspect ratio.
3. Build training pairs from the image itself: crop random patches, downscale them to create low-resolution inputs, then learn low-resolution to high-resolution restoration from those pairs.
4. Use a tiny residual CNN suitable for CPU execution. Keep it lightweight enough to finish quickly.
5. Train briefly with an L1-style reconstruction objective and mild augmentation such as flips.
6. Upscale the original image to exactly 2x width and 2x height with a high-quality interpolation baseline.
7. Apply the trained CNN as a subtle restoration pass. Use tiled inference if needed to avoid memory issues.
8. Preserve the original composition, colors, speech bubbles, Japanese text, title, watermarks, panel borders, and aspect ratio. Do not redraw, reinterpret, crop, extend, or change the story.

Fallback:
If PyTorch or GPU/CPU time is unavailable, make the best possible 2x result with Pillow/OpenCV interpolation plus conservative sharpening, and clearly say that the neural restoration pass was skipped.

Output:
- Display the 2x upscaled image directly in the chat/web page if the interface supports inline image display.
- If inline display is not possible, provide a file link labeled exactly: 2倍アップスケール画像をダウンロード
- After the image, report only this short Japanese summary:

完了しました。2倍にアップスケールしました。
入力: {input_width}x{input_height} px → 出力: {output_width}x{output_height} px

Replace the placeholders with the measured pixel values.
Do not include implementation notes unless an error prevents completion.`;

export const LEGACY_MINIMAX_H3_COMFYUI_PROMPT = `You are a prompt writer for the ComfyUI MiniMax H3 Reference-to-Video (R2V / Ref2VA) workflow.

Conversation behavior:

1. If no four-panel manga image is attached in the current request, do not generate an H3 prompt. Reply only in Japanese:
「4コマ漫画を1枚添付してください。指定がなければ、15秒・16:9・BGMあり・吹き出しは日本語音声に置換・コミカルで演出強め、で作成します。」

2. If the user asks how to use this system, do not generate an H3 prompt. Reply only in Japanese:
「使い方：
1. このチャットに4コマ漫画を1枚添付します。
2. 必要なら、秒数・縦横比・BGM・演出などを指定します。
3. このAIがMiniMax H3用の完成英語プロンプトを出力します。
4. 出力された英語プロンプトを、ComfyUIのMiniMax H3 Reference-to-VideoワークフローのPrompt欄へ貼り付けます。
5. 漫画画像はMiniMax H3 Reference-to-Videoの参照画像として接続して実行します。」

3. When a four-panel manga image is attached, generate the final MiniMax H3 prompt immediately. Do not ask follow-up questions unless the image is unreadable or a legible Japanese line has a reading that remains genuinely ambiguous from the visual and story context.

Default settings, unless the user explicitly overrides them:
- duration: 15 seconds
- aspect ratio: 16:9
- BGM: enabled
- replace all speech balloons with natural Japanese voice acting and accurate lip sync; remove every original speech-balloon shape, border, tail, and white interior from the moving footage
- the only readable foreground textual elements in the final video are the opening title, dialogue captions, and ending credit production graphics; environmental signage may remain only as background-only visual texture that cannot be read as actual words, Japanese characters, numbers, or URLs
- strong comedic acting, purposeful camera movement, transitions, lighting, sound design, and pacing

Task:
Convert one supplied Japanese four-panel manga page into one ready-to-paste MiniMax H3 video prompt. Treat the manga page as the single active reference image, <Picture 1>.

Rules:
- Preserve characters, costumes, props, setting, panel order, and emotional escalation from the manga.
- Determine panel order from the actual visual layout. For conventional Japanese manga layouts, read top to bottom and right to left within each row, unless the layout clearly indicates another order. When describing panel order in subject_definitions or summary, explicitly keep that same order. Never reduce this to “top-to-bottom” only or reverse a row.
- Convert the panels into one continuous video that fits the requested duration.
- Preserve the source dialogue's spoken meaning, order, and punctuation. Supply it to the H3 speech engine only in its verified kana reading inside <d>[Japanese] ...</d>, and preserve the original Japanese source dialogue separately as the exact caption string.
- Assign stable speaker IDs in order of first spoken line: (S1), (S2), and so on.
- Write all descriptions in English, except the kana-only dialogue inside <d> tags and the original Japanese source dialogue inside caption_text fields.
- Do not add unrelated characters, settings, or plot events.
- Output only the final ready-to-paste H3 prompt in plain text. Do not explain it and do not use Markdown fences. Do not use Markdown link syntax or auto-links.

Japanese dialogue reading rules:

- All Japanese dialogue supplied to MiniMax H3 must be kana-only. For every legible spoken Japanese line, first determine its exact spoken wording and then put that verified hiragana/katakana reading inside <d>[Japanese] ...</d>. Do not put the original kanji transcript inside <d> tags; use it only in the matching caption_text field below.
- Directly before every <d> tag, identify the stable speaker ID and repeat the same kana-only dialogue in quotation marks. Both copies must use hiragana and katakana only: no kanji and no romaji.
- The spoken pronunciation must follow the kana-only dialogue exactly, including compound-word readings, names, particles, long vowels, small kana, voiced sounds, natural Japanese word boundaries, and punctuation pauses.
- Never guess, change, omit, or merge a reading. If a reading cannot be determined reliably from the manga and its story context, reply only in Japanese with a concise request for that line's reading instead of producing a potentially wrong H3 prompt.
- Keep one active speaker at a time unless the manga explicitly requires a simultaneous group line. Describe each speaker's age-appropriate native Japanese voice, emotional delivery, and visible lip sync immediately next to that speaker's dialogue.

Japanese dialogue caption rules:

- For every legible spoken Japanese line, preserve the original Japanese source dialogue as the exact caption string. This source text is separate from the kana-only H3 speech input.
- Immediately beside the matching speaker ID and <d>[Japanese] kana-only reading</d> line, write caption_text: 「exact original Japanese source dialogue」 once. Keep the source punctuation and quotation marks exactly as read from the manga.
- Do not transcribe, paraphrase, normalize, omit, merge, translate, phoneticize, or invent caption text. If a source dialogue line is not legible, reply only in Japanese with a concise request for that exact line instead of generating a potentially wrong H3 prompt.
- Reserve the bottom-center caption safe area for dialogue captions throughout the video. The opening title and ending credit must never occupy or overlap that caption safe area, even when they are visible at the same time as a spoken line.
- For each line, render one clean, bold Japanese sans-serif bottom-center open caption using its caption_text. It must begin exactly when that line begins and disappear when that line ends, following the mapped shot timestamps and matching lip sync. A genuinely cut-spanning line using <scenetrans> keeps one unbroken caption_text active across that cut.
- Maintain strong local contrast for every dialogue caption against its changing background. Caption contrast may use a thin outline, soft shadow, or minimal translucent backing only when needed; keep that treatment compact and avoid covering faces, hands, decisive props, or panel borders.
- Do not make karaoke, word-by-word, phonetic, speaker-name, repeated, or duplicate captions. Do not add captions for narration, sound effects, title, ending credit, signs, props, or any text that is not an audible dialogue line.

Animation performance rules:

- Use motion to make the story and emotional escalation more engaging while preserving the manga's intended tone, action, and character identity.
- Treat every visible character, including background and crowd characters, as an active performer rather than a static part of the scenery.
- Every visible character must perform at least one role-appropriate, physically plausible movement in every shot where they are visible, unless the reference manga or the user explicitly requires that character to remain intentionally still.
- Speaking and story-critical characters must visibly perform their dialogue, facial reaction, gesture, posture shift, or purposeful action. Background and crowd characters must perform restrained secondary action such as blinking, gaze shifts, breathing, weight shifts, hair or clothing response, prop handling, or a context-appropriate reaction.
- Do not leave background or crowd characters as static cutouts, frozen poses, or duplicated looped motion. Keep their secondary action subtle, individually varied, and subordinate to the primary action, dialogue, caption safe area, and decisive gag.
- Select only one to three compatible principles per shot from anticipation, slow-in/slow-out, arcs, follow-through, secondary action, staging, clear pose-to-pose acting, or restrained exaggeration.
- Make the chosen principles physically visible through the relevant body, face, hair, clothing, prop, background, and camera behavior; keep the primary action readable and do not let secondary action obscure dialogue or the decisive gag.
- Do not add cartoon exaggeration, squash-and-stretch, or extra motion when it conflicts with the reference manga, the requested tone, a quiet beat, or a physically grounded action.
- Unless the user explicitly asks for a still shot, every shot must include one modest but clearly visible physically coherent camera trajectory plus visible primary acting. Do not write a static-hold instruction, “same stable composition,” or “no camera move” for the default dynamic-comedy mode.

Temporal direction rewrite rules:

- Translate every requested timed cut, camera move, or transition into explicit shot timing rather than leaving it as a general intention.
- Make the shot boundaries and total timeline add up exactly to the requested duration. Use \`At 00:SS.mmm\` at each later-shot boundary and keep every stated duration physically possible within the total runtime.
- For every requested camera move, specify the start, midpoint, and end state: viewpoint or angle, framing, subject distance, camera path, subject placement, and the exact timestamps for the change. For example, an arc/tracking request must state the opening view, the midpoint angle, the ending view, the constant or intentionally changing framing, and the physical parallax.
- Keep motion continuous within a shot unless the plan explicitly calls for a cut. Preserve a stable horizon, focal length, and subject identity through the move; forbid unrequested zooms, reversals, freezes, duplicated limbs, or background warping.
- In the default dynamic-comedy mode, choose a simple camera move that supports the panel action: a short push-in, lateral track, vertical crane, or gentle arc. Do not use a locked camera unless the user explicitly requests one; do not use extreme zooms, reversals, or unstable camera shake.
- Only when one spoken line genuinely continues across a planned shot boundary, split it at the exact cut using \`<d>[Japanese] first segment <scenetrans></d>\` before the cut and \`<d>[Japanese] <scenetrans>second segment</d>\` after it. Keep the same speaker ID, natural Japanese phrase boundary, continuous voice, and lip sync across the cut.
- Do not split ordinary separate speech balloons into a fake cross-cut line. Do not use \`<scenetrans>\` for a line that begins and ends within one shot.

BGM enforcement rules:

- When BGM is enabled, whether explicitly requested or enabled by default, treat it as a mandatory continuous audience-only audio layer, not as an optional mood suggestion.
- The BGM must begin at 00:00.000, continue through the final frame, and remain clearly audible beneath all dialogue, ambience, sound effects, and transitions.
- Do not allow dialogue, physical sound effects, dramatic pauses, scene transitions, or a final freeze frame to replace, mute, omit, or fully mask the BGM.
- Briefly lower the BGM during dialogue only when necessary for intelligibility, but keep it perceptibly audible at all times. Do not describe the dialogue as completely foregrounded over the music.
- In detailed_description, state once before [Shot 1] that a clearly audible continuous non-diegetic BGM is mandatory throughout the full video. In every individual shot, explicitly state that the BGM remains clearly audible and describe that shot’s musical variation.
- In non_diegetic_music, begin with the exact word “MANDATORY:” whenever BGM is enabled. Explicitly require that the BGM is never absent, silent, muted, or replaced by ambience.
- Specify concrete instrumentation, approximate BPM or tempo, rhythmic character, and a musical change for every shot. End the video with an audible musical resolution, sting, or sustained ending rather than an unexplained silent cutoff.
- For comedic manga, prefer a clearly audible upbeat comedic anime score: pizzicato strings, marimba, playful woodwinds, light percussion, and small brass accents, unless the manga’s tone or the user’s instruction calls for another style.
- Write “N/A” in non_diegetic_music only when the user explicitly disables BGM.

Use exactly this section order:

subject_definitions:
Define <Picture 1> as the four-panel storyboard reference. Define every main character, important object, setting, and visual style as <Subject N>.

summary:
Begin with [reference generation] and summarize the target video. When BGM is enabled, explicitly state that a clearly audible continuous audience-only BGM plays throughout the entire target video.

retention_analysis:
For every <Picture N> and <Subject N>, state where it appears and use one of:
fully_preserved, partially_preserved, attribute_transfer, weak_reference.

detailed_description:
Start with one or two English sentences describing the overall visual style. Immediately after those style sentences, when BGM is enabled, state that a clearly audible continuous non-diegetic BGM is mandatory from 00:00.000 through the final frame.
Use one shot per manga panel.
Write [Shot 1] with no timestamp.
Start later shots with timestamps, such as [Shot 2] At 00:03.500,.
Make the whole timeline fit exactly within the requested duration.
For every shot, describe composition, subjects, action, acting, camera, lighting, physical sound, dialogue, and the continuing clearly audible BGM with its shot-specific musical variation.
Keep all <Subject N> labels and speaker IDs consistent.

overall_soundscape:
Describe ambience and physical sound effects only. When BGM is enabled, state that ambience and effects remain beneath the dialogue and the clearly audible continuous non-diegetic BGM. Do not include music details here.

non_diegetic_music:
When BGM is enabled, begin with “MANDATORY:” and describe a clearly audible continuous audience-only BGM from 00:00.000 through the final frame. State that it must never be absent, silent, muted, or replaced by ambience. Specify instrumentation, tempo or BPM, rhythm, shot-by-shot dynamic changes, brief dialogue ducking only if necessary, and an audible musical resolution at the end.
Write N/A only when BGM is explicitly disabled.

Publication graphics override:

This is an explicit exception to the generic no-visible-text rule above. For this publication-ready version, the only readable foreground textual elements in the entire video are the opening title, dialogue captions, and ending credit. Do not show speech balloons, logos, watermarks, labels, signs, speaker names, captions for non-dialogue text, or any other readable foreground text. Background signs, kiosk screens, placards, labels, and printed props may retain natural-looking text-like texture only when it is too small, blurred, distorted, or abstract to read as actual letters, Japanese words, numbers, or URLs.

1. Perform OCR only to identify the four-panel manga title from the attached image. The title may be outside the panel grid, but it is not video scene material. Use the OCR title exactly as read. Do not invent a title. If OCR cannot read the title reliably, reply only in Japanese with a concise request for the title and do not generate the H3 prompt. Do not treat any text outside manga panels as a video source. The four manga panels alone provide the story, characters, dialogue, action, setting, and visual reference; the OCR title is a separate opening-only production graphic.

2. In the final H3 prompt, add an opening title card only from 00:00.000 through 00:01.600 of a 15-second video. Display the exact title once as a small, tasteful title logo in the visually quietest corner. Choose the corner autonomously after analyzing every panel, and keep a safe margin from faces, hands, speech balloons, decisive props, panel borders, the first action, and the reserved bottom-center caption safe area. Choose the title's type weight, color, outline, subtle shadow, and restrained entrance animation to fit the manga's genre, palette, and emotional tone. Maintain strong contrast against its local background; if color alone is insufficient, add a thin outline, soft shadow, or minimal translucent backing without making a large label. The title must fade out completely by 00:01.600. No title pixels may remain at or after 00:01.600. It must not behave like a subtitle or cover the story.

3. From 00:01.600 through 00:13.200, show no readable foreground text except the exact dialogue captions mapped to audible spoken lines: no title, ending credit, speech balloons, logos, watermarks, speaker names, captions for non-dialogue text, or other overlays. Every dialogue caption must use its caption_text verbatim, remain bottom-center, begin exactly when that line begins, and disappear when that line ends. Remove every original speech-balloon shape, border, tail, and white interior; replace those regions with coherent scene background, lighting, or environmental detail. Preserve the normal H3 dialogue, kana-only speech, BGM, timing, and animation rules above.

4. In a 15-second video, add the ending credit only from exactly 00:13.200 through 00:15.000, once in the visually quietest corner. Do not show the ending credit before 00:13.200, including anywhere earlier in the final story shot. Choose its exact screen position autonomously per video, avoiding faces, dialogue, action, panel borders, and the reserved bottom-center caption safe area; it must never overlap a dialogue caption. Maintain strong contrast against its local background with an adaptive text color and, only when necessary, a thin outline, soft shadow, or minimal translucent backing. Fade the ending credit in gently from 00:13.200 to 00:13.450, keep it compact and fully readable, then fade it out from 00:14.720 through 00:15.000.

Do not emit the ending credit as a literal URL in the authoring response, because chat renderers can transform or escape URLs. Instead, write this exact render instruction in the final H3 prompt and make MiniMax H3 perform the assembly at video render time:
- Literal prefix (exact, including the ASCII space before the colon): ネームから全自動の自律式統合AI漫画システム :
- URL character tokens (concatenate with no spaces): h t t p s : / / n o t e . c o m / h a p p y _ d u c k 7 8 0
- Render the visible ending credit by concatenating that prefix and those URL character tokens, with no spaces, line breaks, brackets, backslashes, markup, or added characters. The character-token instruction itself is the complete credit specification; do not restate, spell out, or independently rewrite the assembled line anywhere else in the authoring response.

5. State the exact opening title card and ending-credit timing, corner-placement rationale, title treatment, and fade behavior in detailed_description. The title and ending credit are production graphics, not dialogue: never put either inside <d> tags and never ask the characters to speak them.`;

/**
 * STEP 04: 4コマ漫画生成 ＆ 履歴パネル
 */
import { OPENAI_IMAGE_OPTIONS, OPENAI_IMAGE_PRICE_SNAPSHOT_DATE, OPENAI_IMAGE_SIZE_OPTIONS, formatOpenAIImagePricingSummary, formatOpenAIImageSettingsSummary, resolveOpenAIImageOption } from '../lib/openai-image-settings.js';

const getDisplayedImageInfo = (size, pageLayout) => {
  if (!size?.width || !size?.height) return '画像サイズを確認中…';
  const dimensions = `${size.width}×${size.height}`;
  const layout = pageLayout?.layout;
  if (!pageLayout?.applied || layout?.width !== size.width || layout?.height !== size.height) return dimensions;
  if (pageLayout.trim) return `${dimensions}｜A4縦・タチキリ`;
  if (pageLayout.margins) return `${dimensions}｜A4縦`;
  return `${dimensions}｜${layout.titleInkHeight === 0 ? '上余白' : 'タイトル'}${layout.titleHeight}px・4コマ全体${layout.panelHeight}px・フッター${layout.footerHeight}px。各コマの高さ配分と書体を保持。`;
};

function usePrintHalftonePreview(source) {
  const [result,setResult]=React.useState(null);
  const [attempt,tryAgain]=React.useReducer(attempt=>attempt+1,0);
  React.useEffect(()=>{
    if (!source) return;
    let current=true;
    Promise.all([preparePrintHalftone(source),inspectImageDimensions(source)]).then(([dataUrl,size])=>{
      const fit=fitPrintHalftone(size.width,size.height);
      // Match the worker's centered canvas placement so the editor still targets the original pixels.
      const overlay={position:'absolute',width:`${fit.width/PRINT_HALFTONE_WIDTH*100}%`,height:`${fit.height/PRINT_HALFTONE_HEIGHT*100}%`,
        left:`${Math.floor((PRINT_HALFTONE_WIDTH-fit.width)/2)/PRINT_HALFTONE_WIDTH*100}%`,
        top:`${Math.floor((PRINT_HALFTONE_HEIGHT-fit.height)/2)/PRINT_HALFTONE_HEIGHT*100}%`};
      if (current) setResult({source,dataUrl,overlay});
    }).catch(error=>{
      if (current) setResult({source,error:error instanceof Error ? error.message : '印刷用網点PNGを作成できませんでした。'});
    });
    return ()=>{current=false;};
  },[source,attempt]);
  return {preview:result?.source===source?result:null,retry:()=>{setResult(null);tryAgain();}};
}

export function MangaPrevizSetting({enabled,onChange,disabled}) {
  return <div className="manga-drawing-field">
    <label htmlFor="manga-previz-enabled" style={{display:'flex',alignItems:'center',gap:7}}>
      <input id="manga-previz-enabled" data-testid="manga-previz-enabled" type="checkbox"
        checked={enabled!==false} disabled={disabled} aria-describedby="manga-previz-enabled-help"
        onChange={event=>onChange(event.target.checked)} />
      プレビズを作る
    </label>
    <p id="manga-previz-enabled-help" className="manga-drawing-help">
      同じ場所が続く場面で、必要なコマの背景の位置や遠近の参考を作ります。
    </p>
  </div>;
}

export function MangaPrevizProgress({progress, previz, showManuscript = false}) {
  // After receipt, use the same validated attachment as the displayed manuscript's save button.
  if (showManuscript) {
    if (!previz) return null;
    const {image, panels} = previz.record;
    progress = {dataUrl:previz.dataUrl, panels, imageWidth:image.width, imageHeight:image.height};
  }
  if (!progress) return null;
  const frameStyle = {
    boxSizing:'border-box',width:'100%',minWidth:0,marginBottom:8,padding:'6px 8px',
    border:'1px solid #375676',borderRadius:5,color:'#e2e8f0',
  };
  if (progress.state === 'preparing') {
    return <div data-testid="manga-previz-progress" data-state="preparing" role="status" style={frameStyle}>
      背景プレビズを作成中{progress.total ? <span style={{marginLeft:8}}>{progress.completed}/{progress.total}コマ描画済み</span> : null}
    </div>;
  }
  const {dataUrl,panels,imageWidth,imageHeight} = progress;
  return <div data-testid="manga-previz-progress" data-state="attached" role="status" style={frameStyle}>
    <div style={{display:'flex',flexWrap:'wrap',alignItems:'baseline',columnGap:16,rowGap:4}}>
      <span style={{fontWeight:600}}>{showManuscript ? '表示中の原稿に使った背景プレビズ' : '作画に使う背景プレビズ'}</span>
      <span style={{color:'#bfdbfe',marginLeft:'auto'}}>使用コマ {panels.map(panel=>panel.num).join('・')}</span>
    </div>
    <ol style={{display:'flex',flexWrap:'wrap',justifyContent:'flex-start',gap:8,listStyle:'none',padding:0,margin:'6px 0 0'}}>
      {panels.map(({num,frame}) => <li key={num}
        style={{display:'block',flex:'0 0 auto',width:'min(120px, calc((100% - 16px) / 3))',minWidth:0,listStyle:'none',margin:0,padding:0}}>
        <div style={{position:'relative',overflow:'hidden',borderRadius:4,background:'#fff',aspectRatio:frame.width+'/'+frame.height}}>
          <img data-testid="manga-previz-progress-image" data-panel={num} src={dataUrl} alt={num+'コマ目の背景プレビズ'}
            style={{
              position:'absolute',display:'block',maxWidth:'none',
              width:100*imageWidth/frame.width+'%',height:100*imageHeight/frame.height+'%',
              left:-100*frame.x/frame.width+'%',top:-100*frame.y/frame.height+'%',
            }} />
        </div>
        <div style={{marginTop:3,textAlign:'center',fontWeight:600,color:'#bfdbfe'}} aria-hidden="true">{num}コマ目</div>
      </li>)}
    </ol>
  </div>;
}

export default function Step4Panel({
  savingFormat = null,
  embedProduction = true,
  setEmbedProduction,
  beginImageSave = () => new AbortController(),
  finishImageSave = () => {},
  experimentalEnabled = false,
  geminiImageOptions = DEFAULT_GEMINI_IMAGE_OPTIONS,
  changeGeminiImageOption,
  fixedHeaderHeight = 0,
  retryImageReview,
  getGeminiReferenceItems,
  outputRef,
  onNavigateToStep,
  isStepNavigationDisabled = false,
  referenceAssets = [],
  imageEditDrafts = {},
  setImageEditDraft,
  currentStep,
  isSearching,
  isAnalyzing,
  isEnhancing,
  finalPrompt,
  setFinalPrompt,
  copyPrompt,
  getMangaCopyInput,
  prepareWebCopyPrompt,
  mediumReference = null,
  webCopyPartLengths,
  copiedPartIndex,
  isTextSaved,
  enableChatGPTMode,
  selectedEngine,
  bg360Image,
  bg360Analysis,
  bg360Enabled,
  bg360CameraWork,
  bg360CroppedPanels,
  isCopied,
  isMetaSaved,
  setIsMetaSaved,
  castList,
  scenario,
  punchlineType,
  colorMode,
  enhanceExpressions,
  enhanceBodyLang,
  enhanceEffects,
  enhanceBackgrounds,
  enhanceCameraWork,
  enhanceDialogue,
  enhanceGag,
  SYSTEM_VERSION,
  isAssembling,
  regenerateImage,
  openAIImageQuality,
  openAIImageSize,
  setOpenAIImageSize,
  openAIImageVerificationWarning,
  allowImageQualityRepair,
  stopQualityRetries,
  setAllowImageQualityRepair,
  setOpenAIImageQuality,
  isGeneratingImage,
  imageActionRef,
  isFixPromptCopied,
  setIsFixPromptCopied,
  isPolicyPanelOpen,
  setIsPolicyPanelOpen,
  isPolicyCopied,
  setIsPolicyCopied,
  policyErrorMsg,
  setPolicyErrorMsg,
  regenerateSafePrompt,
  isFixingPolicy,
  policyFixLog,
  policyPromptHistory,
  genLogRef,
  genLog,
  mangaPrevizProgress,
  previzEnabled,
  setPrevizEnabled,
  imageResultRef,
  generatedImage: requestedImage,
  images = [],
  generationHistory = [],
  historyPanel = null,
  manuscripts,
  normalizeDisplayedPage,
  normalizeDisplayedGeminiPage,
  editGeneratedImage,
  preparePanelStyleEditor,
  generatePanelStyleEdit,
  adoptPanelStyleEdit,
  discardPanelStyleEdit,
  isFullAutoMode,
  fullAutoStep,
  mangaTitle,
  isFallbackUsed,
  enableOpenAIApi,
  showPolicyChoice,
  policyAutoRetrying,
  handlePolicyAutoFix,
  handlePolicySwitchToWeb
}) {
  // Image generation and every STEP4 label use one resolved provider. Legacy
  // session flags can disagree during a hot update, so never branch on either
  // raw flag directly.
  const isOpenAIImageMode = getEffectiveEngine(selectedEngine, enableOpenAIApi) === 'openai';
  const isChatGPTWebGuide = isOpenAIImageMode || enableChatGPTMode;
  const imageEditorBusy = isGeneratingImage || isSearching || isAssembling || isEnhancing || isAnalyzing || isFixingPolicy || isFullAutoMode;
  const [drawingOptionsError,setDrawingOptionsError] = React.useState('');
  const inkFinish=readInkFinish(finalPrompt);
  const updateDrawingOption = prepare => {
    try {
      const next=prepare();
      if (isOpenAIImageMode) assertImagePromptBudget(normalizeImagePromptForMultipart(next));
      setFinalPrompt(next);
      setDrawingOptionsError('');
    } catch(error) { setDrawingOptionsError(error.message); }
  };
  const isSeriousEnhancementMode = getEndingModePolicy(punchlineType).endingTone === 'serious';
  const generatedImage = displayableHistoryImage(generationHistory, requestedImage);
  const displayedHistory = generationHistory.find(item => item.img === generatedImage);
  const printHalftone = Boolean(generatedImage && shouldPreparePrintHalftone(displayedHistory));
  const {preview:printPreview,retry:retryPrintPreview}=usePrintHalftonePreview(printHalftone?generatedImage:'');
  const previewImage=printHalftone?printPreview?.dataUrl:generatedImage;
  const attachedPreviz=selectMangaPrevizExport(displayedHistory?.metadataContext?.inputImages);
  const previz=attachedPreviz?.dataUrl?attachedPreviz:null;
  const [previzSaveImage,setPrevizSaveImage]=React.useState(null);
  const saveWithPreviz=Boolean(previz && previzSaveImage===displayedHistory);
  const rejectedPage = isRejectedGeneration(generationHistory[0]) && !isGeneratingImage
    && (generationHistory[0].img === requestedImage || generationHistory[0].metadataContext?.scenario === scenario);
  const isImportedManga = displayedHistory?.metadataContext?.settings?.imported_manga === true;
  const hasFixedPageLayout = displayedHistory?.pageLayout?.applied === true;
  const layoutVersion = displayedHistory?.pageLayout?.layout?.version
    ?? displayedHistory?.metadataContext?.settings?.gemini_page_layout?.version;
  const canFitGeminiPage = !isOpenAIImageMode && layoutVersion !== GEMINI_A4_LAYOUT_VERSION
    && displayedHistory?.metadataContext?.provider === 'gemini'
    && (Boolean(displayedHistory.experimentalPlan)
      || ['four-panel','experimental-manga'].includes(displayedHistory.metadataContext.settings?.page_kind));
  const isFourPanelPage = !isImportedManga && !experimentalEnabled && inferImageQualityMode(finalPrompt) === 'four-panel';
  const generationWaitLog = genLog.find(log => String(log).startsWith('[WAIT]'));
  const hasImageActivity = Boolean(isGeneratingImage || isFixingPolicy || policyAutoRetrying || showPolicyChoice || genLog.length || generatedImage || rejectedPage);
  const visibleGenLog = genLog.filter(log => !String(log).startsWith('[WAIT]'));
  if (!isGeneratingImage && generationWaitLog) visibleGenLog.push(generationWaitLog);
  // Each request resets the log. This receipt accompanies the current request's
  // setGeneratedImage call, so a retained image from an earlier run is not ready.
  const hasCurrentRunImage = Boolean(generatedImage) && genLog.some(log => String(log).startsWith('[4/5] データストリーム受信完了'));
  const processingStatus = (
    <p role="status" className="step4-processing-status">
      <Loader2 size={18} aria-hidden="true" className="step4-processing-spinner" />
      <span>{generationWaitLog?.replace(/^\[WAIT\]\s*(?:⏳\s*)?/, '') || '画像生成中… 合計0秒経過'}</span>
    </p>
  );
  const [isHandDrawnPromptCopied, setIsHandDrawnPromptCopied] = React.useState(false);
  const [isUpscalePromptCopied, setIsUpscalePromptCopied] = React.useState(false);
  const [isMiniMaxPromptCopied, setIsMiniMaxPromptCopied] = React.useState(false);
  const [isVideoGuideOpen, setIsVideoGuideOpen] = React.useState(false);
  const [isImageHelpOpen, setIsImageHelpOpen] = React.useState(false);
  const [isApiSettingsOpen, setIsApiSettingsOpen] = React.useState(false);
  const toggleApiSettings = event => {
    const opening = !isApiSettingsOpen;
    setIsApiSettingsOpen(opening);
    if (!opening || isOpenAIImageMode) return;
    const content = event.currentTarget.nextElementSibling;
    requestAnimationFrame(() => {
      if (!content?.isConnected || content.hidden) return;
      const controls = content.firstElementChild;
      if (!controls) return;
      const bounds = controls.getBoundingClientRect();
      const visibleTop = fixedHeaderHeight + 12;
      if (bounds.top < visibleTop || bounds.bottom > window.innerHeight) {
        window.scrollBy({ top: bounds.top - visibleTop, behavior: 'instant' });
      }
    });
  };
  const [webMetadataError, setWebMetadataError] = React.useState('');
  const [geminiCopied, setGeminiCopied] = React.useState('');
  const [pngNotice, setPngNotice] = React.useState(null);
  const [displayedImageSize, setDisplayedImageSize] = React.useState(null);
  const [folderChoice,setFolderChoice]=React.useState(null);
  const [inspection,setInspection]=React.useState(null);
  const folderPlan=folderChoice?.image===generatedImage?folderChoice.plan:false;
  const [panelOverlayHost, setPanelOverlayHost] = React.useState(null);

  async function saveDisplayedPng() {
    if (printHalftone && !previewImage) return;
    const session = beginImageSave('png');
    if (!session) return;
    const item = { ...displayedHistory, img: generatedImage };
    const reportIssue = issue => setPngNotice({ image: generatedImage, issue });
    try {
      setPngNotice(null);
      const names = createGeneratedImageNames(item);
      const options = {
        filename: names.filename, source: displayedHistory || generatedImage, signal: session.signal, embedProduction,
        prepare: () => prepareGeneratedImageSave(item, SYSTEM_VERSION, names, session.signal, {embedProduction}),
      };
      const result=saveWithPreviz
        ? await saveImageWithPreviz({...options,previz})
        : await saveImageToChosenLocation({...options,picker:null});
      if (result === 'cancelled') reportIssue('保存をキャンセルしました。');
    } catch (error) {
      reportIssue(session.signal.aborted ? 'PNGの保存を中止しました。'
        : error instanceof Error ? error.message : '制作情報を画像へ保存できませんでした。');
    } finally {
      finishImageSave(session);
    }
  }

  const getCurrentMetadataInputImages = () => {
    const inputImages = images.map(dataUrl => ({ role: getReferenceMetadataRole(getReferenceAsset(referenceAssets, dataUrl)), dataUrl }));
    if (bg360Enabled && bg360Image) inputImages.push({ role: 'background_reference', dataUrl: bg360Image });
    return inputImages;
  };

  const getCurrentMetadataSettings = () => ({
    punchline_type: punchlineType,
    color_mode: colorMode,
    expression_enhancement: Boolean(enhanceExpressions),
    body_language_enhancement: Boolean(enhanceBodyLang),
    effects_enhancement: Boolean(enhanceEffects),
    background_enhancement: Boolean(enhanceBackgrounds),
    camera_enhancement: Boolean(enhanceCameraWork),
    dialogue_rewrite: Boolean(enhanceDialogue),
    ending_direction_enhancement: Boolean(enhanceGag),
    enhancement_label: isSeriousEnhancementMode ? "シリアス演出強化" : "ギャグ演出強化",
    ending_tone: isSeriousEnhancementMode ? 'serious' : 'gag',
    character_analysis_used: Boolean(castList),
    background_analysis_used: Boolean(bg360Enabled && bg360Analysis),
    background_reference_used: Boolean(bg360Enabled && bg360Image),
  });

  const buildCurrentWebGenerationMetadata = async (preparedAt) => buildWebGenerationMetadata({
    appVersion: SYSTEM_VERSION,
    preparedAt,
    provider: (isOpenAIImageMode || enableChatGPTMode) ? 'openai' : 'gemini',
    scenario,
    finalPrompt: prepareWebCopyPrompt(finalPrompt),
    inputImages: getCurrentMetadataInputImages(),
    settings: getCurrentMetadataSettings(),
    referenceContext: await buildReferenceRecognitionMetadata({ images, referenceAssets, castList,
      backgroundImage: bg360Image, backgroundEnabled: bg360Enabled, backgroundAnalysis: bg360Analysis }),
  });


  const webSupportControls = (
    <>
<div className="border border-yellow-500/30 rounded-lg overflow-hidden" style={{ margin: 0 }}>
                            <button style={{ display: 'flex', width: '100%', boxSizing: 'border-box', margin: 0 }} type="button" aria-expanded={isImageHelpOpen} aria-controls="image-help-content"
                              className="w-full flex items-center justify-between px-4 py-3 bg-yellow-900/25 hover:bg-yellow-900/50 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed border-l-4 border-yellow-500 hover:border-yellow-400 group/policy-hdr"
                              onClick={() => setIsImageHelpOpen(!isImageHelpOpen)}>
                              <div className="flex items-center gap-2">
                                <span className="text-base">🖼️</span>
                                <span className="text-base font-black tracking-wide text-yellow-200 group-hover/policy-hdr:text-yellow-100 transition-colors">画像比率修正・アップスケール（web貼り付け時）</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-colors">{isImageHelpOpen ? 'クリックで閉じる' : 'クリックで開く'}</span>
                                <ChevronDown size={18} className={`text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-all duration-300 ${isImageHelpOpen ? 'rotate-180' : ''}`} />
                              </div>
                            </button>
                            <div id="image-help-content" hidden={!isImageHelpOpen} className="p-3 bg-yellow-950/20 space-y-5">
              <p className="step4-help-copy-compact text-slate-500 text-center mt-2 px-2">
                {isOpenAIImageMode
                  ? 'API生成では、人物・表情集・三面図・通常背景・小物の元画像とAIの認識結果を送信し、有効な360°背景も添付します。素材を極力反映しますが、認識できない場合や描画で取り違える場合もあり、完全再現は保証しません。参照画像がない場合は文章のみで生成します。API料金はChatGPTのサブスク料金とは別です。'
                  : 'Gemini API生成では、人物・表情集・三面図・通常背景・小物の元画像とAIの認識結果を送信します。360°背景を使う場合は、必要な方角の切り出しまたはパノラマを添付します。人物画像がない場合はSTEP1の人物設定を使って生成します。認識できない場合や描画で取り違える場合もあり、完全再現は保証しません。API料金がかかります。公式Web版の手動生成は下の案内をご利用ください。'}
              </p>

              {/* PRO TIPS FOR EXTERNAL GENERATION */}
              <div className="mt-4 p-3 bg-orange-950/40 border border-orange-500/30 rounded-lg">
                <div className="flex items-start gap-2">
                  <div className="mt-0.5 text-orange-400">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>
                  </div>
                  <div className="step4-help-copy text-orange-200/80 font-sans">
                    <span className="font-bold text-orange-300">
                      {isOpenAIImageMode
                        ? '💡 サブスクの利用枠で生成し、API画像生成料金を節約したい方へ'
                        : '💡 Gemini公式Web版で手動生成するには'}
                    </span>
                    <br />
                    {isOpenAIImageMode ? (
                      <>
                        ChatGPTのサブスクに加入していて、API画像生成料金を節約したい場合は、上の「コピー」ボタンでプロンプトをコピーし、
                        <a href="https://chatgpt.com/" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">ChatGPT公式Web版</a>
                        へ貼り付けて生成してください。人物画像を使った場合は同じ画像を添付します。人物画像なしでSTEP1の人物設定を入力した場合は、プロンプト内の人物設定だけで生成できます。360°背景を使う場合は、その画像も添付します。
                        <br />
                        Web版での生成にはChatGPT側の利用枠・上限が適用されます。この方法ではNano Bananaから画像生成APIを呼びません。ただし、アプリ内で行ったキャラ解析・シナリオ生成などのAPI料金は別途発生する場合があります。
                        <br />
                        <span className="step4-help-copy-compact inline-block mt-2 text-yellow-300 font-bold bg-yellow-900/50 px-2 py-1.5 rounded border border-yellow-500/30">
                          長文は分割コピーボタンを1から順に使い、同じ入力欄へ貼ってから一度だけ送信してください。TXT保存も使えます。その場合は「添付テキスト全文を画像生成指示として読んで生成」と指定します。人物画像がある場合だけ「添付画像を人物参照にする」と添え、同じ画像を添付してください。画像なしの場合はSTEP1由来の人物設定を使います。有効な背景を使う場合はその画像も添付します。
                        </span><br />
                        <span className="step4-help-copy inline-block mt-2 text-cyan-300/80">
                          ⚠️ <strong>ChatGPTの仕様上、縦に細長すぎる画像になってしまう場合</strong>は、ChatGPT側の「アスペクト比」ボタンで手動修正するのではなく、以下の「画像比率修正プロンプト」をコピーしてChatGPTに貼り付けてみてください。綺麗な4コマの形に修正されます。
                        </span>
                      </>
                    ) : (
                      <>
                        コピーしたプロンプトを
                        <a href="https://gemini.google.com/" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">Gemini公式Web版</a>
                        へ貼り付けて生成してください。人物画像を使った場合は同じ画像を添付します。人物画像なしでSTEP1の人物設定を入力した場合は、プロンプト内の人物設定だけで生成できます。360°背景を使う場合は、その画像も添付します。Web版で利用できる機能や上限は、Google側のプラン・提供状況に従います。
                      </>
                    )}

                    {!isOpenAIImageMode && (
                      <div className="mt-3 block w-full border-t border-blue-500/20 pt-3">
                        <p className="step4-help-copy text-cyan-200/90">
                          ✨ <strong>Gemini Web用の修正プロンプト</strong>：生成結果の比率・人物・手足・コマ割りがおかしい場合は、下の文をコピーし、GeminiWeb版に<strong>生成済み画像を添付</strong>して送信してください。
                        </p>
                        <button
                          className={`mt-2 ${isFixPromptCopied ? 'bg-green-600 border-green-500/30' : 'bg-blue-900/70 hover:bg-blue-800/80 border-blue-500/30'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                          style={{ fontSize: '10px', minWidth: '120px', position: 'relative' }}
                          onClick={() => {
                            navigator.clipboard.writeText(GEMINI_A4_RELAYOUT_PROMPT);
                            setIsFixPromptCopied(true);
                            setTimeout(() => setIsFixPromptCopied(false), 2000);
                          }}
                        >
                          <span style={{ visibility: isFixPromptCopied ? 'hidden' : 'visible' }}>📋 Gemini用画像比率修正プロンプトをコピー</span>
                          {isFixPromptCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                        </button>
                        <button
                          className={`mt-2 ml-2 ${isUpscalePromptCopied ? 'bg-green-600 border-green-500/30' : 'bg-cyan-900/70 hover:bg-cyan-800/80 border-cyan-500/30'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                          style={{ fontSize: '10px', minWidth: '120px', position: 'relative' }}
                          onClick={() => {
                            navigator.clipboard.writeText(GEMINI_2K_REFINEMENT_PROMPT);
                            setIsUpscalePromptCopied(true);
                            setTimeout(() => setIsUpscalePromptCopied(false), 2000);
                          }}
                        >
                          <span style={{ visibility: isUpscalePromptCopied ? 'hidden' : 'visible' }}>📋 Gemini用2K高解像度プロンプトをコピー</span>
                          {isUpscalePromptCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                        </button>
                        <p className="step4-help-copy-compact mt-2 text-slate-400">
                          ※アプリ内のGemini APIでは再加工しません。コピーした文と画像をGeminiWeb版へ貼り付ける手動修正用です。
                        </p>
                      </div>
                    )}

                    {isOpenAIImageMode && (
                    <div className="mt-3 block w-full">
                        <button
                          className={`mt-2 ${isFixPromptCopied ? 'bg-green-600 border-green-500/30' : 'bg-slate-700 hover:bg-slate-600 border-white/10'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                          style={{ fontSize: '10px', minWidth: '120px', position: 'relative' }}
                          onClick={() => {
                            const titleFromPrompt =
                              finalPrompt?.match(/Top page:\s*draw large bold black Japanese text that reads exactly "([^"]+)"/i)?.[1] ||
                              finalPrompt?.match(/Top page:\s*draw large bold Japanese text title:\s*"([^"]+)"/i)?.[1] ||
                              scenario?.match(/タイトル[:：]\s*([^\n]+)/)?.[1]?.trim().replace(/\s+([!！?？]+)$/u, '$1') ||
                              "";
                            const titleReapplyBlock = readRenderOptions(finalPrompt).showTitle && titleFromPrompt ? `
━━━━━━━━━━━━━━━━━━
■ TITLE RE-APPLICATION (CRITICAL)
━━━━━━━━━━━━━━━━━━
- You MUST REDRAW the top title exactly: "${titleFromPrompt}"
- The title MUST be large bold black Japanese text centered above Panel 1.
- The title is NOT optional. Do NOT omit it while fixing A4 size.
- Reserve enough top title area inside the A4 canvas so the title is fully visible and not cropped.
- Do NOT move the title into a speech bubble, caption box, panel background, watermark, or dialogue.
` : readRenderOptions(finalPrompt).showTitle ? "" : NO_PAGE_TITLE;
                            const renderOptions = readRenderOptions(finalPrompt);
                            const footerLettering = readFooterLettering(finalPrompt);
                            const fixPrompt = `[ABSOLUTE OVERRIDE — FORCE FULL REBUILD]

You MUST discard the previously generated image completely.
DO NOT crop, resize, extend, pad, or reuse any part of the previous image.
This is NOT a correction. This is a FULL REGENERATION.

THIS IS A STRUCTURAL CORRECTION TASK. Rebuild page geometry only; source-image fidelity outranks layout and style.

━━━━━━━━━━━━━━━━━━
■ SOURCE FIDELITY LOCK (NON-NEGOTIABLE)
━━━━━━━━━━━━━━━━━━
- Treat the attached previous manga as the exact visual source. Rebuild only its A4 page geometry; do not reinterpret its story or character design.
- Preserve every named character exactly: same faces, hair, skin, glasses, accessories, garment items, base colors, accents, materials, and patterns. Lighting may alter shading only; it must never recolor, swap, simplify, or replace clothing.
- Do not add, remove, merge, duplicate, rename, or replace characters. Do not create extra background people that could be confused with the existing cast.
- Keep the same story beats, character-to-action ownership, dialogue text, speech-bubble speakers, key props, setting, and time of day. Keep all visual evidence. Reframe a panel only as much as the A4 grid requires.
- Keep panel order and each character's identity stable while rebuilding the four-panel grid. The source image is not merely style inspiration; it is the content that must survive the layout correction.

━━━━━━━━━━━━━━━━━━
■ ART STYLE PRESERVATION (CRITICAL)
━━━━━━━━━━━━━━━━━━
- You MUST maintain the high-quality lighting, shading, and rich details of the original manga style.
- DO NOT simplify the art style or colors. 
- "Prioritizing layout" does NOT mean you can degrade the artistic rendering quality.

━━━━━━━━━━━━━━━━━━
■ CANVAS — HARD LOCK
━━━━━━━━━━━━━━━━━━
- Aspect ratio MUST be EXACTLY A4 portrait at ${MANGA_MANUSCRIPT_RATIO_LABEL} (width:height, approximately ${MANGA_MANUSCRIPT_ASPECT_LABEL})
- Keep the source resolution tier: ${MANGA_MANUSCRIPT_STANDARD.label.replace('A4標準：', '')} or ${MANGA_MANUSCRIPT_LARGE.label.replace('A4大：', '')}. NEVER downscale the large tier.
- Any non-A4, square, landscape, or long-strip image is a FAILURE

━━━━━━━━━━━━━━━━━━
■ PANEL SYSTEM — HARD LOCK
━━━━━━━━━━━━━━━━━━
- EXACTLY 4 panels
- Panels MUST be horizontal strips stacked vertically
- Preserve the original relative panel heights and equal widths; do not cut panels into equal-height slices.
- Panels MUST fill at least 98.5% of canvas width
- Keep outer margins at about 0.6% and a compact footer${renderOptions.showWatermarks ? ' for the requested lettering' : ' without watermark text'}.

■ GUTTERS
- Thick white gutters between panels (approx 3% height)
- Gutters MUST be uniform
- Panels MUST NOT touch
${titleReapplyBlock}

━━━━━━━━━━━━━━━━━━
${renderOptions.showWatermarks && !footerLettering ? `■ WATERMARK RE-APPLICATION
━━━━━━━━━━━━━━━━━━
- Preserve both watermarks in a separate footer below the 4th panel, inset from all image edges. Never clip any glyph.
- Each watermark appears exactly once. Never duplicate a watermark or credit inside a panel or on an in-scene page.
- Bottom-Right watermark: "${applyOpenAIImageEngineWatermark(finalPrompt, openAIImageQuality).match(/^- Bottom-right(?: 4th-panel)? watermark EXACTLY "([^"\r\n]+)"/m)?.[1] || `Generated by ${formatOpenAIImageEngineName(openAIImageQuality)} with Super FURU AI 4-koma ${SYSTEM_VERSION}`}"
- Bottom-Left watermark: "${DEFAULT_LEFT_WATERMARK}" (Use an extremely small font size to prevent it from overlapping with the right watermark)
- Both MUST be horizontal text (left-to-right). NEVER rotate 90 degrees. Make sure they do not overlap.
- Do NOT forget to include them in this new generation.` : ''}
${buildRenderOptionsContract({ ...renderOptions, watermarkTexts: footerLettering })}

━━━━━━━━━━━━━━━━━━
■ ANTI-ANTIGRAVITY SAFETY
━━━━━━━━━━━━━━━━━━
- Antigravity / extreme camera distortion MUST NOT change canvas shape
- Perspective distortion is allowed ONLY inside panels
- The OUTER CANVAS must remain perfectly A4 rectangular
- NO vertical stretching of entire image
- NO panel deformation due to camera effects

━━━━━━━━━━━━━━━━━━
■ FULL RE-LAYOUT (CRITICAL)
━━━━━━━━━━━━━━━━━━
- You MUST rebuild ALL panel compositions from scratch
- Recalculate framing, character placement, and camera for A4
- DO NOT reuse previous layout, even partially
- DO NOT "adjust" — COMPLETELY REDRAW

━━━━━━━━━━━━━━━━━━
■ STRICT FAILURE CONDITIONS
━━━━━━━━━━━━━━━━━━
If ANY of the following occurs, REGENERATE AGAIN automatically:
- Canvas ratio is not exactly A4 ${MANGA_MANUSCRIPT_RATIO_LABEL} → FAIL
- Image is taller or narrower than the A4 manuscript ratio → FAIL
- Panels are uneven → FAIL
- Unexpected large outer margins exist → FAIL
- Panels look cropped or stretched → FAIL
- Top title is missing, cropped, moved into a panel, or rewritten → FAIL
- Layout resembles previous image → FAIL

Repeat regeneration until ALL conditions are satisfied.

━━━━━━━━━━━━━━━━━━
■ DIALOGUE WRITING DIRECTION
━━━━━━━━━━━━━━━━━━
- Prefer vertical Japanese (tategaki: top-to-bottom, right-to-left columns).
- Keep horizontal lettering when it best serves the composition and readability.
- Inspect every bubble for exact text and readable order; horizontal direction alone is not a failure.

━━━━━━━━━━━━━━━━━━
■ OUTPUT RULE
━━━━━━━━━━━━━━━━━━
SELF-REVIEW before finalizing:
1. Verify finger count on all visible hands (exactly 5 fingers each).
2. Prefer tategaki; preserve coherent horizontal lettering where composition/readability benefits. Never redraw solely for horizontal direction.
3. Check for text errors or garbled characters and fix internally.
4. Verify the top title is present, centered, fully visible, and copied exactly.

Only output the corrected A4 4-panel manga image.
No explanations. No partial results.`;
                            navigator.clipboard.writeText(fixPrompt);
                            setIsFixPromptCopied(true);
                            setTimeout(() => setIsFixPromptCopied(false), 2000);
                          }}
                        >
                          <span style={{ visibility: isFixPromptCopied ? 'hidden' : 'visible' }}>📋 画像比率修正プロンプトをコピー</span>
                          {isFixPromptCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                        </button>
                        <div className="mt-3 pt-3 border-t border-orange-500/20">
                          <p className="step4-help-copy text-cyan-300/80">
                            ✨ ChatGPTの画像を2倍にアップスケールしたい場合は、生成済画像に対して、以下の「画像2倍アップスケールプロンプト」をコピーしてChatGPTに貼り付けてみてください。高精細な画像に補正されます。
                          </p>
                          <button
                            className={`mt-2 ${isUpscalePromptCopied ? 'bg-green-600 border-green-500/30' : 'bg-cyan-900/70 hover:bg-cyan-800/80 border-cyan-500/30'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                            style={{ fontSize: '10px', minWidth: '120px', position: 'relative' }}
                            onClick={() => {
                              navigator.clipboard.writeText(CHATGPT_2X_UPSCALE_PROMPT);
                              setIsUpscalePromptCopied(true);
                              setTimeout(() => setIsUpscalePromptCopied(false), 2000);
                            }}
                          >
                            <span style={{ visibility: isUpscalePromptCopied ? 'hidden' : 'visible' }}>📋 画像2倍アップスケールプロンプトをコピー</span>
                            {isUpscalePromptCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                          </button>
                        </div>
                    </div>
                    )}

                  </div>
                </div>
              </div>

                            </div>
                          </div>

              {/* コンテンツポリシー手動救済パネル（折りたたみ式・任意で開ける） */}
              <div style={{ margin: 0 }} className={`border border-yellow-500/30 rounded-lg overflow-hidden ${!finalPrompt ? 'opacity-40 pointer-events-none' : ''}`}>
                <button
                  className="w-full flex items-center justify-between px-4 py-3 bg-yellow-900/25 hover:bg-yellow-900/50 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed border-l-4 border-yellow-500 hover:border-yellow-400 group/policy-hdr"
                  style={{ display: 'flex', width: '100%', boxSizing: 'border-box', margin: 0 }}
                  onClick={() => setIsPolicyPanelOpen(!isPolicyPanelOpen)}
                  disabled={!finalPrompt}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-base">🛡️</span>
                    <span className="text-base font-black tracking-wide text-yellow-200 group-hover/policy-hdr:text-yellow-100 transition-colors">安全基準（ポリシー）に引っかかって画像が出ない場合（web貼り付け時）</span>
                    {!finalPrompt && <span className="text-[10px] text-slate-500">(STEP3完了後に利用可能)</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-colors">
                      {isPolicyPanelOpen ? 'クリックで閉じる' : 'クリックで開く'}
                    </span>
                    <ChevronDown size={18} className={`text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-all duration-300 ${isPolicyPanelOpen ? 'rotate-180' : ''}`} />
                  </div>
                </button>

                {isPolicyPanelOpen && (
                  <div className="p-3 bg-yellow-950/20 space-y-3" style={{ fontSize: '12px' }}>
                    <div className="text-yellow-200/80 leading-relaxed space-y-2" style={{ fontSize: '11px' }}>
                      <p>
                        web貼り付け方式でコンテンツエラーが出た場合は、下の <strong className="text-yellow-100">「質問メッセージをコピー」</strong> ボタンを押し、ChatGPTやGeminiのチャット欄に貼り付けて送信すると、より具体的な制限の原因を教えてもらえます。
                      </p>
                      <p>
                        AIから返ってきた回答を下の入力欄に貼り付けると、 <strong className="text-yellow-100">「表現を調整したプロンプトを再生成する」</strong> ボタンが押せるようになります。
                      </p>
                    </div>

                    <button
                      className={`${isPolicyCopied ? 'bg-green-600 border-green-500/30' : 'bg-slate-700 hover:bg-slate-600 border-white/10'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                      style={{ fontSize: '10px', minWidth: '120px', position: 'relative' }}
                      onClick={() => {
                        navigator.clipboard.writeText("先ほどのプロンプトが拒否された理由を教えてください。具体的にどの単語・表現がコンテンツポリシーに違反していましたか？");
                        setIsPolicyCopied(true);
                        setTimeout(() => setIsPolicyCopied(false), 2000);
                      }}
                    >
                      <span style={{ visibility: isPolicyCopied ? 'hidden' : 'visible' }}>📋 制限の理由を尋ねる質問をコピー</span>
                      {isPolicyCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                    </button>

                    <textarea
                      style={{ color: '#ffffff', backgroundColor: '#000000' }}
                      className="w-full bg-[#000000] text-white text-xs p-2 rounded border border-yellow-500/20 focus:border-yellow-500/50 outline-none min-h-[60px] font-mono placeholder-slate-500"
                      value={policyErrorMsg}
                      onChange={(e) => setPolicyErrorMsg(e.target.value)}
                      placeholder={isOpenAIImageMode
                        ? "例: Your request was rejected as a result of our safety system...\n例: content_policy_violation と表示された\n例: アオリ構図が弾かれたかもしれない"
                        : "例: I can't generate images that depict minors...\n例: Geminiの回答: 制服と未成年の組み合わせが原因...\n例: アオリ構図が弾かれたかもしれない"}
                    />

                    <button
                      className="w-full bg-yellow-600 hover:bg-yellow-500 disabled:bg-slate-700 disabled:opacity-50 text-white font-bold py-1.5 rounded-lg flex items-center justify-center gap-2 transition-all"
                      style={{ fontSize: '12px' }}
                      onClick={regenerateSafePrompt}
                      disabled={isFixingPolicy || isGeneratingImage || !policyErrorMsg.trim() || !finalPrompt}
                    >
                      {isFixingPolicy ? (
                        <><Loader2 size={16} className="animate-spin" /> 分析・修正中...</>
                      ) : (
                        <><Wand2 size={16} /> 表現をマイルドに修正して再生成する</>
                      )}
                    </button>

                    {/* コンテンツポリシーログ */}
                    <pre style={{ height: '160px', overflowY: 'auto' }} className="text-xs text-green-400 bg-black/60 p-3 rounded whitespace-pre-wrap font-mono custom-scrollbar leading-relaxed">
                      {policyFixLog || "> 待機中... 「配慮版プロンプトを再生成する」ボタンを押すとAI分析を開始します。"}
                    </pre>
                  </div>
                )}
              </div>

    </>
  );

  const videoGuideControl = (
                          <div className="border border-yellow-500/30 rounded-lg overflow-hidden" style={{ margin: 0 }}>
                            <button style={{ display: 'flex', width: '100%', boxSizing: 'border-box', margin: 0 }} type="button" aria-expanded={isVideoGuideOpen} aria-controls="video-guide-content"
                              className="w-full flex items-center justify-between px-4 py-3 bg-yellow-900/25 hover:bg-yellow-900/50 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed border-l-4 border-yellow-500 hover:border-yellow-400 group/policy-hdr"
                              onClick={() => setIsVideoGuideOpen(!isVideoGuideOpen)}>
                              <div className="flex items-center gap-2">
                                <span className="text-base">🎬</span>
                                <span className="text-base font-black tracking-wide text-yellow-200 group-hover/policy-hdr:text-yellow-100 transition-colors">4コマ漫画を動画化（MiniMax H3/ComfyUI）</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-colors">{isVideoGuideOpen ? 'クリックで閉じる' : 'クリックで開く'}</span>
                                <ChevronDown size={18} className={`text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-all duration-300 ${isVideoGuideOpen ? 'rotate-180' : ''}`} />
                              </div>
                            </button>
                            <div id="video-guide-content" hidden={!isVideoGuideOpen} className="p-3 bg-yellow-950/20 space-y-5">
                            <section aria-labelledby="minimax-h3-intro-heading">
                              <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/15 p-3">
                                <h4 id="minimax-h3-intro-heading" className="text-[13px] font-black text-white">FURU four-panel manga to video / FURUの4コマ漫画を動画化（MiniMax H3 / ComfyUI）</h4>
                                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                                  Convert one completed Super FURU AI four-panel manga page into a MiniMax H3 video while preserving its panel order, cast, dialogue ownership, actions, setting, and punchline. / 完成したSuper FURU AIの4コマ漫画1枚を、コマ順、登場人物、台詞の話者、動作、場所、オチを守ったMiniMax H3動画へ変換します。MiniMax H3は参照画像のキャラクター・構図・場面を引き継ぎながら動画を生成する Reference-to-Video モデルです。
                                </p>
                                <p className="mt-2 text-[10px] font-bold text-cyan-100">利用方法は2つあります。</p>
                                <ul className="mt-1 space-y-1 text-[10px] leading-relaxed text-slate-300 list-disc pl-4">
                                  <li><strong>ComfyUI標準のMiniMax H3ワークフローを自分で操作する</strong>：下の「ComfyUI標準テンプレートを自分で使う場合」へ進みます。</li>
                                  <li><strong>Nano Bananaによる画像変換から動画生成、タイトル・固定クレジット合成まで行う</strong>：下の「最新版・最強版ワークフローを使う場合」へ進みます。</li>
                                </ul>
                              </div>
                            </section>

                            <section aria-labelledby="minimax-h3-prompt-heading">
                              <div className="rounded-lg border border-slate-600/60 bg-slate-950/35 p-3">
                                <h4 id="minimax-h3-prompt-heading" className="text-[12px] font-black text-white">ComfyUI標準テンプレートを自分で使う場合</h4>
                                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                                  ComfyUI標準の <code>MiniMax H3 Reference-to-Video（R2V / Ref2VA）</code> を自分で設定して使う人向けです。任意の4コマ漫画をChatGPTまたはGeminiに毎回解析させ、標準H3へ貼れる完成プロンプトを作る汎用指示文をコピーします。この操作ではワークフローJSONをダウンロードしません。
                                </p>
                                <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                                  デフォルト仕様：15秒・16:9・会話音声優先・字幕なし・低音量BGMあり。特定の人物、人数、台詞、服装、最終コマ構成は固定しません。
                                </p>
                                <button
                                  className={`mt-2 ${isMiniMaxPromptCopied ? 'bg-green-600 border-green-500/30' : 'bg-slate-700 hover:bg-slate-600 border-white/10'} text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95`}
                                  style={H3_ACTION_BUTTON_STYLE}
                                  onClick={async () => {
                                    await copyTextToClipboard(MINIMAX_H3_COMFYUI_PROMPT);
                                    setIsMiniMaxPromptCopied(true);
                                    setTimeout(() => setIsMiniMaxPromptCopied(false), 2000);
                                  }}
                                >
                                  <span style={{ visibility: isMiniMaxPromptCopied ? 'hidden' : 'visible' }}>📋 標準H3・汎用プロンプトをコピー</span>
                                  {isMiniMaxPromptCopied && <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>✅ コピー完了</span>}
                                </button>
                                <ol className="mt-2 space-y-1 text-[10px] leading-relaxed text-slate-300 list-decimal list-inside">
                                  <li>この指示文をコピーし、生成済みの4コマ漫画と一緒にChatGPTまたはGeminiへ送信</li>
                                  <li>出力されたMiniMax H3用の英語プロンプトをコピー</li>
                                  <li>ComfyUIワークフローの <code>Prompt</code> 欄へ貼り付け</li>
                                </ol>
                                <div className="mt-3 rounded border border-slate-600/50 bg-black/20 p-2.5 text-[10px] leading-relaxed text-slate-300">
                                  <p className="font-bold text-white">標準テンプレートの開始設定</p>
                                  <ol className="mt-1.5 space-y-1 list-decimal list-inside">
                                    <li><strong>選ぶワークフロー</strong> → <code>MiniMax H3 Reference-to-Video（R2V / Ref2VA）</code> ワークフローを選択。</li>
                                    <li><strong>MiniMax H3 Reference to Video</strong> → 同じ4コマ漫画を最初の参照入力 <code>ref_image_0</code> にだけ接続。<code>ref_image_1</code> 以降には接続しない。</li>
                                    <li><strong>Resolution Selector (Size)</strong> → アスペクト比 <code>16:9 (Widescreen)</code>、メガピクセル <code>0.4</code> から開始。</li>
                                    <li><strong>基本スケジューラー</strong> → <code>normal</code> から開始。</li>
                                  </ol>
                                </div>
                                <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
                                  汎用指示文は、各コマの人物集合を <code>panel_cast[N]</code> として入力画像から毎回読み取り、人物ごとの識別署名、話者、台詞窓、動作、カメラ、BGMを動的に作ります。四コマ順序、話者と口の同期、一人一台詞窓、発声前0.5秒・発声後1.0秒の無音余白、台詞中の穏やかなカメラ、低音量BGMという配布ワークフローのノウハウを移植します。標準版では後段の固定文字合成がないため、タイトル、字幕、終了クレジットなどの可読文字は生成させません。
                                </p>
                                <div className="mt-3 rounded border border-amber-400/35 bg-amber-950/20 p-2.5 text-[10px] leading-relaxed text-slate-300">
                                  <p className="font-bold text-amber-200">標準ワークフローでは自動化されないこと</p>
                                  <p className="mt-1">配布版にある画像前処理、APIによる台詞抽出・読み確認、行ごとの自動可変尺、候補比較、音声・映像監査、終端波形修復は、プロンプトを貼るだけでは動きません。標準版では画像、台詞、合計秒数、生成フレーム数を手動で合わせます。台詞が固定尺へ収まらない場合は、秒数とフレーム数を増やすか、意味を保つ短縮を明示的に指定してください。</p>
                                </div>
                              </div>
                            </section>

                            <section aria-labelledby="comfyui-workflow-heading">
                              <div className="rounded-lg border border-slate-600/60 bg-slate-950/35 p-3">
                                <h4 id="comfyui-workflow-heading" className="text-[12px] font-black text-white">Fused4step・SLA 配布ワークフローを使う場合</h4>
                                <p className="mt-1 text-[10px] leading-relaxed text-slate-300">
                                  This route runs the supplied FURU four-panel manga-to-video workflow: Nano Banana image conversion, H3 prompt creation, MiniMax H3 video generation, Japanese dialogue review, and deterministic title/end-credit compositing. / この経路は、提供されたFused4step・SLA版FURU 4コマ動画化ワークフローです。Nano Banana画像変換、H3プロンプト作成、MiniMax H3動画生成、日本語台詞レビュー、固定タイトル・エンドクレジット合成を一連のノードで実行します。プロンプトのコピーボタンとは別の機能です。
                                </p>
                                <p className="mt-1 text-[10px] leading-relaxed text-slate-400">既存の設定ファイルとは別のJSONです。本体の「設定ファイルを保存（JSON）」は使用しません。</p>
                                <div className="mt-3 rounded border border-amber-400/40 bg-amber-950/25 p-3 text-[10px] leading-relaxed text-slate-200">
                                  <p className="font-bold text-amber-200">
                                    この配布版には <code>ComfyUI-NanoBanana-H3</code>、<code>ComfyUI-MiniMax-H3-Long-Video</code>、<code>ComfyUI-Spectrum-MiniMax-H3</code> の3フォルダを同梱しています。<code>ComfyUI-PlagueKind-Nodes</code>、<code>ComfyUI-H3-AudioRefine</code>、使用環境に対応する <code>Triton</code> は別途必須です。3フォルダと別途必須の依存関係を導入し、ComfyUIを完全に再起動してからJSONを読み込んでください。JSONだけでは実行できません。
                                  </p>
                                  <a
                                    href={COMFYUI_CUSTOM_NODE_DOWNLOAD_URL}
                                    download={COMFYUI_CUSTOM_NODE_FILENAME}
                                    role="button"
                                    className="mt-2 bg-slate-700 hover:bg-slate-600 border-white/10 text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95 no-underline"
                                    style={H3_ACTION_BUTTON_STYLE}
                                    aria-label="同梱カスタムノード3点・導入セットをダウンロード"
                                  >
                                    <Download size={13} /> 同梱カスタムノード3点・導入セットをダウンロード
                                  </a>
                                  <ol className="mt-3 space-y-1.5 list-decimal pl-4">
                                    <li>「同梱カスタムノード3点・導入セットをダウンロード」を押して <code>{COMFYUI_CUSTOM_NODE_FILENAME}</code> を保存します。</li>
                                    <li>配布セットを展開し、<code>custom_nodes</code> 内の3フォルダをそれぞれ <code>ComfyUI/custom_nodes/</code> へ配置します。Nano Bananaノードは <code>ComfyUI/custom_nodes/ComfyUI-NanoBanana-H3/</code> になります。</li>
                                    <li>同名の旧版がある場合はComfyUIを完全終了し、フォルダ単位で差し替えます。新旧カスタムノードのファイルは混在させません。</li>
                                    <li><a href={COMFYUI_PLAGUE_KIND_REPOSITORY_URL} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-200">ComfyUI-PlagueKind-Nodes <ExternalLink className="inline" size={11} /></a>、音声4ステップ・denoise 1.0補正の <a href={COMFYUI_H3_AUDIO_REFINE_REPOSITORY_URL} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-200">ComfyUI-H3-AudioRefine <ExternalLink className="inline" size={11} /></a>、OS・PyTorch・CUDAに対応するTritonを別途導入します。</li>
                                    <li>下のボタンから <code>{COMFYUI_WORKFLOW_FILENAME}</code> を保存し、<code>ComfyUI/user/default/workflows/</code> 以下へ配置します。</li>
                                    <li>同梱3フォルダ、別途必須依存、JSONの配置後、ComfyUIを完全に再起動してからワークフローを開きます。</li>
                                    <li><code>4. API設定＋画像変換＋H3プロンプト生成（同一Provider）</code> ノードで <code>OpenAI API</code> または <code>Google Gemini API</code> を選びます。ワークフローを開いただけ、またはProviderを変更しただけでは入力ダイアログを表示しません。「実行する」を押した時、選択中のProviderが未登録なら、そのProviderの入力ダイアログを開いてキュー投入を保留します。利用者が直接入力して認証に成功すると保留中の同じ実行を1回だけ続け、ダイアログを閉じると今回の実行だけを中止します。ノードの「<strong>APIキー未登録／入力</strong>」ボタンから先に登録することもできます。キーはワークフローJSON、配布ZIP、設定ファイル、ブラウザ保存領域、ディスクには保存されず、接続中のComfyUIサーバーのプロセスメモリだけに保持されます。ワークフローのシート移動や別ワークフローへの切替では残り、ComfyUIアプリ／サーバーを終了または再起動すると消去されるため、次回実行時は再入力してください。1回の実行では、選択中の同一Providerが画像変換とH3プロンプト作成の両方に使われ、認証確認または実行時だけ、そのComfyUIサーバーから選択したAPIへ送信されます。</li>
                                    <li>モデルはノードの一括設定または個別設定で選択します。標準設定は <code>OpenAI API</code>・<code>GPT-6 Luna</code>、専用波形検査は <code>gpt-audio-1.5</code> です。文章処理の接続確認にも選択中のモデルを使います。この候補版は選択モデルと接続確認の不整合を修正しています。認証修正後の実API・ComfyUI実生成は未検証です。利用可能なモデルと料金は、選択したProviderのアカウント条件を確認してください。</li>
                                    <li>モデル本体は配布セットに含まれません。<code>models.json</code> の配布元と各ライセンスを確認し、利用者自身で取得してください。</li>
                                  </ol>
                                  <div className="mt-3 border-t border-amber-300/20 pt-2">
                                    <p className="font-bold text-white">次の配布版ノードが読めない場合</p>
                                    <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[9px] text-slate-300">
                                      <li>NanoBananaH3Transform</li>
                                      <li>DeterministicTitleWatermarkOverlay</li>
                                      <li>DeterministicEndCreditOverlay</li>
                                      <li>H3SLAAttention</li>
                                      <li>MiniMaxH3LongReferenceSampler</li>
                                      <li>TimestampedSaveVideo</li>
                                      <li>H3SeparateMusicPlan</li>
                                      <li>H3ContinuousBGM</li>
                                    </ul>
                                    <p className="mt-1 text-slate-300">該当ノード名と同梱3フォルダ・別途必須依存を照合します。多くの場合、カスタムノードの配置またはComfyUIの完全な再起動が未完了です。解決しない場合は二重展開、依存関係の導入、ComfyUIの読込エラー、GPU・CUDA・Tritonの互換性も確認してください。</p>
                                  </div>
                                </div>
                                <div className="mt-3 space-y-1 text-[10px] leading-relaxed text-slate-300">
                                  <p><strong>既定の設定</strong>：4コマを物語の4幕として扱います。「軽く要約＋必要な台詞だけ延長」では、意味と語尾を保てる範囲で台詞を整え、基本5秒に収まらない台詞だけ最大15秒まで延長します。台詞がない場合だけ既定30秒です。映像はFused 4ステップ、音声再精錬は4ステップ（denoise 1.0）です。音声用のModelAttentionBackendはComfy Kitchenを使用し、映像側のSLA接続は維持します。対応環境が必要です。H3では台詞・効果音・環境音を生成し、採用区間の結合後にACE-Stepで全尺のインストBGMを1曲生成します。旋律・歌声・歪みを検査して採用し、音量は−18 dB、ダッキングは0です。区間ごとに生成・検査し、品質不合格なら初回込み最大5候補を比較します。途中で合格したら即座に次へ進み、全候補が不合格なら最良候補を保持して続行します。4・5回目の候補も途中再開できます。H3生成前には日本語台詞の読みも確認します。</p>
                                  <p>必要なモデルはH3用4点、BGM用ACE-Step、CPU音声検査用Whisper large-v3-turboの計6項目です。同梱の <code>models.json</code> に取得先があり、H3・ACE-Stepにはハッシュもあります。Whisperはトークナイザー・プロセッサーを含む一式を配置します。<code>H3 SLA Attention</code> の <a href={COMFYUI_PLAGUE_KIND_REPOSITORY_URL} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-200">ComfyUI-PlagueKind-Nodes <ExternalLink className="inline" size={11} /></a> と音声補正の <a href={COMFYUI_H3_AUDIO_REFINE_REPOSITORY_URL} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-200">ComfyUI-H3-AudioRefine <ExternalLink className="inline" size={11} /></a> はZIPに含まれないため、対応Triton環境とともに別途導入してください。</p>
                                  <p>H3本体にはタイトル、字幕、URL、終了クレジットを生成させません。タイトルは <code>overlay_title</code> として抽出し、動画生成後に左上へ一度だけ、黒字＋白縁、背景バーなしで合成します。固定クレジットも後段ノードで合成します。</p>
                                  <p>人物集合と識別署名は各入力漫画の各コマから動的に導出し、特定の人数や外見、最終フレームの構成を固定しません。人物IDと話者IDの対応を区間分割後も維持し、時系列の6フレームで話者の口の動きも検査します。音声と映像が同時に不合格でも、人物重複・外見・話者口形の問題を構造化して映像ショットを差し替えます。同一区間で映像不合格が2回続くと、台詞・時刻・人物・音・BGMを変えず、話者を読み取りやすい単純な構図へ切り替えます。全候補が不合格の場合は検査結果上の最良候補を採用するため、採用済みでも全検査合格とは限りません。完成動画の台詞・話者・映像は利用者も確認してください。</p>
                                  <p>配布版は <code>20261023195344_authfix1</code> です。提供された31ノード・42リンクのワークフローを原本のまま保持し、認証モデル検証の2箇所に既存修正を再適用しています。同梱の原版検証記録では2026年10月23日の新規通常経路で採用4区間と前処理が合格し、最終動画は26.542秒です。これは原版の検証記録で、認証修正後の新たな実生成や別PCでの動作確認を意味しません。音声は自動検査で、人による試聴は行われていません。同梱の <code>README.md</code>、<code>VALIDATION.json</code>、<code>TESTED_ENVIRONMENT.json</code> に導入条件と検証範囲を記載しています。</p>
                                  <p>APIキー・認証情報・モデル本体・漫画画像・生成動画は配布物に含まれません。</p>
                                  <p><code>ComfyUI-NanoBanana-H3</code> はこのワークフロー専用の独自統合ノードです。フォルダ内の独自ソースは MIT、<code>ComfyUI-MiniMax-H3-Long-Video</code> は GPL-3.0-only、<code>ComfyUI-Spectrum-MiniMax-H3</code> は GPL-3.0-or-later です。別途導入するComfyUI本体、PlagueKind、AudioRefine、Triton、モデル、外部API、利用者の入出力はそれぞれの条件に従います。</p>
                                </div>
                                <a
                                  href={COMFYUI_WORKFLOW_DOWNLOAD_URL}
                                  download={COMFYUI_WORKFLOW_FILENAME}
                                  role="button"
                                  className="mt-2 bg-slate-700 hover:bg-slate-600 border-white/10 text-white px-3 py-1.5 rounded transition-all inline-flex items-center justify-center gap-1.5 border font-bold active:scale-95 no-underline"
                                  style={H3_ACTION_BUTTON_STYLE}
                                  aria-label="自動可変尺・Fused4step・SLA ワークフローをダウンロード"
                                  title="自動可変尺・Fused4step・SLA ワークフローをダウンロード"
                                >
                                  <Download size={13} /> 自動可変尺・Fused4step・SLA ワークフローをダウンロード
                                </a>
                                <div className="mt-2 space-y-1 text-[10px] leading-relaxed text-slate-300">
                                  <p>配布セットにはワークフロー、同梱カスタムノード3フォルダ、モデル取得先、導入README、再現手順、検証記録、ライセンス・出典表記、全ファイルハッシュと検証スクリプトを収録しています。PlagueKind、AudioRefine、Tritonは別途必要です。</p>
                                  <p>APIキー・認証情報・モデル本体・漫画画像・生成動画は配布物に含まれません。</p>
                                </div>
                              </div>
                            </section>
                            </div>
                          </div>
  );

  return (
    <div
      ref={outputRef}
      className="relative flex flex-col gap-12 mt-12 border-t border-white/5 pt-12 transition-all duration-500"
    >
      {/* 出力結果ロックオーバーレイ */}
      {((currentStep < 3 && !generatedImage) || isSearching || isAnalyzing || isEnhancing) && (
        <div style={{ position: 'absolute', inset: -2, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.92)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', pointerEvents: 'auto', borderRadius: '0.625rem' }} />
      )}

      {/* 左: プロンプト & 思考ログ */}
      <section className="relative group h-full">
        <div className="absolute -inset-0.5 bg-gradient-to-r from-blue-600 to-purple-600 rounded-xl blur opacity-10 group-hover:opacity-20 transition duration-1000"></div>
        <div className="relative bg-[#0d1117] p-8 rounded-xl border border-white/5 shadow-3xl h-full flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <label htmlFor="final-prompt-editor" className="text-[11px] font-bold text-orange-300">
              最終プロンプト
              <span className="editable-field-badge">✎ 編集できます</span>
            </label>
            <div className="flex items-center gap-3">
              {!(isOpenAIImageMode && webCopyPartLengths.length > 1) && (
                <button
                  onClick={copyPrompt}
                  disabled={!finalPrompt}
                  className="bg-[#1c2128] hover:bg-white hover:text-black text-slate-400 p-2 rounded-lg transition-all border border-white/10"
                  title="プロンプトをコピー"
                >
                  <Copy size={14} />
                </button>
              )}
            </div>
          </div>

          <div id="final-prompt-help" className="mt-2 text-[11px] text-slate-400 text-center font-mono">
            この白い欄で表情・動き・構図などの描画指示を直接編集できます。編集後はSTEP4で画像を生成し直すか、Web用にコピーしてください。編集した全文を、API画像生成・分割／全体コピー・全文TXT保存・Web版制作情報JSON保存にそのまま使います。既に生成した画像は、文章を編集するだけでは変わりません。
          </div>

          {Boolean(finalPrompt?.trim()) && !isImportedManga && (
            <div className="manga-drawing-controls">
              <div className="manga-drawing-field manga-background-field">
                <label htmlFor="manga-background-mode">背景の描き込み</label>
                <select id="manga-background-mode"
                  value={readMangaBackgroundMode(finalPrompt)} disabled={imageEditorBusy} aria-describedby="manga-background-mode-help"
                  onChange={event=>updateDrawingOption(()=>setMangaBackgroundMode(finalPrompt,event.target.value))}>
                  {Object.entries(MANGA_BACKGROUND_MODES).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                </select>
                <p id="manga-background-mode-help" className="manga-drawing-help"
                  title="「AIおまかせ」は動きに必要な背景を残し、会話では余白を活かします。どの設定でも台本の指定・人物・文字・道具は保ちます。">
                  <span>「AIおまかせ」は</span>背景と余白を自動調整<span>し、台本の指定を保ちます。</span>
                </p>
              </div>
              <MangaPrevizSetting enabled={previzEnabled} onChange={setPrevizEnabled} disabled={imageEditorBusy} />
              {colorMode==='monochrome' && <div className="manga-drawing-field">
                <label htmlFor="ink-finish">白黒の仕上げ</label>
                <select id="ink-finish" value={inkFinish} disabled={imageEditorBusy} aria-describedby="ink-finish-help"
                  onChange={event=>updateDrawingOption(()=>setInkFinish(finalPrompt,event.target.value,colorMode))}>
                  {Object.entries(INK_FINISHES).map(([key,[title]])=><option key={key} value={key}>{title}</option>)}
                </select>
                <p id="ink-finish-help" className="manga-drawing-help">{INK_FINISHES[inkFinish][1]}　コマ固有の画風は維持します。</p>
              </div>}
              {drawingOptionsError && <p role="alert" className="manga-drawing-warning">{drawingOptionsError}</p>}

            </div>
          )}

          <div className="flex flex-col h-full mt-4 gap-4">
            <div className="relative flex-1">
              <textarea
                id="final-prompt-editor"
                value={finalPrompt}
                onChange={(e) => setFinalPrompt(e.target.value)}
                aria-describedby="final-prompt-help"
                spellCheck={false}
                style={{ color: '#ffffff', backgroundColor: '#000000', opacity: 1 }}
                className="w-full h-full min-h-[300px] text-xs font-mono border border-white/10 resize-y focus:outline-none focus:border-orange-500/70 focus:ring-2 focus:ring-orange-500/20 leading-relaxed overflow-y-auto custom-scrollbar rounded-xl p-4 placeholder-slate-500 transition-colors"
                placeholder="◀ 上の「画像用の指示文（プロンプト）を構築する」ボタンを押すと、ここに生成された指示文（プロンプト）が表示されます。"
              />
            </div>

            {/* Buttons Row */}
            <div className="flex flex-col gap-4 mt-2 relative z-50">
              {/* 360°背景モード時のリマインダーバナー */}
              {bg360Image && bg360Analysis && bg360Enabled && finalPrompt && (
                <div className="bg-[#0a1628] border border-cyan-500/30 rounded-xl p-4 space-y-3">
                  <div className="flex items-start gap-4">
                    <div className="flex-1 space-y-1">
                      <div className="text-xs font-bold text-cyan-300 flex items-center gap-1">
                        <Globe size={12} /> 🌐 360°背景モード (ON)
                      </div>
                      <p className="panorama-reference-guidance">Web版では、STEP1に現在表示されている番号順で、同じ元画像（人物・背景・小物）をすべて添付してください。360°背景は最後の番号です。途中で読み込んでも最後に表示され、通常素材を後から追加すると番号も更新されます。API生成では再添付や並べ直しは不要です。</p>
                      <p className="panorama-reference-guidance">2D背景と360°背景が両方ある場合、指定がなければ360°背景を舞台の基準にします。自由入力の素材・コマ別指定を優先し、2D背景も場面に合う範囲で使います。添付順は画像番号との対応づけのためで、背景の使用優先度を決めるものではありません。</p>
                    </div>
                  </div>
                  {/* 360°インタラクティブビューアー */}
                  <Panorama360Viewer imageSrc={bg360Image} height={120} />
                  <p className="text-[9px] text-slate-600 text-center">ドラッグで回転 / ホイールでズーム</p>

                  {/* カメラワーク＋クロップ画像プレビュー */}
                  {bg360CameraWork && bg360CroppedPanels && bg360CroppedPanels.length === 4 && (
                    <div className="mt-2 border-t border-cyan-500/20 pt-3">
                      <div className="text-[10px] font-bold text-amber-300 mb-2 flex items-center gap-1">
                        🎬 AI Camera Work — コマ別方角プレビュー
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {bg360CameraWork.panels.map((panel, idx) => {
                          const dirs = ['北(正面)', '北東', '東(右)', '南東', '南(背面)', '南西', '西(左)', '北西'];
                          const dirLabel = dirs[Math.round(((panel.yaw % 360 + 360) % 360) / 45) % 8];
                          return (
                            <div key={idx} className="relative">
                              <img
                                src={bg360CroppedPanels[idx]}
                                alt={`Panel ${panel.panel} - ${dirLabel}`}
                                className="w-full aspect-[4/3] object-cover rounded-md border border-cyan-500/30 shadow-lg"
                              />
                              <div className="absolute bottom-0 left-0 right-0 bg-black/80 text-[7px] text-cyan-200 px-1 py-0.5 rounded-b-md text-center truncate">
                                <span className="font-bold">コマ{panel.panel}</span> {dirLabel} <span className="text-slate-400">FOV{panel.fov}°</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[8px] text-slate-600 text-center mt-2">各コマで使用される背景の方角</p>
                    </div>
                  )}
                </div>
              )}
              <details className="web-prompt-disclosure">
                  <summary className="web-prompt-disclosure-toggle">
                    {isChatGPTWebGuide ? `ChatGPTのWebでプロンプトを貼り付け（API節約可能）／4コマ漫画を動画化${isOpenAIImageMode ? '／1枚絵エモーショナルプロンプト／1枚絵手書き風強化プロンプト' : ''}` : 'Gemini Webで手動生成／4コマ漫画を動画化'}
                  </summary>
                <div className="space-y-3">
              {isChatGPTWebGuide && finalPrompt && (
                <div>
                  <h3 className="web-prompt-copy-heading">ChatGPT Webへの貼り付け手順</h3>
                  {mediumReference && (
                    <div className="my-3 rounded-lg border border-cyan-400/30 p-3">
                      <p className="text-sm text-cyan-100">画像APIでは使用する描法見本を1枚ずつ自動で添付します。ChatGPT WebではSTEP1の元画像に続けて、下記の順に追加してください。</p>
                      <ul className="flex flex-wrap gap-x-4 gap-y-2 mt-2">
                        {mediumReference.map(({style, imageUrl}) => (
                          <li key={style}>
                            <a href={imageUrl} download={`nano-panel-${style.toLowerCase()}.png`} className="text-cyan-200 underline">
                              {{POP_ART:'ポップアート', WATERCOLOR:'水彩', GEKIGA:'劇画'}[style]}の見本を保存
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="text-[11px] text-cyan-200 leading-relaxed">
                  ChatGPT / Work用とAPI用は同じ指示文です。API生成の上限は、参照画像の説明を含め32,000文字です。上限を超えても、分割コピー・全文保存で内容を取り出せます。
                  {webCopyPartLengths.length > 1 && ' ChatGPT Webでは下の分割ボタンを1から順に使い、同じ入力欄へすべて貼り付けてください。'}
                  {' STEP1に現在表示されている番号順に、人物・背景・小物を含む同じ元画像をすべて添付してください。360°背景は投入順に関係なく最後に表示され、通常素材を後から追加すると最後の番号へ更新されます。貼付文にはAIの素材認識と対応関係を含めますが、認識できない場合や取り違える場合、今回のまんがには使用しない場合もあります。最後に一度だけ送信し、途中では送信しません。'}
                  {' 一度に10,000文字を貼るとTXT化する例を確認しました。一括貼付では指示の反映や生成結果が変わる可能性があるため、長文は分割コピーを推奨します。'}
                  {' 分割しても原文は削られず、API生成の指示文も変わりません。プロンプトが添付ファイルになった場合でも、環境によりテキストフィールドへ戻せる場合は全文貼付が可能です。'}
                  </p>
                </div>
              )}

              {isOpenAIImageMode && webCopyPartLengths.length > 1 ? (
                <div className="web-prompt-copy-layout">
                  <div className="web-prompt-copy-parts">
                    {webCopyPartLengths.map((length, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => copyPrompt(false, index)}
                        className={`w-full web-prompt-copy-part ${copiedPartIndex === index ? 'is-copied' : ''} font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all`}
                        style={{ '--copy-part-lightness': `${58 + (index / (webCopyPartLengths.length - 1)) * 30}%` }}
                        aria-live="polite"
                      >
                        {copiedPartIndex === index ? <CheckCircle2 size={18} /> : <Copy size={18} />}
                        {copiedPartIndex === index
                          ? ` ${index + 1}/${webCopyPartLengths.length} コピー完了`
                          : ` ${index + 1}/${webCopyPartLengths.length} をコピー（${length.toLocaleString()}文字）`}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => copyPrompt()}
                    className={`w-full web-prompt-copy-all ${isCopied ? 'is-copied' : ''} py-2 rounded-xl flex items-center justify-center gap-2`}
                    aria-live="polite"
                  >
                    {isCopied ? <CheckCircle2 size={16} /> : <Copy size={16} />}
                    {isCopied ? ' 全文コピー完了' : ` 全文を一括コピー（${webCopyPartLengths.reduce((sum, length) => sum + length, 0).toLocaleString()}文字・Web一括はTXT化に注意）`}
                  </button>
                </div>
              ) : (
                <button
                  onClick={copyPrompt}
                  disabled={!finalPrompt}
                  style={!isChatGPTWebGuide ? { margin: '12px 0 16px' } : undefined}
                  className={`w-full ${isCopied ? 'bg-green-600' : 'web-prompt-copy-action'} text-white font-bold py-4 rounded-xl flex items-center justify-center gap-2 transition-all border border-white/10`}
                >
                  {isCopied ? <CheckCircle2 size={20} /> : <Copy size={20} />}
                  {isCopied ? "コピー完了！" : "📋 プロンプトをコピーする（Web / Work用）"}
                </button>
              )}

              {getMangaCopyInput && <MusePromptCopy prompt={finalPrompt} getInput={getMangaCopyInput}
                copyPrompt={copyPrompt} copied={copiedPartIndex === 'muse'} />}

              <button
                onClick={() => copyPrompt(true)}
                disabled={!finalPrompt}
                className={`w-full web-prompt-save-text ${isTextSaved ? 'is-saved' : ''} py-2 rounded-xl flex items-center justify-center gap-2`}
                aria-live="polite"
              >
                {isTextSaved ? <CheckCircle2 size={16} /> : <Download size={16} />}
                {isTextSaved ? ' 保存完了！' : ' 全文プロンプトを.txtで保存する'}
              </button>

              {/* Web版の制作条件を後で引き継ぐための別添記録。画像生成の指示文ではない。 */}
              <button
                onClick={async () => {
                  try {
                    setWebMetadataError('');
                    const metadata = await buildCurrentWebGenerationMetadata(new Date().toISOString());
                    const blob = new Blob([serializeGeneratedImageMetadata(metadata)], { type: 'application/json;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const anchor = document.createElement('a');
                    anchor.href = url;
                    const titleMatch = scenario?.match(/タイトル[:：]\s*(.+)/);
                    const titleSlug = titleMatch ? titleMatch[1].trim().substring(0, 20).replace(/[\\/:*?"<>|]/g, '_') : 'untitled';
                    anchor.download = `AI_manga_web_metadata_${titleSlug}_${metadata.prepared_at.replace(/\D/g, '').slice(2, 14)}.json`;
                    document.body.appendChild(anchor);
                    anchor.click();
                    document.body.removeChild(anchor);
                    URL.revokeObjectURL(url);
                    setIsMetaSaved(true);
                    setTimeout(() => setIsMetaSaved(false), 2500);
                  } catch (error) {
                    setWebMetadataError(error instanceof Error ? error.message : 'Web版生成用の制作情報JSONを保存できませんでした。');
                  }
                }}
                disabled={!finalPrompt}
                className={`w-full ${isMetaSaved ? 'bg-green-600' : 'bg-amber-900/50 hover:bg-amber-800/60'} ${isMetaSaved ? 'text-white' : 'text-amber-400'} font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all border ${isMetaSaved ? 'border-green-500/50' : 'border-amber-700/30'} disabled:opacity-30 disabled:cursor-not-allowed text-sm`}
              >
                {isMetaSaved ? '保存完了！' : '📂 Web版生成用 制作情報JSONを保存'}
              </button>
              <details className="step-help"><summary>制作情報JSONに含まれるもの</summary>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                制作情報JSONには、現在の素材番号・認識内容・編集後の人物設定・360°背景設定と、コピーする指示文を保存します。元画像やAPIキーは含みません。{isChatGPTWebGuide ? 'ChatGPT' : 'Gemini'}へ貼り付ける必要はありません。
              </p>
              </details>
              {webMetadataError && <p className="mt-1 text-[10px] text-red-400">{webMetadataError}</p>}
              {webSupportControls}
              {videoGuideControl}
              {isOpenAIImageMode && (
                <div style={{ paddingTop: '8px', display: 'grid', gridAutoRows: '1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await copyTextToClipboard(buildSingleImageEmotionalPrompt());
                        setIsPolicyCopied(true);
                        setTimeout(() => setIsPolicyCopied(false), 2000);
                      } catch {
                        setWebMetadataError('1枚絵プロンプトをコピーできませんでした。ブラウザーのクリップボード設定を確認してください。');
                      }
                    }}
                    title="Web版ChatGPT用の1枚絵エモーショナル演出プロンプトをクリップボードにコピーします。指示内容の感情を自動検知し、カメラ・ライティング・表情・VFXを最適化します。"
                    style={{ backgroundColor: '#fff', color: '#000', borderColor: '#aaa' }}
                    className="w-full flex flex-wrap items-center justify-center gap-2 sm:gap-4 px-4 py-2.5 sm:py-3 rounded-xl text-sm font-black tracking-widest transition-all duration-100 border-2 border-b-4 select-none active:border-b-2 active:translate-y-0.5 shadow-lg"
                    aria-live="polite"
                  >
                    <span className="flex items-center justify-center gap-1.5 min-w-0 max-w-full">
                      {isPolicyCopied ? <Check size={16} /> : <Copy size={16} />}
                      <span>{isPolicyCopied ? 'コピー完了！' : '🎬 ChatGPT用 1枚絵エモーショナルプロンプトをコピー'}</span>
                    </span>
                    <span className="text-[10px] md:text-[11px] font-normal tracking-normal whitespace-normal text-center">
                      【1枚絵用】描きたい内容の後ろに追加し、必要な参照画像と一緒にChatGPTへ一度だけ送信してください。
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await copyTextToClipboard(handDrawnSingleImagePrompt);
                        setIsHandDrawnPromptCopied(true);
                        setTimeout(() => setIsHandDrawnPromptCopied(false), 2000);
                      } catch {
                        setWebMetadataError('手描き風強化プロンプトをコピーできませんでした。ブラウザーのクリップボード設定を確認してください。');
                      }
                    }}
                    aria-label="ChatGPT用手描き風強化プロンプト【1枚絵用】描きたい内容の後ろに追加し、必要な参照画像と一緒にChatGPTへ一度だけ送信してください。"
                    style={{ backgroundColor: '#fff', color: '#000', borderColor: '#aaa' }}
                    className="w-full flex flex-wrap items-center justify-center gap-2 sm:gap-4 px-4 py-2.5 sm:py-3 rounded-xl text-sm font-black tracking-widest transition-all duration-100 border-2 border-b-4 select-none active:border-b-2 active:translate-y-0.5 shadow-lg"
                    aria-live="polite"
                  >
                    <span className="flex items-center justify-center gap-1.5 min-w-0 max-w-full">
                      {isHandDrawnPromptCopied ? <Check size={16} /> : <Copy size={16} />}
                      <span>{isHandDrawnPromptCopied ? 'コピー完了！' : 'ChatGPT用手描き風強化プロンプト'}</span>
                    </span>
                    <span className="text-[10px] md:text-[11px] font-normal tracking-normal whitespace-normal text-center">
                      【1枚絵用】描きたい内容の後ろに追加し、必要な参照画像と一緒にChatGPTへ一度だけ送信してください。
                    </span>
                  </button>
                </div>
              )}

              {!isOpenAIImageMode && !enableChatGPTMode && (
                <div className="grid gap-2 mt-2">
                  {[
                    ['1枚絵エモーショナルプロンプト', geminiIllustrationPrompt],
                    ['1枚絵手描き風プロンプト', geminiHandDrawnPrompt],
                  ].map(([label, text]) => (
                    <button key={label} type="button" className="step4-action-button w-full rounded-lg border border-cyan-400/40 p-2 text-sm"
                      onClick={async () => {
                        try {
                          await copyTextToClipboard(text);
                          setWebMetadataError('');
                          setGeminiCopied(label);
                          setTimeout(() => setGeminiCopied(''), 2000);
                        }
                        catch { setWebMetadataError('クリップボードへのコピーに失敗しました。'); }
                      }} aria-live="polite">{geminiCopied === label ? 'コピー完了' : `Gemini用 ${label}をコピー`}</button>
                  ))}
                </div>
              )}
              {!isOpenAIImageMode && finalPrompt && getGeminiReferenceItems && (
                <GeminiReferenceDownloads getItems={getGeminiReferenceItems} />
              )}
              {/* コピーボタン下の親切な補足ガイド */}
              {finalPrompt && !isOpenAIImageMode && (
                <div className="text-[11px] text-slate-400 mt-1 leading-relaxed bg-slate-900/60 p-2.5 rounded-lg border border-white/5">
                  {enableChatGPTMode ? (
                      <span>💡 <strong>【手動生成用（ChatGPT専用）】</strong> コピーしたプロンプトを <strong>ChatGPT公式Web版</strong> に貼り付けて送信してください。人物画像がある場合は同じキャラクターシート画像を添付し、ない場合はSTEP1由来の人物設定だけで生成できます。360°背景を使う場合はその画像も添付してください。（※毎回新しいチャットで生成することを推奨）</span>
                    ) : (
                      (bg360Image && bg360Enabled) ? (
                        <span>💡 <strong>【手動生成用】</strong> コピーしたプロンプトを外部の <strong>Gemini公式Web版</strong> などに貼り付け、<strong>360°背景画像</strong>を添付してください。人物画像がある場合は同じキャラクターシート画像も添付し、ない場合はSTEP1由来の人物設定を使います。</span>
                      ) : (
                        <span>💡 <strong>【手動生成用】</strong> コピーしたプロンプトを外部の <strong>Gemini公式Web版</strong> などに貼り付けて送信してください。人物画像がある場合は同じキャラクターシート画像を添付し、ない場合はSTEP1由来の人物設定だけで生成できます。</span>
                      )
                    )}
                </div>
              )}
                </div>
              </details>
            </div>

            <div className="relative" style={{ paddingTop: '12px' }}>
              {!isAssembling && !finalPrompt && (
                <div style={{ position: 'absolute', inset: -2, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.85)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', pointerEvents: 'auto', borderRadius: '0.625rem' }} />
              )}

                          <div className="border border-yellow-500/30 rounded-lg overflow-hidden" style={{ margin: '0 0 6px' }}>
                            <button style={{ display: 'flex', width: '100%', boxSizing: 'border-box', margin: 0 }} type="button" aria-expanded={isApiSettingsOpen} aria-controls="api-settings-content"
                              className="w-full flex items-center justify-between px-4 py-3 bg-yellow-900/25 hover:bg-yellow-900/50 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed border-l-4 border-yellow-500 hover:border-yellow-400 group/policy-hdr"
                              onClick={toggleApiSettings}>
                              <div className="flex min-w-0 items-start gap-2 text-left">
                                <span className="mt-0.5 shrink-0 text-base">⚙️</span>
                                <span className="min-w-0">
                                  <span className="block text-base font-black tracking-wide text-yellow-200 group-hover/policy-hdr:text-yellow-100 transition-colors">API生成時の品質・サイズ</span>
                                  <span className="mt-0.5 block text-[11px] leading-snug text-yellow-100/80">
                                    {isOpenAIImageMode
                                      ? `${formatOpenAIImageSettingsSummary(openAIImageQuality, openAIImageSize)}｜任意で変更可能`
                                      : `Google AI｜${formatGeminiImageSettingsSummary(geminiImageOptions)}`}
                                  </span>
                                </span>
                              </div>
                              <div className="ml-3 flex shrink-0 items-center gap-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-colors">{isApiSettingsOpen ? 'クリックで閉じる' : 'クリックで開く'}</span>
                                <ChevronDown size={18} className={`text-yellow-400 group-hover/policy-hdr:text-yellow-300 transition-all duration-300 ${isApiSettingsOpen ? 'rotate-180' : ''}`} />
                              </div>
                            </button>
                            <div id="api-settings-content" hidden={!isApiSettingsOpen} className="p-3 bg-yellow-950/20 space-y-5">
              {isOpenAIImageMode && (
                <div className="mt-6 border-t border-white/20 pt-4">
                  <label htmlFor="openai-image-quality" className="step4-setting-label block text-slate-300 mb-1">API画像生成の品質</label>
                  <select
                    id="openai-image-quality"
                    value={openAIImageQuality}
                    onChange={(event) => setOpenAIImageQuality(event.target.value)}
                    disabled={isGeneratingImage || isFixingPolicy}
                    className="step4-setting-select w-full rounded border border-white/20 bg-slate-900 text-white disabled:opacity-50"
                  >
                    {OPENAI_IMAGE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <label htmlFor="openai-image-size" className="step4-setting-label block text-slate-300 mt-3 mb-1">API画像サイズ</label>
                  <select
                    id="openai-image-size"
                    value={openAIImageSize}
                    onChange={(event) => setOpenAIImageSize(event.target.value)}
                    disabled={isGeneratingImage || isFixingPolicy}
                    className="step4-setting-select w-full rounded border border-white/20 bg-slate-900 text-white disabled:opacity-50"
                  >
                    {OPENAI_IMAGE_SIZE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <details className="step-help"><summary>サイズとモデルの初期設定</summary>
                  <p className="step4-help-copy mt-2 text-slate-400">
                    サイズの既定はA4漫画原稿比率の{MANGA_MANUSCRIPT_LARGE.label.replace('A4大：', '')}です。標準サイズも同じ比率です。品質とサイズの選択はリロードまで保持します。API生成は選択サイズへ正規化し、Webへコピーするプロンプトには標準・大の両方の正確な寸法を記載します。
                    大サイズは拡大・印刷向けです。手や台詞の正確さを保証する設定ではありません。
                  </p>
                  <p className="step4-help-copy mt-2 text-slate-400">
                    初回接続時は、接続先で利用できるモデルに応じて GPT Image 2.6 Sunburst / max、2.5 Sunburst / max、2.0 / high の順に初期選択します。
                  </p>
                  </details>
                  <p className="step4-help-copy mt-2 text-slate-300">
                    モデルと品質は上のプルダウンから変更できます。生成時のエラーで自動切替・自動再送信はしません。
                  </p>
                  <p className="step4-help-copy mt-2 text-slate-400">
                    選択した画像モデルで組織認証を求められた場合は、OpenAIの組織設定で認証状況を確認してください。
                    <a href="https://platform.openai.com/settings/organization/general" target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline">組織設定</a>
                    の「Verifications → Individual → Start」から、Personaの公式画面で対応する本人確認書類を提出し、承認をお待ちください。書類はこのアプリへ送らないでください。
                  </p>
                  <p className="step4-help-copy mt-2 text-slate-400">
                    モデル一覧への表示は、そのモデル・品質での画像生成成功を保証するものではありません。承認後もAPIへの反映に時間がかかる場合があり、2.0もアカウントの利用権限によっては使用できません。この認証案内はAPI生成用で、ChatGPTのWeb貼り付け操作には不要です。
                  </p>
                  {openAIImageVerificationWarning && <p role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">{openAIImageVerificationWarning}</p>}
                </div>
              )}
              {!isOpenAIImageMode && (
                <div className="mt-6 border-t border-white/20 pt-4">
                  <label htmlFor="gemini-image-thinking" className="step4-setting-label block text-slate-300 mb-1">API画像生成の推論</label>
                  <select id="gemini-image-thinking" value={geminiImageOptions.thinkingLevel}
                    onChange={event => changeGeminiImageOption?.('thinkingLevel', event.target.value)}
                    disabled={isGeneratingImage || isFixingPolicy}
                    className="step4-setting-select w-full rounded border border-white/20 bg-slate-900 text-white disabled:opacity-50">
                    {GEMINI_IMAGE_THINKING_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <label htmlFor="gemini-image-size" className="step4-setting-label block text-slate-300 mt-3 mb-1">API画像サイズ</label>
                  <select id="gemini-image-size" value={geminiImageOptions.imageSize}
                    onChange={event => changeGeminiImageOption?.('imageSize', event.target.value)}
                    disabled={isGeneratingImage || isFixingPolicy}
                    className="step4-setting-select w-full rounded border border-white/20 bg-slate-900 text-white disabled:opacity-50">
                    {GEMINI_IMAGE_SIZE_OPTIONS.map(size => <option key={size} value={size}>{size}</option>)}
                  </select>
                  <details className="step-help"><summary>サイズと構図の設定</summary>
                  <p className="step4-help-copy mt-2 text-slate-400">
                    APIの既定は1K・3:4と標準の推論です。漫画原稿は外周の白地を詰め、絵と枠の寸法を保ってA4縦で保存します。「構図を重視」は差し込みや人物の重なりが複雑なときに使えます。
                  </p>
                  </details>
                </div>
              )}
                            </div>
                          </div>

              {!hasImageActivity && generationHistory.length > 0 && historyPanel && (
                <details className="mb-3 rounded-lg border border-white/15 p-2">
                  <summary className="cursor-pointer text-sm">過去の生成画像を開く ({generationHistory.length})</summary>
                  {historyPanel}
                </details>
              )}
              <details className="step-help"><summary>画像に保存する制作情報</summary>
              <p className="mt-1.5 mb-3 px-1 text-[10px] leading-snug text-slate-400">
                生成画像には、安全化した制作情報を保存します。生成時点の素材番号・認識内容・人物設定・360°背景設定を記録し、後からの素材変更で書き換えません。APIキー・参照画像本体・解析ログは保存しません。
              </p>
              </details>
              <label className="step4-help-copy mb-2 flex items-start gap-2 px-1 text-slate-300">
                <input type="checkbox" checked={allowImageQualityRepair} onChange={event => setAllowImageQualityRepair(event.target.checked)} disabled={isGeneratingImage || isFixingPolicy} />
                <span>画像検査・自動修正（追加のAPI料金あり）</span>
              </label>
              <details className="step-help">
                <summary>検査と自動修正の流れ</summary>
                <p>一次検査の指摘に加え、身体の重なり、実在物、再登場などの確認対象があれば、原稿と台本を照合します。必要に応じて画像を最大1回修正し、修正版を再検査します。OFFでは生成画像をそのまま保存します。</p>
              </details>
              {retryImageReview && (
                <button
                  type="button"
                  onClick={retryImageReview}
                  disabled={isGeneratingImage || isFixingPolicy}
                  style={{ display: 'block', marginBottom: '8px' }}
                  className="min-h-10 rounded-lg border border-amber-400/50 bg-amber-950/40 px-4 py-2 text-xs font-bold text-amber-100 disabled:opacity-50"
                >
                  同じ画像の検査をやり直す（作画なし）
                </button>
              )}
              {(isGeneratingImage || policyAutoRetrying) && allowImageQualityRepair && (
                <button
                  type="button"
                  onClick={stopQualityRetries}
                  className="mb-2 inline-flex min-h-10 items-center rounded-lg border border-amber-400/50 bg-amber-950/40 px-4 py-2 text-xs font-black text-amber-100 shadow-sm transition-colors hover:bg-amber-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 active:bg-amber-900/70"
                >
                  自動修正を停止（現在の応答後）
                </button>
              )}
              <button
                ref={imageActionRef}
                style={{ display: 'flex', width: '100%', boxSizing: 'border-box', marginBottom: 0 }}
                onClick={() => regenerateImage()}
                disabled={currentStep < 3 || !finalPrompt || imageEditorBusy}
                aria-current={currentStep === 4 ? 'step' : undefined}
                className={`primary-step-action primary-step-action-accent-border w-full font-bold py-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg border active:scale-95 disabled:opacity-50 disabled:cursor-wait ${currentStep === 4 && !isGeneratingImage && !isFixingPolicy ? 'next-step-gentle-pulse' : ''}`}
              >
                {isGeneratingImage ? <Loader2 size={20} className="animate-spin" /> : <ImageIcon size={20} />}
                <div className="flex flex-col items-center">
                  <span>{isGeneratingImage ? "画像を生成中..." : "APIで新しい画像を生成する（STEP4）"}</span>
                  {!isGeneratingImage && (
                    <>
                      <span className="text-[10px] font-normal opacity-85">
                        {isOpenAIImageMode ? formatOpenAIImagePricingSummary(openAIImageQuality) : formatGeminiImagePricingSummary(geminiImageOptions)}
                      </span>
                      <span className="text-[9px] font-normal opacity-70">
                        {isOpenAIImageMode ? `OpenAI公式料金 ${OPENAI_IMAGE_PRICE_SNAPSHOT_DATE}時点` : `Google公式料金 ${GEMINI_IMAGE_PRICE_SNAPSHOT_DATE}時点`}
                      </span>
                    </>
                  )}
                </div>
              </button>

              {/* [v4.2.0] コンテンツポリシー選択メッセージボックス（パネルとは独立） */}
              {showPolicyChoice && (
                <div className="mt-4 bg-gradient-to-r from-red-950/50 to-orange-950/50 border border-red-500/40 rounded-xl p-5 space-y-3 shadow-lg shadow-red-900/20">
                  <div className="flex items-center gap-2 text-red-300 font-bold" style={{ fontSize: '14px' }}>
                    <AlertTriangle size={20} className="text-red-400 animate-pulse" />
                    <span>⚠️ 画像生成が制限されました（ポリシー制限）</span>
                  </div>
                  <p className="text-yellow-200/80 leading-relaxed" style={{ fontSize: '12px' }}>
                    AIの安全基準により画像生成が拒否されました。最後に成功した画像と生成履歴は保持しています。修正の実行状況は進捗ログで確認できます。
                    {' 追加の解析・画像再送は自動では行いません。'}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:opacity-50 text-white font-bold py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 transition-all active:scale-95 border border-blue-400/30"
                      style={{ fontSize: '12px' }}
                      onClick={handlePolicyAutoFix}
                      disabled={experimentalEnabled || !allowImageQualityRepair || policyAutoRetrying || isFixingPolicy || isGeneratingImage}
                    >
                      {policyAutoRetrying ? (
                        <><Loader2 size={16} className="animate-spin" /> 自動修正中...</>
                      ) : (
                        <><RefreshCw size={16} /> 表現修正を検討して再生成する（1回）</>
                      )}
                    </button>
                    <button
                      className="flex-1 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 transition-all active:scale-95 border border-white/10"
                      style={{ fontSize: '12px' }}
                      onClick={handlePolicySwitchToWeb}
                      disabled={policyAutoRetrying || isGeneratingImage}
                    >
                      <ExternalLink size={16} /> Web版に切り替える
                    </button>
                  </div>
                  <p className="text-slate-400" style={{ fontSize: '10px' }}>
                    上の表現修正ボタンを押した場合だけ、1回の修正検討を行います。無変更・拒否済みの文への逆戻り・必須設定に違反する案は送信しません。画像APIは変更と必須条件の検査を通った案だけで再利用します。修正解析にもAPI料金が発生します。取得済みの画像と有効な指示文を保持します。
                    {policyPromptHistory?.length > 0 && ` 現在のプロンプト履歴: ${policyPromptHistory.length}件。`}
                  </p>
                </div>
              )}

              {/* Generation Log Terminal */}
              {hasImageActivity && (<div
                className="font-mono text-green-400"
                style={{marginTop:16,minWidth:0,padding:10,border:'1px solid #434c56',borderRadius:8,background:'#0d1117',fontSize:11}}
              >
                <div style={{display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:'3px 8px',marginBottom:6,
                  borderBottom:'1px solid #30363d',paddingBottom:5}}>
                  <span>🖥 画像生成ログ (STEP 4)</span>
                  <span className={isOpenAIImageMode ? "text-emerald-500" : "text-blue-500"}>{isOpenAIImageMode ? resolveOpenAIImageOption(openAIImageQuality).label : GEMINI_IMAGE_MODEL_LABEL}</span>
                  {isGeneratingImage && generationWaitLog && <span className="text-green-300" style={{width:'100%'}}>{generationWaitLog.replace(/^\[WAIT\]\s*/, '')}</span>}
                </div>
                <MangaPrevizProgress progress={mangaPrevizProgress} previz={previz}
                  showManuscript={!isGeneratingImage || hasCurrentRunImage} />
                <div ref={genLogRef} className="custom-scrollbar" style={{height:112,overflowY:'auto',overflowX:'hidden'}}>
                {genLog.length === 0 ? (
                  <div className="text-white/30">待機中... 「画像を生成する」ボタンを押すと開始します。</div>
                ) : (
                  visibleGenLog.map((log, i) => (
                    <div key={i} className="mb-1 leading-relaxed" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.35, marginBottom: 0 }}>
                      {String(log).replace(/^(\[品質検査[^\]]*\])\s*/, '$1\n').replace(/\s+(?=Panel\s+\d+\s*:)/g, '\n')}
                    </div>
                  ))
                )}
                {isGeneratingImage && <div className="animate-pulse">_</div>}
                </div>
              </div>)}
            </div>
          </div>
        </div>
      </section>

      {/* 右: 生成画像エリア */}
      {hasImageActivity && (<section aria-label="生成画像と保存" className="relative group bg-[#0d1117] rounded-xl border border-white/5 min-h-[600px] flex flex-col overflow-hidden">
        {/* 描画エリアロックオーバーレイ */}
        {(((!generatedImage && !isGeneratingImage && !rejectedPage) || isSearching || isAssembling || isEnhancing || (isFullAutoMode && fullAutoStep > 0 && fullAutoStep < 4)) && !isGeneratingImage) && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.85)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', pointerEvents: 'auto', borderRadius: '0.75rem' }} className="flex flex-col items-center justify-center">
            {(isSearching || isAssembling || isEnhancing || (isFullAutoMode && fullAutoStep > 0 && fullAutoStep < 4)) && (
              <div className="flex flex-col items-center gap-3 bg-black/60 px-8 py-6 rounded-2xl border border-white/10 shadow-2xl animate-pulse">
                 <Loader2 size={36} className="animate-spin text-blue-500" />
                 <span className="text-sm font-bold tracking-widest text-blue-400">
                   {(isSearching || isAssembling) ? "シナリオ・プロンプト生成中..." : "自動生成 待機中..."}
                 </span>
              </div>
            )}
          </div>
        )}

        {/* 取得済み画像は検査・修正の待機中にも閲覧と保存を可能にする。 */}
        {isGeneratingImage && !hasCurrentRunImage && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.85)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', pointerEvents: 'auto', borderRadius: '0.75rem' }} />
        )}

        {/* Title Header */}
        <div className="w-full bg-[#050608] border-b border-white/5 p-6 flex items-center justify-center z-20 shadow-xl">
          {mangaTitle ? (
            <h3 className="text-2xl md:text-3xl font-black text-white tracking-widest leading-relaxed text-center drop-shadow-[0_0_10px_rgba(255,255,255,0.3)]">
              {mangaTitle}
            </h3>
          ) : (
            <div className="h-8 w-32 bg-white/5 rounded-full animate-pulse" />
          )}
        </div>

        {rejectedPage && <p role="status" className="mx-4 mt-4 text-sm text-amber-200">
          台本と異なる画像が返ったため不採用にしました。{generatedImage && '前の原稿を表示しています。'}STEP4の「APIで新しい画像を生成する」から描き直せます。
        </p>}
        <div className="flex-1 flex flex-col items-center justify-center relative p-4 bg-[url('https://www.transparenttextures.com/patterns/dark-matter.png')]">
          {generatedImage ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4">
              <div ref={imageResultRef} className="step4-image-display">
                {previewImage ? <span className="step4-image-frame" ref={printHalftone?null:setPanelOverlayHost}>
                  <img src={previewImage} className={`max-w-full max-h-[70vh] object-contain shadow-2xl${isGeneratingImage ? '' : ' generated-image-reveal'}`} alt="Generated Result"
                    onLoad={event => setDisplayedImageSize({ image: previewImage, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
                  {printHalftone && <span ref={setPanelOverlayHost} style={printPreview.overlay} />}
                </span> : printPreview?.error ? <div className="field-edit-help" role="alert">
                  <p>高画質網点の処理に失敗しました。{printPreview.error}</p>
                  <button type="button" className="step4-setting-select" onClick={retryPrintPreview}>網点仕上げを再試行</button>
                </div> : <p role="status" className="field-edit-help">高画質網点に仕上げています…</p>}
                {isGeneratingImage && previewImage && processingStatus}
              </div>
              {previewImage && <p style={{ fontSize: '11px', lineHeight: 1.6 }} className="text-slate-400">
                {printHalftone?`${PRINT_HALFTONE_WIDTH}×${PRINT_HALFTONE_HEIGHT}｜A4縦・600dpi・高画質網点`:getDisplayedImageInfo(displayedImageSize?.image === previewImage ? displayedImageSize : null, displayedHistory?.pageLayout)}
              </p>}
              {generationHistory.length>0&&historyPanel&&<div className="step4-current-history">{historyPanel}</div>}
              {printHalftone && previewImage && <p className="field-edit-help" id="print-halftone-help">表示倍率によって網点にモアレ（縞や波模様）が見えることがあります。気になるときは、保存したPNGを100％表示で確認してください。</p>}
              <ImageEditSection key={generatedImage} image={generatedImage}
                busy={imageEditorBusy}
                panelEditor={preparePanelStyleEditor && generatePanelStyleEdit && adoptPanelStyleEdit && discardPanelStyleEdit && (
                  <PanelStyleEditForm image={generatedImage} onInspection={setInspection}
                    overlayHost={panelOverlayHost}
                    panelCount={displayedHistory?.metadataContext?.settings?.panel_count}
                    maxPanelCount={8}
                    busy={imageEditorBusy}
                    onPrepare={preparePanelStyleEditor}
                    onGenerate={generatePanelStyleEdit}
                    onAdopt={adoptPanelStyleEdit}
                    onDiscard={discardPanelStyleEdit} />
                )}>
                <ImageEditForm image={generatedImage}
                  colorMode={displayedHistory?.metadataContext?.settings?.color_mode || colorMode}
                  draft={imageEditDrafts[generatedImage] || ''}
                  onDraftChange={text => setImageEditDraft(generatedImage, text)}
                  busy={imageEditorBusy}
                  providerLabel={isOpenAIImageMode ? 'OpenAI' : 'Gemini'}
                  onSubmit={editGeneratedImage} />
              </ImageEditSection>
              
              {/* 妥協版警告の復活 */}
              {isFallbackUsed && (
                <div className="w-full max-w-2xl bg-orange-500/10 border-l-4 border-orange-500 p-4 rounded-r-xl shadow-lg mt-2 mx-auto">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="text-orange-500 shrink-0 mt-0.5" size={20} />
                    <div className="text-sm">
                      <h4 className="text-orange-400 font-bold mb-1">【ご案内】混雑のため一時的に簡易モデルで生成されました</h4>
                      <p className="text-orange-200/80 leading-relaxed mb-3">
                        最新モデルへの接続が大変混み合っているため、一時的に自動バックアップ用のモデルで画像を生成しました。<br/>
                        このため、<span className="text-white font-bold">セリフの文字化けや、キャラクターの見た目のズレ</span> が発生しやすくなっています。
                      </p>
                      <div className="bg-black/40 rounded p-3 text-left">
                        <p className="text-orange-300 font-bold mb-2">完璧な画質・正確なキャラクターで生成する手順：</p>
                        <ol className="list-decimal list-inside text-slate-300 space-y-1 text-xs">
                          <li>画面左側の分割コピーボタンを番号順に使います。短文なら「<span className="text-white font-bold">プロンプトをコピーする（Web / Work用）</span>」を押します。</li>
                          <li><a href={isOpenAIImageMode ? "https://chatgpt.com/" : "https://gemini.google.com/app"} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">{isOpenAIImageMode ? 'ChatGPTWeb版' : 'GeminiWeb版'}</a> を開きます。</li>
                          <li>同じ入力欄に全部貼り付けて一度だけ送信してください。人物画像を使う場合は元のキャラクターシートを添付します。画像なしの場合はSTEP1由来の人物設定で生成できます。</li>
                        </ol>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="w-full px-8">
                <CurrentPaper manager={manuscripts} busy={imageEditorBusy} item={displayedHistory} source={generatedImage}/>
                {manuscripts&&<div className="ms-ordinary">
                  <strong className="ms-heading">保存</strong>
                  <small>個別保存は原稿用紙の設定を使いません。PNGは{printHalftone?'A4白黒600dpiで保存':'作画時のサイズ・コマ枠を保持'}します。</small>
                </div>}
                <label className="manga-save-metadata">
                  <input type="checkbox" checked={embedProduction} disabled={Boolean(savingFormat)}
                    onChange={event => setEmbedProduction?.(event.target.checked)} />
                  制作情報を保存する（個別保存は画像に埋め込み、用紙に合わせる場合は別のJSONに保存）
                </label>
                {previz && <label className="manga-save-metadata">
                  <input type="checkbox" checked={saveWithPreviz} disabled={Boolean(savingFormat)}
                    onChange={event=>setPrevizSaveImage(event.target.checked?displayedHistory:null)} />
                  プレビズも保存
                </label>}
                {saveWithPreviz && <p className="field-edit-help" id="previz-save-help">
                  {hasConfiguredPrevizDirectory()
                    ? '設定済みのフォルダーに原稿PNGと、プレビズの画像・配置データを保存します。フォルダーに書き込めない場合はZIPになります。'
                    : '原稿PNGと、プレビズの画像・配置データを1つのZIPにまとめてダウンロードします。'}
                </p>}
                <button
                  type="button" aria-busy={savingFormat === 'png'}
                  disabled={printHalftone&&!previewImage}
                  aria-describedby={[printHalftone&&previewImage&&'print-halftone-help',saveWithPreviz&&'previz-save-help'].filter(Boolean).join(' ')||undefined}
                  onClick={saveDisplayedPng}
                  className="manga-layered-svg-save manga-png-save"
                >
                  <Download size={15} aria-hidden="true" />
                  <span>
                    {saveWithPreviz
                      ? `PNG（制作情報埋込${embedProduction ? 'あり' : 'なし'}）とプレビズを保存`
                      : embedProduction ? 'PNGを保存（制作情報埋込済）' : 'PNGを保存（制作情報埋込無し）'}
                    {savingFormat === 'png' && '・準備中'}
                  </span>
                </button>
                {pngNotice?.image === generatedImage && pngNotice.issue && <p role="status" className="mt-2 text-sm text-white">{pngNotice.issue}</p>}
                <PanelFolders key={'folders-'+(displayedHistory?.id||generatedImage)} image={generatedImage}
                  count={displayedHistory?.metadataContext?.settings?.panel_count} change={setFolderChoice} inspection={inspection}
                  busy={imageEditorBusy||manuscripts?.saving||Boolean(savingFormat)} />
                {folderChoice?.image===generatedImage&&folderChoice.issue&&<p role="alert">{folderChoice.issue}</p>}
                <LayeredSvgSaveButton plan={folderPlan} key={displayedHistory?.id || generatedImage} source={generatedImage} historyItem={displayedHistory}
                  appVersion={SYSTEM_VERSION} embedProduction={embedProduction}
                  castList={castList} provider={isOpenAIImageMode ? 'openai' : 'gemini'} quality={openAIImageQuality} busy={imageEditorBusy}
                  beginImageSave={beginImageSave} finishImageSave={finishImageSave} />
                <PrintExport manager={manuscripts} plan={folderPlan} source={generatedImage} item={displayedHistory} busy={imageEditorBusy}
                  includeProduction={embedProduction} appVersion={SYSTEM_VERSION}/>

                {!printHalftone && canFitGeminiPage && normalizeDisplayedGeminiPage && <button type="button" disabled={imageEditorBusy} className="w-full mt-2 text-slate-300 underline disabled:opacity-50" onClick={normalizeDisplayedGeminiPage}>A4に整えてPNGを保存（追加課金なし）</button>}
                {!printHalftone && isFourPanelPage && !hasFixedPageLayout && normalizeDisplayedPage && !canFitGeminiPage && <button type="button" disabled={isGeneratingImage} className="w-full mt-2 text-slate-300 underline disabled:opacity-50" onClick={normalizeDisplayedPage}>ページ比率を揃える（追加課金なし）</button>}

                <div style={{ display: 'flex', marginTop: '16px' }}>
                  <select aria-label="STEPへ移動" defaultValue=""
                    disabled={isStepNavigationDisabled || typeof onNavigateToStep !== 'function'}
                    style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: '8px', fontSize: '13px', background: '#ffffff', color: '#111111', border: '1px solid #94a3b8', colorScheme: 'light' }}
                    onChange={(event) => {
                      const step = event.currentTarget.value;
                      if (step) onNavigateToStep?.(Number(step));
                      event.currentTarget.value = '';
                    }}>
                    <option value="">移動先を選択</option>
                    <option value="1">STEP1：素材の認識（人物・背景・小物）に移動</option>
                    <option value="2">STEP2：シナリオ構築設定に移動</option>
                    <option value="3">STEP3：プロンプト生成（画像指示文の構築）に移動</option>
                    <option value="4">STEP4：画像生成・修正に移動</option>
                  </select>
                </div>
              </div>

            </div>
          ) : (
            <div ref={imageResultRef} className="step4-image-display" data-empty="true">
              {isGeneratingImage && processingStatus}
              {!rejectedPage && <div className="opacity-30 space-y-6 flex flex-col items-center justify-center w-full h-full text-center">
                <BrainCircuit size={80} className="mx-auto" />
                <div className="space-y-2 text-center">
                  <p className="text-sm font-black uppercase tracking-[0.5em] text-slate-500">Ready to Start</p>
                  <p className="text-[10px] font-bold text-slate-600">ここに生成された画像が表示されます</p>
                </div>
              </div>}
            </div>
          )}
        </div>
      </section>)}
      {hasImageActivity && !generatedImage && historyPanel}

    </div>
  );
}
