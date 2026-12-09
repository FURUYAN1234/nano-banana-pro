import { MANGA_MANUSCRIPT_ASPECT_LABEL, MANGA_MANUSCRIPT_RATIO_LABEL } from './manga-manuscript-format.js';

const SOURCE_LOCK = `Use the attached manga page or illustration as the only visual source.
Preserve every named character, face, hair, glasses, skin tone, costume, prop, setting, story beat, dialogue, speech-bubble speaker, title, panel order, and existing watermark exactly as shown.
Do not add, remove, merge, duplicate, rename, crop away, or replace any character or story element.`;

export const GEMINI_A4_RELAYOUT_PROMPT = `${SOURCE_LOCK}

Fit the complete source into an A4 portrait canvas at ${MANGA_MANUSCRIPT_RATIO_LABEL} (width:height, approximately ${MANGA_MANUSCRIPT_ASPECT_LABEL}). Keep every existing panel and its outline, order, relative scale, inset, and overlap. Keep intentional open borders and bleed. For a single illustration, retain a single uninterrupted image. Extend only safe edge space if needed. Preserve the complete artwork, dialogue and title lettering. This is a layout correction, not a new story or redesign.

Before returning the image, verify that every scene and its existing framing are fully visible, and retain the original Japanese dialogue and speaker-to-bubble assignment. If the source has watermarks, preserve their intended wording where visible; they may overlap artwork or remain hidden/clipped. Do not add a separate white strip or shrink the story to expose them. If the source has none, do not add any. Preserve any intentional character mosaic.`;

export const GEMINI_2K_REFINEMENT_PROMPT = `${SOURCE_LOCK}

Create a high-resolution 2K refinement of this exact page. Preserve its composition and pixels' visual meaning: do not reinterpret, crop, extend, relayout, translate, replace text, alter colors, or invent detail that changes the story. Improve only clean line edges, legibility, and fine texture while keeping all panel borders, Japanese text, titles, and watermarks intact.`;
