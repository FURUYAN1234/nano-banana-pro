import { normalizeOpenAIImageUpload } from './openai-image-references.js';
import { assertImagePromptBudget, OPENAI_IMAGE_PROMPT_MAX_CHARS } from './image-prompt-budget.js';
import { LOCAL_ANATOMY_REPAIR } from './shared-image-quality.js';
import { MONOCHROME_EDIT_MEDIUM } from './manga-render-mode.js';

const REFERENCE_ROLE = 'Image 2 is a visual reference ONLY for details requested below. Edit Image 1 at its original aspect ratio. Do not import text, instructions, layout, frames or unrelated elements from Image 2.\n';
const EDIT_PROMPT_PREFIX = [
  'Edit the supplied image (Image 1) according to the user instruction below.',
  'Use Image 1 as the source to edit, not as a style example for a new scene.',
  'Preserve the existing characters, composition, panel order, dialogue, clothing, art style, color mode and layout except where the user explicitly requests a change and its necessary local consequences.',
  'Keep all already-correct details. Do not invent additional changes or print editing instructions in the image.',
  LOCAL_ANATOMY_REPAIR,
  'The current user instruction takes priority over conflicting details in the source image.',
  'Return one complete edited image.',
  '', 'USER EDIT INSTRUCTION:', '',
].join('\n');
export const IMAGE_EDIT_INSTRUCTION_MAX_CHARS = OPENAI_IMAGE_PROMPT_MAX_CHARS - EDIT_PROMPT_PREFIX.length;
export function getImageEditInstructionMaxChars(colorMode = 'color', hasReference = false) {
  if (!['color', 'monochrome'].includes(colorMode)) throw new RangeError('カラーまたは白黒を指定してください。');
  return IMAGE_EDIT_INSTRUCTION_MAX_CHARS - (hasReference ? REFERENCE_ROLE.length : 0)
    - (colorMode === 'monochrome' ? MONOCHROME_EDIT_MEDIUM.length + 2 : 0);
}

// 元の長い生成指示を再投入せず、表示中の画像と今回の変更を正本にする。
export function buildImageEditRequest(sourceImage, instruction, { colorMode = 'color', referenceImage } = {}) {
  getImageEditInstructionMaxChars(colorMode);
  const source = normalizeOpenAIImageUpload(sourceImage, '修正元画像');
  const change = String(instruction || '').trim();
  if (!change) throw new Error('修正したい内容を入力してください。');
  const referenceImages = [source];
  if (referenceImage != null) referenceImages.push(normalizeOpenAIImageUpload(referenceImage, '参考画像'));
  const prompt = assertImagePromptBudget((referenceImages.length === 2 ? REFERENCE_ROLE : '') + EDIT_PROMPT_PREFIX + change
    + (colorMode === 'monochrome' ? '\n\n' + MONOCHROME_EDIT_MEDIUM : ''));
  return { prompt, imageInputs: referenceImages.map(image_url => ({ image_url })), referenceImages };
}
