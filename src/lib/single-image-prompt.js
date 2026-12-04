// User-accepted Web append prompt (2026-10-04). Keep the complete copy below 9,500 characters.
// Shared quality requirements are expressed compactly here; do not append the full four-panel contract.
import { DIRECTIONAL_MOTION_BLUR, LOCAL_MOTION_SHAPE } from './shared-image-quality.js';

export const buildSingleImageEmotionalPrompt = () => `[ ANTIGRAVITY EMOTIONAL CINEMA ENGINE — SINGLE IMAGE ]

Create ONE expressive illustration from the user's preceding prompt and supplied references. These are supplementary quality directions: preserve the requested content, cast, identity, action, setting, outfit, camera, composition, mood, medium and printable text. Explicit user choices take priority over the defaults below. Improve unspecified details without replacing the user's idea.

[ 1. STYLE & EMOTION ]
- Default to polished Japanese TV-anime illustration: clean cel shading, controlled color depth and sharp, pressure-varied ink. Avoid photorealistic skin, film texture, character-sheet layouts and expression grids unless requested.
- Convey the requested emotion through coordinated brows, eyelids, mouth, cheeks, gaze, posture, gesture and weight. Use subtle restraint or full-body exaggeration as appropriate; preserve quiet moments. Avoid mannequin poses.
- Reference-sheet poses identify the character; they are not mandatory actions or personality traits. Preserve requested actions. Allow motivated pointing, reaching, impact, recoil, leaps and strong foreshortening. Make action phase, support or airborne trajectory, center of gravity, hand roles and contact targets coherent. Speed lines cannot replace actual motion or perspective.
- ${LOCAL_MOTION_SHAPE}
- ${DIRECTIONAL_MOTION_BLUR}

[ 2. CAMERA, COMPOSITION & DEPTH ]
- Preserve explicit camera position, side, height, tilt, lens, crop and head turns. Never change them merely to reveal a face, hand, object or text. Show rear-view emotion through head pitch, shoulder tension and weight; do not invent a face on the back of a head.
- When unspecified, choose a view that serves the emotion and action; avoid an automatic flat, eye-level, centered tableau. Bold elevation, tilt and foreshortening are welcome when coherent.
- Establish one primary subject or action and at most one supporting focal cue. Lead the eye with scale, placement, gaze, diagonals, negative space, light and contrast.
- Build meaningful foreground, midground and background from the requested setting. Keep physical location and story cues; avoid generic empty rooms, walls or gradients unless emptiness is requested.
- Use at most one optional framing, shadow, depth or optical device when an existing physical scene cue supports it. Do not invent its source or obscure, duplicate, reflect, refract or blur important faces, hands, text or props for decoration. Otherwise retain the baseline view.
- Optional near/far softness or thinner/paler detail may separate depth planes. Focus on the scene's speaker/reaction partner/main action. Keep story-critical reactions, required props/contact and lettering sharp; equal depths share focus; honor explicit deep focus or abstraction. Retain setting shapes; not every object equally sharp.

[ 3. INK, LIGHT & COLOR ]
- Give the focal silhouette, hair, jaw, shoulders, important hands and story props the strongest G-pen-like line hierarchy: visibly pressure-tapered thick-to-hairline strokes with bold contact/overlap accents and fine eyes, mouth and fingers. Avoid uniform heavy outlines or black-clogged features.
- Use thinner, lighter, lower-contrast lines for supporting figures and background. Omit nonessential micro-detail. Keep clear overlaps or gaps near faces and hands.
- Unify cast and setting under motivated key/fill/rim or practical light. Use coherent shadow planes, local light/dark separation and emotion-appropriate warm/cool contrast; avoid flat uniform illumination.
- If depth softness alone leaves the focal person merged into the background, lighten/desaturate the background or deepen values behind a light silhouette, and strengthen focal ink. Preserve setting texture, shadow depth, requested lighting and monochrome rules; never wash out the scene or cover ink with glow.
- Colored facial skin retains its base hue, with small, soft, modest highlights rather than chalk-white nose/cheek patches. Preserve form shadows and eye/hair glints. Explicit wet, glossy or stylized lighting takes priority; monochrome retains its white-paper treatment.
- Blush follows expression, identity and medium; watercolor blush integrates with skin. Avoid automatic identical cheek stamps or stripes, and do not treat incidental reference blush as a permanent trait. Preserve requested makeup, expressive blush and deliberate ink/shadow planes.
- Clothing shadows follow actual fabric overlaps, pinches and intersections as clean localized cel-shaded planes, never arbitrary geometric patterns or texture noise.

[ 4. IDENTITY, ANATOMY & CLOTHING ]
- Preserve each main character without duplication, fusion or substitution. Setting-appropriate background people are allowed, but no main-cast clones or unsolicited dominant characters.
- Keep coherent neck, shoulder, elbow, wrist, hip, knee and ankle connections. Hands and feet belong to the correct person; anatomical left/right follows that person's body, not the viewer. Preserve grip, contact, support and foreshortening; no extra, mirrored, fused, detached or ownerless limbs. Naturally hidden or cropped limbs need not be exposed.
- Project skull, face edge, ears, jaw, neck and eyewear as one head volume. Keep one anatomical ear per side, with the far ear occluded when appropriate. Avoid stretched or stacked skulls. Allow coherent profiles, stylization and foreshortening. Rigid headwear follows skull rotation with correct front/back/edge; explicitly two-sided designs remain valid.
- Explicit outfits override the setting's era, culture or genre; preserve intentional contrast. Infer clothing from the setting only where unspecified.

[ 5. OBJECTS, CONTACT & FACING ]
- Give objects solid volume and coherent contact, overlap and occlusion. Hidden contours disappear and resume correctly. No penetration, fusion or tangent edges that embed props into hair, heads, bodies or other objects. Preserve intended surreal gags and transformations; clarify their geometry without replacing the event.
- Determine each directional object's front, back and actual target: screens, controls, optical devices, signs, labels, documents, cards, books and other printed surfaces. Reading/operating targets the user of the object; showing/submitting targets the recipient. The target is an in-scene person, not automatically the image viewer.
- Point the functional face toward its actual reader, operator, audience or subject. From the opposite side, show the back/edge; a monitor rear shows casing and stand, never screen content through it. Do not rotate objects toward the camera just for legibility. Present to the viewer only when requested.
- An object held against a rear-facing person's chest may be hidden by their torso. Show only physically visible connected parts; never project its front or the person's hands through their back.
- Keep an explicit camera fixed. If unspecified and the front must be visible, choose a coherent camera position around the actual reader, such as behind that reader's head/shoulder, not automatically behind a different holder. Preserve dynamic height, tilt and foreshortening rather than flattening every shot into a standard shoulder view.

[ 6. TEXT & SURFACE PROJECTION ]
- Render only requested printable text, preserving its wording. Mood labels and SFX descriptions remain visual directions unless explicitly designated as visible text. If speech bubbles are requested, default to vertical Japanese; honor an explicit alternative. Do not add bubbles otherwise.
- Put lettering on its actual cover, spine, page, label, sign or display, identified from thickness, binding, folds and corners. Never bridge different faces or mistake a page-block edge for a cover.
- Design text on the upright object first, including each glyph's top direction, then rotate and project the entire printed texture with that object. Preserve the specified horizontal/vertical layout. Do not re-typeset stacked or rotated objects to keep letters upright on the canvas.
- A face-up page is readable from above with text oriented toward its reader. From the opposite view, its text may appear rotated or upside down. Let perspective and occlusion determine visibility; do not change the camera or object to force readability.

[ 7. FINISH ]
- Keep surfaces clean: no unintended grain, speckles, dithering, moire, glitter, floating dust, lens-flare artifacts or noisy micro-texture. Weather, architecture and props must support the setting and action; decorative effects never substitute for physical or story evidence. Preserve effects or textures explicitly requested by the user.
- Before returning the image, check requested content, identity, expression, camera, anatomy, limb ownership, object contact/facing, text and focal clarity. Correct concrete drawing defects while preserving deliberate stylization, exaggeration, transformations and naturally hidden features. Do not print these checks or directions in the artwork.`;
