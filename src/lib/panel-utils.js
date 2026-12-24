import { EMOTION_STYLES, GEKIGA_FACE_CONSTRUCTION, OPAQUE_COLOR_RENDERING, STYLE_DRAWING_CONTRACTS } from './constants.js';
import { NORMAL_COLOR_G_PEN, resolveMonochromeRenderIntent } from './manga-render-mode.js';
import { stripReferenceWardrobe } from './seasonal-outfit.js';
import { stripSourceMetadata } from './sns-explanation.js';
import { assertDialogueQuoteBalance, formatBubblePeriods } from './bubble-text.js';
import { isMonologueCaptionRoute } from './manga-monologue-lettering.js';
import { hasSurfaceOnlyCrop } from './composition-variety.js';

// --- Panel Utility Functions (App.jsx assemblePrompt -> externalized) ---
// assemblePrompt 内で定義されていたパネル解析・プロンプト組立ユーティリティ群

const CAST_HEADING_RE = /^##(?!#)\s*(?:\d+\.\s*)?(.*)/;
const CHARACTER_LINE_RE = /^-?\s*Character\s*\[(.*?)\]/i;
const NON_CHARACTER_SECTION_RE = /^(?:#\s*)?(?:備考|補足|注記|メモ|参考|注意|タイトル|作品名|シリーズ名|年号|比較ラベル|ラベル|ロゴ|看板|背景|演技癖|演技特性|演技傾向|Acting\s+Identity(?:\s+Lock)?|Notes?|Remarks?|References?|Appendix)(?:\s*[:：].*)?$/i;
const PANEL_HEADER_RE = /^\s*\[\s*[\d１-４一二三四]+\s*(?:コマ目|こま目)(?:\s*[:：\]])/i;
const NO_DIALOGUE_LINE_RE = /^\s*(?:[-*]\s*)?(?:無言|(?:台詞|セリフ|せりふ)\s*[:：]?\s*(?:なし|無し)|(?:Dialogue\s*:\s*)?(?:none|no\s+dialogue|without\s+dialogue))\s*[。.!]?\s*$/i;

export const normalizeCastDisplayName = (value = '') =>
  String(value)
    .replace(/\s*[:：]\s*$/, '')
    .replace(/^(?:仮名|暫定名|名前|キャラ名|人物名|Name|Temporary\s+Name)\s*[:：]\s*/i, '')
    .trim();

const isValidCastHeadingName = (value = '') => {
  const name = normalizeCastDisplayName(value);
  if (!name || name.startsWith('#')) return false;
  if (/^(?:STYLE_TAG|---|\|)/i.test(name)) return false;
  if (NON_CHARACTER_SECTION_RE.test(name)) return false;
  return true;
};

const pushUnique = (list, value) => {
  const cleanValue = String(value || '').trim();
  if (cleanValue && !list.includes(cleanValue)) list.push(cleanValue);
};

export const collectCastNameEntries = (castListText = '') => {
  const entries = [];
  String(castListText).split('\n').forEach((line) => {
    const cleanLine = line.replace(/\*\*/g, '').trim();
    const match = cleanLine.match(CAST_HEADING_RE) || cleanLine.match(CHARACTER_LINE_RE);
    if (!match) return;

    const displayName = normalizeCastDisplayName(match[1]);
    if (!isValidCastHeadingName(displayName)) return;

    const aliases = [];
    pushUnique(aliases, displayName);

    const nameOnly = displayName.split(/[（(]/)[0].trim();
    pushUnique(aliases, nameOnly);

    nameOnly.split(/[\s・]/).forEach(part => pushUnique(aliases, part));
    // 漢字姓＋カタカナ名は、ト書きの名だけの呼称も同一人物として解決する。
    const givenName = nameOnly.match(/^[\p{Script=Han}]+([\p{Script=Katakana}ー]{2,})$/u)?.[1];
    if (givenName) pushUnique(aliases, givenName);

    const romajiMatch = displayName.match(/[\(（]\s*(.*?)\s*[\)）]/);
    if (romajiMatch) pushUnique(aliases, romajiMatch[1].trim());

    entries.push({ displayName, nameOnly: nameOnly || displayName, aliases });
  });
  // A Japanese family name can be joined directly to a hiragana given name.
  // Only infer that shorter name when the cast has a unique owner for it.
  const hiraganaNames = new Map();
  for (const entry of entries) {
    const givenName = entry.nameOnly.match(/^[\p{Script=Han}]+([\p{Script=Hiragana}]{2,})$/u)?.[1];
    if (!givenName) continue;
    const owners = hiraganaNames.get(givenName) ?? [];
    owners.push(entry);
    hiraganaNames.set(givenName, owners);
  }
  for (const [givenName, owners] of hiraganaNames) {
    if (owners.length === 1 && !entries.some(entry => entry.aliases.includes(givenName))) {
      pushUnique(owners[0].aliases, givenName);
    }
  }
  return entries;
};

const collectCastNames = (castListText = '') => {
  const names = [];
  collectCastNameEntries(castListText).forEach(entry => {
    entry.aliases.forEach(alias => pushUnique(names, alias));
  });
  return names;
};

export const extractActingIdentityNotes = (castListText = '') => {
  const notes = [];
  let inActingSection = false;

  for (const rawLine of String(castListText).split('\n')) {
    const cleanLine = rawLine.replace(/\*\*/g, '').trim();
    const headingMatch = cleanLine.match(CAST_HEADING_RE);
    if (headingMatch) {
      const heading = normalizeCastDisplayName(headingMatch[1]);
      inActingSection = /^(?:演技癖|演技特性|演技傾向|Acting\s+Identity(?:\s+Lock)?)$/i.test(heading);
      continue;
    }
    if (/^#{2,}/.test(cleanLine)) {
      inActingSection = false;
      continue;
    }
    if (!inActingSection || !cleanLine || /^(?:---|\|)/.test(cleanLine)) continue;

    const note = cleanLine.replace(/^[-*・]\s*/, '').trim();
    if (note && !notes.includes(note)) notes.push(note);
  }

  if (!notes.length) return '';
  return `ACTING IDENTITY NOTES (NON-CHARACTER RULES; NEVER DRAW OR PRINT THIS LABEL):\n${notes.map((note) => `- ${note}`).join('\n')}`;
};

const buildCastLookup = (castListText = '') => {
  const lookup = {};
  const entries = collectCastNameEntries(castListText);
  entries.forEach(entry => {
    entry.aliases.forEach(alias => {
      lookup[alias] = entry.nameOnly;
    });
  });
  // An explicitly registered name wins over a longer actor's derived alias.
  entries.forEach(entry => { lookup[entry.nameOnly] = entry.nameOnly; });
  return lookup;
};

export const buildIdentityMatrix = (castListText, options = {}) => {
  const monochrome = Boolean(options.monochrome);
  const characters = [];
  let currentChar = null;

  castListText.split('\n').forEach(line => {
    const cleanLine = line.replace(/\*\*/g, '').trim();
    const headingMatch = cleanLine.match(CAST_HEADING_RE) || cleanLine.match(CHARACTER_LINE_RE);

    // キャラ名ヘッダー検出
    if (headingMatch) {
      if (currentChar) characters.push(currentChar);
      const name = normalizeCastDisplayName(headingMatch[1]);
      if (!isValidCastHeadingName(name)) {
        currentChar = null;
        return;
      }
      currentChar = {
        name,
        shortName: name.split(/[（(]/)[0].trim(),
        hairColor: '',
        hairLength: '',
        hairStyle: '',
        hairAccessory: '',
        skinTone: '',
        glasses: 'unknown',
        glassesShape: '',
        features: []
      };
    }
    if (!headingMatch && /^#{2,}/.test(cleanLine)) {
      if (currentChar) characters.push(currentChar);
      currentChar = null;
      return;
    }

    if (!currentChar) return;

    // Parse only the skin field: qualifiers such as 普通～やや明るい are
    // valid, but an adjacent 明るい eye/hair field must not classify skin.
    const skinDescription = (cleanLine.match(/肌\s*[:：]\s*([^|<\n]+)/)?.[1] || '')
      .split(/[。；;]|(?:[、,，]|\s+)[^、,，:：\s]+[:：]/u)[0];
    const darkSkinPhrase = /(?:小麦色|褐色|日焼けした)(?:の)?肌|肌(?:は|が)(?:小麦色|褐色|日焼け)/.test(cleanLine);
    const hasDarkSkin = skinDescription ? /小麦色|褐色|日焼け/.test(skinDescription)
      : /\b(?:tanned|dark)[\s_-]*skin\b/i.test(cleanLine) || darkSkinPhrase;
    if (hasDarkSkin) {
      currentChar.skinTone = 'screened';
    } else if (!currentChar.skinTone && (/\b(?:pale|light|fair)[\s_-]*skin\b/i.test(cleanLine) || /明るい|色白|白い/.test(skinDescription))) {
      currentChar.skinTone = 'light';
    }

    // [v2.31] 髪情報の抽出 - 特徴的スタイル優先ロジック
    if (cleanLine.includes('髪') || cleanLine.toLowerCase().includes('hair')) {
      const weightsMatch = cleanLine.match(/\[WEIGHTS?\]:\s*(.*)/i);
      const tagsSource = weightsMatch ? weightsMatch[1].replace(/\|/g, '') : cleanLine;
      // Allow stable descriptors between color and noun (e.g. "silver messy hair")
      // while excluding suffixes such as pink hair tips from the base color.
      const colorMatch = tagsSource.match(/(red|orange|blonde|yellow|brown|black|silver|gray|grey|white|blue|pink|green|purple|ginger)(?:\s+[a-z-]+){0,2}\s+hair(?!\s*(?:tip|end|gradient|streak|highlight|accent))/i);
      if (colorMatch && !currentChar.hairColor) currentChar.hairColor = colorMatch[1];
      // [v2.31] 特徴的スタイル（twintails, hime cut等）を汎用長さ記述（long hair等）より優先
      // これにより Identity Matrix で汎用長さより特徴的な髪型を優先して出力できる
      const distinctiveMatch = tagsSource.match(/(internal\s*round\s*bob|chin-length\s*bob|straight\s*bob|twintails?|twin\s*tails?|ponytail|hime\s*cut|bun|braid|pixie|buzz)/i);
      const genericMatch = tagsSource.match(/(bob|very\s*long\s*hair|waist-length\s*hair|long[\s-]?hair|medium[\s-]?hair|short[\s-]?hair)/i);
      const japaneseLength = /腰(?:まで|に届く)/.test(cleanLine)
        ? 'waist-length'
        : /肩(?:まで|にかかる)/.test(cleanLine)
          ? 'shoulder-length'
          : /顎下|チンレングス/.test(cleanLine)
            ? 'chin-length'
            : '';
      const englishLength = tagsSource.match(/\b(waist-length|hip-length|very\s+long|shoulder-length|chin-length|long|medium|short)(?=\s+(?:[a-z-]+\s+){0,2}(?:hair|twintails?|twin\s+tails?|ponytail|braids?|bob))/i)?.[1] || '';
      if (!currentChar.hairLength) currentChar.hairLength = japaneseLength || englishLength;
      if (!currentChar.hairAccessory && (/リボン/.test(cleanLine) || /\bribbons?\b/i.test(tagsSource))) {
        currentChar.hairAccessory = 'ribbon hair ties';
      }
      if (!currentChar.hairStyle) {
        if (distinctiveMatch) {
          currentChar.hairStyle = distinctiveMatch[1];
        } else if (genericMatch) {
          currentChar.hairStyle = genericMatch[1];
        }
      }
    }

    // [v2.30] 眼鏡情報の抽出 - 全面改修
    const lowerLine = cleanLine.toLowerCase();
    const hasPlainNoGlasses = /\bno[\s_-]*glasses\b/.test(lowerLine);
    const hasPlainGlasses = /\b(?:sun)?glasses\b/.test(lowerLine) && !hasPlainNoGlasses;
    const hasWeightedNoGlasses = /\(no[\s_-]*glasses/i.test(lowerLine);
    const hasWeightedGlasses = /\([^)]*glasses[\s:]/i.test(lowerLine) && !hasWeightedNoGlasses;
    const glassesLocked = currentChar.glasses === 'LOCKED_NO' || currentChar.glasses === 'LOCKED_YES';
    if (!glassesLocked) {
      if (hasWeightedNoGlasses || hasPlainNoGlasses) {
        currentChar.glasses = 'LOCKED_NO';
      } else if (hasWeightedGlasses || hasPlainGlasses) {
        currentChar.glasses = 'LOCKED_YES';
      }
    }
    const glassesNowLocked = currentChar.glasses === 'LOCKED_NO' || currentChar.glasses === 'LOCKED_YES';
    if (!glassesNowLocked && (cleanLine.includes('眼鏡') || cleanLine.includes('メガネ') || lowerLine.includes('eyewear'))) {
      if (lowerLine.includes('bare eyes') || /(?:なし|無し|None|N\/A)/i.test(cleanLine)) {
        currentChar.glasses = 'NO';
      } else if (/(?:あり|有り|有|着用)/i.test(cleanLine) || /(?:under-rim|round|square|oval|rimless|half-rim)/i.test(lowerLine)) {
        currentChar.glasses = 'YES';
      }
    }
    if (!currentChar.glassesShape && (cleanLine.includes('眼鏡') || cleanLine.includes('メガネ') || /\bglasses\b/i.test(lowerLine))) {
      const size = /大きめ|\b(?:large|oversized)\b/i.test(cleanLine) ? 'large ' : '';
      const shape = /丸眼鏡/.test(cleanLine) && /オーバル/.test(cleanLine)
        ? 'round/oval'
        : /丸眼鏡|\bround\b/i.test(cleanLine)
          ? 'round'
          : /オーバル|\boval\b/i.test(cleanLine)
            ? 'oval'
            : /\bsquare\b/i.test(cleanLine)
              ? 'square'
              : /\b(?:under-rim|rimless|half-rim)\b/i.exec(cleanLine)?.[0] || '';
      if (shape) currentChar.glassesShape = `${size}${shape}`.trim();
    }

  });
  if (currentChar) characters.push(currentChar);

  // [v2.30] デバッグ: 眼鏡判定結果をコンソールに出力
  console.log('[IDENTITY MATRIX] Glasses detection results:');
  characters.forEach(c => {
    console.log(`  ${c.shortName}: glasses=${c.glasses}, hair=${c.hairColor} ${c.hairStyle}`);
  });

  if (characters.length === 0) return '';

  let matrix = `\n【IDENTITY MATRIX - ABSOLUTE LOCK (v2.25)】\n`;
  matrix += `Cross-check EVERY character in EACH panel. Any violation = redraw.\n`;

  characters.forEach(c => {
    const traits = [];
    if (!monochrome && c.hairColor) traits.push(`${c.hairColor} hair`);
    if (c.hairStyle) {
      const needsLength = monochrome && c.hairLength && !c.hairStyle.toLowerCase().includes(c.hairLength.toLowerCase())
        && !/^(?:very\s+long|long|medium|short|waist-length|shoulder-length|chin-length)/i.test(c.hairStyle);
      traits.push(`${needsLength ? `${c.hairLength} ` : ''}${c.hairStyle}`);
    } else if (monochrome && c.hairLength) traits.push(`${c.hairLength} hair`);
    if (monochrome && c.hairAccessory) traits.push(c.hairAccessory);
    if (c.glasses === 'YES' || c.glasses === 'LOCKED_YES') {
      traits.push(`MUST HAVE glasses (${monochrome && c.glassesShape ? `${c.glassesShape}; ` : ''}do NOT remove)`);
    }
    else if (c.glasses === 'NO' || c.glasses === 'LOCKED_NO') traits.push('MUST NOT have glasses (bare eyes, no frames)');
    else traits.push('check reference image for glasses status');

    matrix += `- [${c.shortName}]: ${traits.join(', ') || 'see reference image'}\n`;
  });

  if (monochrome) {
    const lightSkinNames = characters.filter(c => c.skinTone === 'light').map(c => c.shortName);
    const screenedSkinNames = characters.filter(c => c.skinTone === 'screened').map(c => c.shortName);
    if (lightSkinNames.length) {
      matrix += `LIGHT-SKIN [${lightSkinNames.join(', ')}]: lit face/neck/limbs=white paper; form/cast shade=screen or black, no whole-face wash.\n`;
    }
    if (screenedSkinNames.length) {
      matrix += `SCREENED-SKIN [${screenedSkinNames.join(', ')}]: uniform screen face/neck/limbs/palms; keep base in light; small highlights allowed; no broad patches or invented light palms.\n`;
    }
  }

  matrix += monochrome
    ? `CROSS-CHECK: match face/eyes, hair length/style, eyewear shape, defining accessories and ink/tone; never source hue. Redraw.\n`
    : `CROSS-CHECK: match hair color/style and eyewear/accessories; redraw.\n`;
  matrix += `Reading order: RIGHT-TO-LEFT. Speech bubbles flow right-to-left; each bubble tail points to its speaker.\n`;

  return matrix;
};

const GENERIC_ROLE_WORD_PATTERN = '男性|女性|男子|女子|男|女|青年|若者|成人|大人|中年|老人|老婦人|おじさん|おばさん|お兄さん|お姉さん|おじいさん|おばあさん|高校生|高生|学生|生徒|先生|教師|作家|漫画家|編集者|記者|商店主|店主|店長|店員|受付係|会社員|社員|医師|看護師|警官|兵士|ギャル|モブ|客|観客|観察者|参加者|司会者|司会|発表者|登壇者|案内役|ナレーター|アナウンサー|スタッフ|社長|主催者|委員長|選手|声|人|キャラ';
const GENERIC_ROLE_SPEAKER_RE = new RegExp(`(?:${GENERIC_ROLE_WORD_PATTERN})(?:[A-ZＡ-Ｚ0-9０-９\\s]*)$`);

const PERSON_DESCRIPTOR_TOKEN_RE = new RegExp(`(?:黒髪|金髪|茶髪|銀髪|白髪|赤髪|青髪|緑髪|紫髪|ピンク髪|ブロンド|スーツ|制服|眼鏡|メガネ|グラス|ギャル|オタク|${GENERIC_ROLE_WORD_PATTERN})`, 'g');
const CONTEXT_ROLE_SPEAKER_RE = new RegExp(`([^\\s、。！？「」:：]{0,24}(?:${GENERIC_ROLE_WORD_PATTERN})(?:[A-ZＡ-Ｚ0-9０-９\\s]*))(?=\\s*(?:が|は|も|を|に|で|から|へ|と|、|。|！|？|!|\\?|$))`, 'gu');

const normalizeSpeakerKey = (value = '') =>
  String(value).split(/[（(]/)[0].trim().replace(/[\s・]/g, '');

const isGenericRoleSpeaker = (name = '') => {
  const cleanName = String(name).replace(/[（(].*?[）)]/g, '').trim();
  return GENERIC_ROLE_SPEAKER_RE.test(cleanName);
};

const isUnregisteredCharacterCategorySpeaker = (name = '', validCharacters = []) => {
  const cleanName = String(name).replace(/[（(].*?[）)]/g, '').trim();
  if (findExactCastMatch(cleanName, validCharacters)) return false;
  return /の(?:キャラ|キャラクター)(?:[A-ZＡ-Ｚ0-9０-９\s]*)$/u.test(cleanName);
};

const getPersonDescriptorTokens = (value = '') => {
  const cleanValue = normalizeSpeakerKey(normalizeCastDisplayName(value));
  return [...new Set(cleanValue.match(PERSON_DESCRIPTOR_TOKEN_RE) || [])];
};

const findExactCastMatch = (speaker, validCharacters = []) => {
  const speakerKey = normalizeSpeakerKey(speaker);
  return validCharacters.find(c => {
    const nameOnly = c.split(/[（(]/)[0].trim();
    return (
      speaker === c ||
      speaker === nameOnly ||
      speakerTypographyKey(speaker) === speakerTypographyKey(c) ||
      speakerKey === normalizeSpeakerKey(c) ||
      speakerKey === normalizeSpeakerKey(nameOnly)
    );
  });
};

const findSpeakerCastMatch = (speaker, validCharacters = []) => {
  // A collective label may contain cast names, but is never one of its members.
  if (parseCollectiveSpeaker(speaker, validCharacters)) return '';
  const exactMatch = findExactCastMatch(speaker, validCharacters);
  if (exactMatch) return exactMatch;

  if (isGenericRoleSpeaker(speaker)) {
    const speakerTokens = getPersonDescriptorTokens(speaker);
    const scoredMatches = validCharacters
      .map(c => {
        const castTokens = getPersonDescriptorTokens(c);
        const overlap = speakerTokens.filter(token => castTokens.includes(token)).length;
        return { name: c, overlap, castTokens };
      })
      .filter(match => match.overlap >= 2 || (speakerTokens.length === 1 && match.overlap === 1 && isGenericRoleSpeaker(match.name)));

    scoredMatches.sort((a, b) => b.overlap - a.overlap);
    if (scoredMatches.length && (scoredMatches.length === 1 || scoredMatches[0].overlap > scoredMatches[1].overlap)) {
      return scoredMatches[0].name;
    }

    // Generic role labels such as "男子" or "ギャル" are valid speakers.
    // Do not collapse them into a longer OCR title that merely contains the same substring.
    return '';
  }

  // A partial name can belong to a different person (for example, someone's
  // colleague). Only complete identities or the role resolution above may map.
  return '';
};

/**
 * [v4.1.7] Determine if a speaker name refers to a person (either registered cast or third-party/mob)
 * @param {string} name - The name to test
 * @param {Array<string>} validCharacters - List of registered cast names
 * @returns {boolean} True if it looks like a person
 */
export const isLikelyPerson = (name, validCharacters = []) => {
  const cleanName = name.replace(/[（(].*?[）)]/g, '').trim();
  if (!cleanName) return false;

  if (cleanName === '全員' || cleanName === 'みんな') return true;
  if (isGenericRoleSpeaker(cleanName)) return true;

  // Check registered cast list
  const isCast = validCharacters.some(c => {
    const nameOnly = c.split(/[（(]/)[0].trim();
    return cleanName === c || cleanName === nameOnly || nameOnly === cleanName || cleanName.includes(nameOnly) || (cleanName.length >= 2 && c.includes(cleanName));
  });
  if (isCast) return true;

  // Person-indicative keywords (Japanese terms for suffix/roles, and 'mob'/'speaker')
  // [v4.5.12] 観察者A や スタッフ1 のようなサフィックス付きにも対応、役割語を追加
  const personKeywords = GENERIC_ROLE_SPEAKER_RE;
  return personKeywords.test(cleanName) || cleanName.toLowerCase().includes('mob') || cleanName.toLowerCase().includes('speaker');
};

const ACOUSTIC_QUOTE_POST_RE = /^\s*(?:という[^\n「」]{0,12}音|っていう[^\n「」]{0,12}音|と[^\n「」]{0,20}(?:音(?:が|を|で|。|、|$)|異音|金属音|爆音|轟音|衝撃音))/;
const SPOKEN_QUOTE_POST_RE = /^\s*(?:と|って)\s*(?:[^「」。！？!?\n]{0,32})?(?:言[いうっわえお]|いう|叫[びぶんべぼ]|呼[びぶんべぼ]|呟[きくいけこ]|つぶや[きくいけこ]|囁[きくいけこ]|ささや[きくいけこ]|読み(?:上げ|あげ)|発表(?:し|する)|告げ|答[えう]|返[しすせそ]|話[しすせそ]|語[りるっれろ]|宣言(?:し|する)|絶叫|嘆[きくいけこ]|漏ら[しす]|口に(?:し|する|出)|述べ|怒鳴[りるっれろ]|呻[きくいけこ]|うめ[きくいけこ]|唸[りるっれろ]|ツッコ[みむん]|つっこ[みむん]|突っ込[みむん]|問[いうえお]|尋ね)/;
// 引用直後が印字・表示や文書の名称なら、「という」を発話とせず面文字を保持する。
const SURFACE_QUOTE_POST_RE = /^\s*(?:(?:という|っていう|との)(?:記述|文章|文面|記載|一節|一文)(?=を|に|が|は|の|で|と|、|。|$)|(?:と|って|は|が)\s*(?:読め(?:る|た|ない|なかった)|読み取れ(?:る|た|ない|なかった)|判読(?:でき(?:る|た|ない|なかった)|する))|(?:と|って)(?:だけ)?[^「」。！？!?\n、]{0,12}?(?:書[かきくいけ]|記[さしす載]|印字|印刷|刻[まみむ印]|表示|掲示|貼[らりるっ]|刺繍)|(?:という|っていう|の)?(?:(?:(?:記事|新聞|ニュース|資料|投稿|画面)の?)?(?:文字|文言|表示|案内|内容|項目|メニュー|ラベル|札|名札|看板|見出し|タイトル|題名|表題)|記事|新聞|ニュース|資料|投稿)(?:を|に|が|は|の|と|で|、|。|$))/;
const REPORTED_SOURCE_QUOTE_POST_RE = /^\s*(?:という|っていう|との)[^「」。！？!?\n]{1,24}の(?:言葉|発言|コメント|声明|引用|記述)(?=で|を|に|が|は|、|。|$)/u;
const STRUCTURAL_LINE_PREFIX_PATTERN = String.raw`(?:[-*+>・●▪◦]\s*)?[【\[（(]?\s*`;
const STAGING_GAG_LABEL_PATTERN = String.raw`(?:演出(?:\s*[・･／/]?\s*ギャグ)?|ギャグ(?:\s*[・･／/]?\s*演出))`;
const VISUAL_DIRECTION_LABEL_TOKEN_PATTERN = String.raw`(?:表情|身体|演出|動作|ポーズ|姿勢|目線|視線|間合い|SFX|SE|効果音|音響効果|音響|音声|BGM)`;
const VISUAL_DIRECTION_LABEL_PATTERN = String.raw`(?:${VISUAL_DIRECTION_LABEL_TOKEN_PATTERN}(?:\s*[・･／/]\s*${VISUAL_DIRECTION_LABEL_TOKEN_PATTERN})*)`;
const SCENE_LETTERING_LABEL_PATTERN = String.raw`(?:画面(?:内)?文字|字幕|テロップ|キャプション|地の文|終了表記|(?:役名|人物名|人名)(?:札|ラベル)?|名札|Screen\s*text|On[- ]screen\s*text|Caption|Subtitle|VisualEvidence)`;
const SCENE_LETTERING_LINE_RE = new RegExp(`^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}${SCENE_LETTERING_LABEL_PATTERN}\\s*[:：]`, 'i');
const SCENE_LETTERING_QUOTE_PREFIX_RE = new RegExp(String.raw`${SCENE_LETTERING_LABEL_PATTERN}\s*(?:[:：=＝]\s*)?$`, 'i');
const META_SPEAKER_LABEL_PATTERN = String.raw`(?:Camera|Location|Outfit|EMOTION|状況(?:演出)?|Action|リアクション|Reaction|設定|物理描写|${VISUAL_DIRECTION_LABEL_PATTERN}|${SCENE_LETTERING_LABEL_PATTERN}|SFX|SE|効果音|音響効果|音響|音声|BGM|ナレーション|聴覚|触覚|嗅覚|体内感覚|視覚|照明|光|${STAGING_GAG_LABEL_PATTERN}|空間|構図|背景|Background|カメラワーク|CameraWork|Camera\s*Work|セリフ|台詞|Dialogue|Punchline)`;
const STAGING_GAG_LINE_RE = new RegExp(`^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}${STAGING_GAG_LABEL_PATTERN}\\s*[:：]`);
const META_SPEAKER_LABEL_RE = new RegExp(`^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}${META_SPEAKER_LABEL_PATTERN}\\s*[】\\]）)]?\\s*$`, 'i');
const ACTION_VISUAL_LABEL_PATTERN = String.raw`(?:状況(?:演出)?|${STAGING_GAG_LABEL_PATTERN}|${VISUAL_DIRECTION_LABEL_PATTERN}|Situation)`;
const ACTION_VISUAL_LABEL_RE = new RegExp(`(?:^|[\\s　])${STRUCTURAL_LINE_PREFIX_PATTERN}${ACTION_VISUAL_LABEL_PATTERN}\\s*[:：]\\s*`, 'gi');
const ACOUSTIC_VISUAL_LINE_RE = new RegExp(
  `^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}(?=[^:：]*(?:SFX|SE|効果音|音響効果|音響|音声|BGM))${VISUAL_DIRECTION_LABEL_PATTERN}\\s*[:：]`,
  'i'
);

const hasAcousticQuotePostContext = (postText = '') => ACOUSTIC_QUOTE_POST_RE.test(postText.trim());
// 「という＋名詞」は引用を説明する連体修飾。後方の「問う」等を探して
// 発話に昇格させない。語彙の除外リストではなく、終止・接続の境界で区別する。
const ATTRIBUTIVE_QUOTE_POST_RE = /^(?:と|って)(?:いう|言う)(?!(?:$|[\s、。！？!?）)]|と|が|けど|けれど|ので|から|ものの))[\p{L}\p{N}]/u;
const hasSpokenQuotePostContext = (postText = '') => {
  const cleanPostText = postText.trim();
  if (ATTRIBUTIVE_QUOTE_POST_RE.test(cleanPostText) || SURFACE_QUOTE_POST_RE.test(cleanPostText) || REPORTED_SOURCE_QUOTE_POST_RE.test(cleanPostText)) {
    return false;
  }
  return !hasAcousticQuotePostContext(cleanPostText)
    && (SPOKEN_QUOTE_POST_RE.test(cleanPostText) || /^(?:と|って)\s*い(?:って|った|い(?:、|ます))/.test(cleanPostText));
};

// A quotation introduced as part of a document or display belongs to that
// source, even when a nearby cast member is looking at it. Explicitly spoken
// quotes still use the normal speaker inference below.
const REPORTED_SOURCE_QUOTE_PRE_RE = /(?:記事|新聞|ニュース|発表文|声明|資料|手紙|メール|投稿|(?:報告|回答|答弁|通知|決定|依頼|申請|請求)書|文書|議事録|記録|文面|見出し|画面)(?:の中|中|内|の文面|の一節|の引用|に書かれた|に記された|に載った|に表示された)?の?\s*$/u;

const INSTRUCTION_LINE_RE = new RegExp(`^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}${META_SPEAKER_LABEL_PATTERN}\\s*[:：]`, 'i');

const isInstructionLine = (line = '') => INSTRUCTION_LINE_RE.test(String(line).trim());
const ACTION_NARRATION_LINE_RE = new RegExp(`^\\s*${STRUCTURAL_LINE_PREFIX_PATTERN}(?:状況(?:演出)?|Action|物理描写)\\s*[:：]`, 'i');

const STRUCTURED_SCENARIO_SECTION_RE = new RegExp(
  `^\\s*(?:[-+>・●▪◦]\\s*|\\*\\s+)?\\*{0,2}\\s*(${VISUAL_DIRECTION_LABEL_PATTERN}|背景|Background|セリフ|台詞|Dialogue)\\s*[:：]\\s*\\*{0,2}\\s*$`,
  'i'
);

const getStructuredScenarioSection = (line = '') => {
  const match = String(line).match(STRUCTURED_SCENARIO_SECTION_RE);
  if (!match) return '';
  return /^(?:セリフ|台詞|Dialogue)$/i.test(match[1]) ? 'dialogue' : 'visual';
};

const stripMatchingStructuralWrapper = (line = '') => {
  const match = String(line).match(/^(\s*(?:[-*+>・●▪◦]\s*)?)([【\[（(])([\s\S]*)([】\]）)])\s*$/);
  if (!match) return line;
  const matchingCloser = { '【': '】', '[': ']', '（': '）', '(': ')' }[match[2]];
  return matchingCloser === match[4] ? `${match[1]}${match[3]}` : line;
};

// Only unwrap a complete speaker wrapper; a suffix such as 名前【別名】 is identity.
const unwrapSpeakerLabel = (value = '') => stripMatchingStructuralWrapper(String(value).trim()).trim();

const speakerTypographyKey = (value = '') => unwrapSpeakerLabel(value)
  .replace(/[【\[（(]/g, '(').replace(/[】\]）)]/g, ')').replace(/[\s・]/g, '');

export const parseCollectiveSpeaker = (value = '', validCharacters = []) => {
  const label = unwrapSpeakerLabel(value);
  const match = label.match(/^(全員|みんな|一同|全キャラ|全メンバー|[二三四五六七八九十0-9０-９]+人)(?:\s*([（(【\[])(.+)([）)】\]]))?$/u);
  if (match) {
    if (match[2] && { '（': '）', '(': ')', '【': '】', '[': ']' }[match[2]] !== match[4]) return null;
    return { name: match[1], members: match[3]?.trim() || '' };
  }
  // An interpunct can be part of ONE registered identity. Resolve that first,
  // then recognize a list only when every owner is a known identity or role.
  if (!validCharacters.length || findExactCastMatch(label, validCharacters)) return null;
  const keys = collectiveMemberKeys(label, validCharacters);
  if (!keys || keys.length < 2 || keys.some(key => !findExactCastMatch(key, validCharacters)
    && (!isGenericRoleSpeaker(key) || JA_PARTICLE_AFTER_SUBJECT_RE.test(key)))) return null;
  return { name: label, members: label, enumerated: true };
};

// Resolve complete identities only. Substring/fuzzy matching is unsafe at the
// layout boundary: a title, a different owner, or a group must not be discarded.
const layoutSpeakerKey = (value, validCharacters) => {
  const key = speakerTypographyKey(value);
  const registered = validCharacters.filter(name => speakerTypographyKey(name) === key);
  return registered.length === 1 ? speakerTypographyKey(registered[0].split(/[（(]/)[0]) : key;
};

export const collectiveMemberKeys = (members, validCharacters, sorted = true) => {
  if (!members) return [];
  if (!validCharacters.length) {
    const keys = members.split(/[・、,，／/]/u).map(speakerTypographyKey);
    return sorted ? keys.sort() : keys;
  }
  // Consume full registered names before separators, including names with an interpunct.
  const names = [...new Set(validCharacters.flatMap(name => [name, name.split(/[（(]/)[0].trim()]))]
    .sort((a, b) => b.length - a.length);
  const registeredKeys = new Set(names.map(speakerTypographyKey));
  const keys = [];
  let rest = members.trim();
  while (rest) {
    const ends = [...rest.matchAll(/[\s・、,，／/]/gu)].map(match => match.index).concat(rest.length).reverse();
    const name = ends.map(end => rest.slice(0, end).trim()).find(candidate => candidate && registeredKeys.has(speakerTypographyKey(candidate)))
      || rest.match(/^[^・、,，／/]+/u)?.[0]?.trim();
    if (!name) return null;
    keys.push(layoutSpeakerKey(name, validCharacters));
    rest = rest.slice(name.length).replace(/^[\s・、,，／/]+/u, '');
  }
  return sorted ? keys.sort() : keys;
};

const layoutSpeakerMatches = (label, entry, validCharacters) => {
  if (!label.trim() || !entry.speaker) return false;
  const layoutGroup = parseCollectiveSpeaker(label, validCharacters);
  const dialogueGroup = parseCollectiveSpeaker(entry.sourceSpeaker || entry.speaker, validCharacters);
  if (layoutGroup || dialogueGroup) {
    if (!layoutGroup || !dialogueGroup) return false;
    if (layoutGroup.name !== dialogueGroup.name
      && !(layoutGroup.members && dialogueGroup.members && (layoutGroup.enumerated || dialogueGroup.enumerated))) return false;
    const left = collectiveMemberKeys(layoutGroup.members, validCharacters);
    const right = collectiveMemberKeys(dialogueGroup.members, validCharacters);
    return left !== null && right !== null && (!left.length || !right.length || JSON.stringify(left) === JSON.stringify(right));
  }
  const expected = layoutSpeakerKey(entry.speaker, validCharacters);
  if (layoutSpeakerKey(label, validCharacters) === expected) return true;
  // Acting annotations are safe only when the exact same label occurs on this
  // utterance. Never erase an arbitrary layout-only suffix to make it pass.
  return speakerTypographyKey(label) === speakerTypographyKey(entry.sourceSpeaker || '')
    && layoutSpeakerKey(normalizeDialogueSpeakerPrefix(label), validCharacters) === expected;
};

const speakerNameForHeuristics = (value = '') => String(value).replace(/[【\[（(].*?[】\]）)]/g, '').trim();

const normalizeDialogueSpeakerPrefix = (value = '') =>
  (parseCollectiveSpeaker(value)?.name || unwrapSpeakerLabel(value))
    .replace(/^[\s\-*・、。:：]+/, '')
    .replace(/\s*(?:→|[-=]>|[:：])\s*$/u, '')
    .replace(/[（(].*?[）)]/g, '')
    .replace(/^(?:セリフ|台詞|Dialogue|Speech\s*Bubble\s*\d*)\s*[:：-]?\s*/i, '')
    .trim();

const isGenericShortSpeakerPrefix = (value = '') => {
  const clean = speakerNameForHeuristics(normalizeDialogueSpeakerPrefix(value));
  if (!clean || clean.length > 18) return false;
  if (META_SPEAKER_LABEL_RE.test(clean)) return false;
  if (!/[\u3040-\u30FF\u4E00-\u9FFFA-Za-zＡ-Ｚａ-ｚ]/u.test(clean)) return false;
  if (/^(?:Camera|Location|Outfit|EMOTION|Action|Reaction|Background|Punchline)$/i.test(clean)) return false;
  if (isNarrationSubjectSpeakerCandidate(clean)) return false;
  if (/[。！？!?…]/.test(clean)) return false;
  if (/(?:が|を|に|で|へ|は|も|と|から|まで|より)$/.test(clean) && clean.length > 3) return false;
  if (/(?:して|した|する|され|見て|持って|握って|座って|立って|走って|叫んで|つぶやいて)$/.test(clean)) return false;
  return true;
};

const JA_GROUP_SUBJECT_RE = /^(?:全員|みんな|一同|全キャラ|全メンバー)(?:は|が|も|を|に|で|へ|と|から|まで|より).+/u;
const JA_PARTICLE_AFTER_SUBJECT_RE = /^(?:は|が|も|を|に|で|へ|と|から|まで|より).+/u;

const isNarrationSubjectSpeakerCandidate = (value = '', validCharacters = []) => {
  const clean = normalizeDialogueSpeakerPrefix(value);
  if (!clean) return false;
  if (JA_GROUP_SUBJECT_RE.test(clean)) return true;

  return validCharacters.some(c => {
    const nameOnly = c.split(/[・（]/)[0].trim();
    return nameOnly && clean.startsWith(nameOnly) && JA_PARTICLE_AFTER_SUBJECT_RE.test(clean.slice(nameOnly.length));
  });
};

const isExplicitSameLineSpeakerPrefix = (value = '', validCharacters = []) => {
  if (findExactCastMatch(unwrapSpeakerLabel(value), validCharacters)
    || parseCollectiveSpeaker(value, validCharacters)) return true;
  const clean = normalizeDialogueSpeakerPrefix(value);
  if (!isGenericShortSpeakerPrefix(clean)) return false;
  if (clean === '全員' || clean === 'みんな' || clean === 'Speaker') return true;
  return validCharacters.some(c => {
    const nameOnly = c.split(/[（(]/)[0].trim();
    return nameOnly && (
      clean === c ||
      clean === nameOnly ||
      clean.replace(/[\s・]/g, '') === nameOnly.replace(/[\s・]/g, '')
    );
  }) || isGenericRoleSpeaker(clean);
};

const getExplicitSameLineSpeakerName = (value = '', validCharacters = []) => {
  const clean = normalizeDialogueSpeakerPrefix(value);
  if (!isExplicitSameLineSpeakerPrefix(clean, validCharacters)) return '';
  const matchedCast = findSpeakerCastMatch(clean, validCharacters);
  if (matchedCast) return matchedCast.split(/[（(]/)[0].trim();
  return isExplicitSameLineSpeakerPrefix(clean, validCharacters) ? clean : '';
};

const getImmediateInlineSpeakerName = (value = '', validCharacters = [], allowUnregistered = false) => {
  if (allowUnregistered && SCENE_LETTERING_QUOTE_PREFIX_RE.test(value)) return '';
  const resolve = (label) => {
    const known = getExplicitSameLineSpeakerName(label, validCharacters);
    if (known || !allowUnregistered) return known;
    const clean = normalizeDialogueSpeakerPrefix(label);
    // 独立行と同じく、参照に未登録のゲスト名も短い明示話者として読む。
    if (!isGenericShortSpeakerPrefix(clean) || isUnregisteredCharacterCategorySpeaker(clean, validCharacters)
      || isNarrationSubjectSpeakerCandidate(clean, validCharacters) || /(?:が|を|に|で|へ|は|も|と|から|まで|より)$/.test(clean)
      || (clean.length > 5 && /(?:が|を|に|で|へ|は|も|と|から|まで|より)/.test(clean))) return '';
    return clean;
  };
  const previousClose = String(value).lastIndexOf('」');
  if (previousClose >= 0) {
    const completeLabel = String(value).slice(previousClose + 1).replace(/^[\s、。！？!?…:：]+/u, '').trim();
    const explicit = resolve(completeLabel);
    if (explicit) return explicit;
  }
  const match = String(value).match(/(?:^|[、。！？!?…）)」\s])([\p{L}\p{N}_・\s]{1,24})\s*(?:→|[-=]>|[:：])?\s*$/u);
  if (!match) return '';
  return resolve(match[1]);
};

// 入れ子の引用は台詞本文として保持し、同じ行の次の話者の引用とは分離する。
export const collectDialogueQuotes = (source = '') => {
  const quotes = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    if (source[index] === '「') {
      if (depth === 0) start = index;
      depth++;
    } else if (source[index] === '」' && depth > 0) {
      depth--;
      if (depth === 0) quotes.push({ start, end: index + 1, text: source.slice(start + 1, index) });
    }
  }
  return quotes;
};

const normalizeContextSpeakerCandidate = (value = '') =>
  normalizeDialogueSpeakerPrefix(value)
    .replace(/^(?:状況(?:演出)?|Situation|Action)\s*[:：]\s*/i, '')
    .replace(/^(?:奥|手前|背後|後ろ|前|右|左|横|遠く|入口|出口|棚奥|店内|画面奥|背景|客席|会場|部屋|廊下|外|内側|外側)(?:の)?(?:から|より)/, '')
    .trim();

const getSpokenQuoteSpeakerName = (sameLinePrevText = '', validCharacters = []) => {
  const explicitSpeaker = getExplicitSameLineSpeakerName(sameLinePrevText, validCharacters);
  if (explicitSpeaker) return explicitSpeaker;

  // 既出の引用内の人名と、発話先の「乙へ／乙に」を主語へ取り違えない。
  const context = sameLinePrevText.replace(/「[^」]*」/g, (quote) => ' '.repeat(quote.length));
  let bestMatch = { index: -1, speaker: '' };
  let subjectMatch = { index: -1, speaker: '' };
  const considerSpeaker = (index, speaker, end) => {
    if (index > bestMatch.index) bestMatch = { index, speaker };
    if (index > subjectMatch.index && /^\s*(?:は|が|も)/.test(context.slice(end))) {
      subjectMatch = { index, speaker };
    }
  };
  validCharacters.forEach(c => {
    const nameOnly = c.split(/[（(]/)[0].trim();
    if (!nameOnly) return;
    let index = context.indexOf(nameOnly);
    while (index !== -1) {
      considerSpeaker(index, nameOnly, index + nameOnly.length);
      index = context.indexOf(nameOnly, index + nameOnly.length);
    }
  });

  CONTEXT_ROLE_SPEAKER_RE.lastIndex = 0;
  let match;
  while ((match = CONTEXT_ROLE_SPEAKER_RE.exec(context)) !== null) {
    const speaker = normalizeContextSpeakerCandidate(match[1]);
    if (speaker && isLikelyPerson(speaker, validCharacters)) {
      considerSpeaker(match.index, speaker, match.index + match[0].length);
    }
  }

  return subjectMatch.speaker || bestMatch.speaker;
};

const isLikelyVisualLabelQuote = (dialogueText, prevText = '', postText = '') => {
  const trimmedDialogue = dialogueText.trim();
  const trimmedPost = postText.trim();
  if (!trimmedDialogue || hasSpokenQuotePostContext(trimmedPost)) return false;

  const hasSentenceEnding = /[。！？!?…]$/.test(trimmedDialogue);
  const compactContext = `${prevText.slice(-30)}${trimmedPost.slice(0, 40)}`;
  if (
    !hasSentenceEnding &&
    /(?:席|看板|札|プレート|ラベル|テロップ|字幕|見出し|タイトル|ロゴ|表示|文字|数字|数値|金額|名札|タグ|欄|枠|ボード|画面|スクリーン|モニター|ディスプレイ|サイン|案内|標識|速報|点滅|資料|項目|フォント)/.test(compactContext)
  ) {
    return true;
  }

  return false;
};

const normalizeDialogueCoverageText = (value = '') =>
  String(value)
    .replace(/[「」『』“”"'\s、。，．・…!！?？]/g, '')
    .trim();

const isCoveredByExistingSpeechBubble = (speechBubbleEntries, dialogueText = '') => {
  const target = normalizeDialogueCoverageText(dialogueText);
  if (target.length < 3) return false;

  return speechBubbleEntries.some(entry => {
    const existing = normalizeDialogueCoverageText(entry.text);
    if (!existing) return false;
    if (existing === target) return true;
    return target.length >= 4 && existing.includes(target);
  });
};

const dialogueEditDistance = (left = '', right = '') => {
  const a = Array.from(left);
  const b = Array.from(right);
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      diagonal = previous;
    }
  }

  return row[b.length];
};

const isNearDuplicateSpeechForSpeaker = (speechBubbleEntries, speaker = '', dialogueText = '') => {
  const target = normalizeDialogueCoverageText(dialogueText);
  const speakerKey = normalizeSpeakerKey(speaker);
  if (!speakerKey || target.length < 4) return false;

  return speechBubbleEntries.some(entry => {
    if (normalizeSpeakerKey(entry.speaker) !== speakerKey) return false;
    const existing = normalizeDialogueCoverageText(entry.text);
    if (!existing) return false;
    const longest = Math.max(existing.length, target.length);
    if (Math.abs(existing.length - target.length) > Math.max(1, Math.floor(longest * 0.15))) return false;
    return dialogueEditDistance(existing, target) <= Math.max(1, Math.floor(longest * 0.15));
  });
};

export const getCharTraitsFromMatrix = (charName, castList, options = {}) => {
  const matrix = buildIdentityMatrix(castList, options);
  const line = matrix.split('\n').find(l => l.includes(`[${charName}]`));
  if (line) {
    const traits = line.split(':').slice(1).join(':').trim();
    return traits;
  }
  return '';
};

const compactIdentityTraits = (traits = '') =>
  String(traits || 'see reference')
    .replace(/\s*\([^)]*(?:do NOT add glasses|do NOT remove)[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

export const getScriptedCamera = (panelText) => {
  const text = String(panelText || '');
  // 角括弧タグと独立したCamera行を同じ指定として扱う。台詞中のCamera:は読まない。
  const value = text.match(/^[\t ]*\[\s*(?:Camera|カメラワーク|CameraWork|Camera\s*Work)\s*[:：]\s*([^\]\r\n]+)\]/im)?.[1]
    || text.match(/^[\t ]*(?:Camera|カメラワーク|CameraWork|Camera\s*Work)\s*[:：][\t ]*([^\r\n]+)/im)?.[1];
  return value?.trim() || '';
};

export const getCameraForPanel = (panelText, shuffledCameras, cameraState) => {
  const specificCamera = getScriptedCamera(panelText);
  if (specificCamera) {
     // 指定の距離・角度・強度を保持する。名前だけで極端なレンズや別の演技を足さない。
     // 画面上の実行指示は共通の getPanelShotExecution で補う。
     return `${specificCamera}; (NEVER draw text of camera names:3.0)`;
  }
  // AIがカメラタグを出力しなかった場合のフォールバック（重複なしランダム）
  const fallbackCamera = shuffledCameras[cameraState.index % shuffledCameras.length];
  cameraState.index++;
  return fallbackCamera;
};

export const stripWeightTags = (text) => {
  return text
    .replace(/\(([^()]+?):\d+\.?\d*\)/g, '$1')  // (tag:2.7) → tag
    .replace(/,\s*,+/g, ',')                      // 連続カンマ除去
    .replace(/,\s*$/g, '')                         // 末尾カンマ除去
    .replace(/^\s*,\s*/g, '')                      // 先頭カンマ除去
    .trim();
};

export const getCameraForChatGPT = (panelText, cameraState) => {
  const specificCamera = getScriptedCamera(panelText);
  if (specificCamera) {
    // シナリオのカメラ説明（日本語の具体的な演出指示）をそのまま使う
    return specificCamera;
  }
  // フォールバック: ランダムカメラの自然言語版
  const fallbackCameras = [
    'Extreme bird\'s-eye view from directly above',
    'Worm\'s-eye view from ground level looking up',
    'Dutch angle with 30-45 degree tilt',
    'Telephoto close-up with background compression',
    'Wide-angle shot with exaggerated perspective'
  ];
  const fallbackCamera = fallbackCameras[cameraState.index % fallbackCameras.length];
  cameraState.index++;
  return fallbackCamera;
};

const BALLOON_LAYOUT_LINE_RE = /^\s*BalloonLayout\s*[:：]\s*(.*)$/gim;

// Explicit whole-person absence is different from a hidden face, a rear view,
// or a distant visible body. Share this decision between cast and speech tails.
export const readOffscreenCast = (source, castList, extraNames = []) => {
  const lookup = { ...buildCastLookup(castList) };
  extraNames.filter(Boolean).forEach(name => { if (!lookup[name]) lookup[name] = name; });
  const pattern = Object.keys(lookup).map(escapeRegex).sort((a,b) => b.length-a.length).join('|');
  if (!pattern) return new Set();
  const text = String(source).replace(BALLOON_LAYOUT_LINE_RE, '')
    .replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, '');
  const group = `((?:${pattern})(?:\\s*(?:と|や|、|及び)\\s*(?:${pattern}))*)`;
  const outside = '(?:画面外|画角外|フレーム外|コマ外)';
  const outsidePosition = outside + '(?:(?:左|右|上|下)(?:側)?)?';
  const inFrame = '(?:この|本)?(?:画面|画角|フレーム|コマ)(?:内)?に(?:は)?';
  const absentPredicate = '(?:いない|居ない|存在しない)';
  // A location may intervene ("甲、乙はラックのそばに画面外で待つ").
  // Do not cross another subject, an object, or a clause boundary to find it.
  const location = '(?:[^。！？\\n、はがを]{1,40}?(?:に|で))?';
  const allFigures = '(?:人物全員|全員|人物(?:の姿(?:(?:や|と)(?:手|身体|手足))?)?)';
  const allOutside = new RegExp(`(?:^|[。！？\\n:：])\\s*${allFigures}(?:(?:は|が)\\s*(?:${outside}(?:に(?:いる|居る))?|${inFrame}(?:ない|見えない|${absentPredicate}))|(?:は|を)\\s*(?:入れない|入れず|映さない|写さない|描かない))(?=[、。！？\\n\\]]|$)`, 'u').test(text);
  const absent = new Set(allOutside ? Object.values(lookup) : []);
  const rules = [
    new RegExp(`${inFrame}\\s*${group}(?:は|が|も)\\s*${absentPredicate}(?=[。！？\\n]|$)`, 'gu'),
    new RegExp(`${group}(?:は|が|も)\\s*${inFrame}\\s*${absentPredicate}(?=[。！？\\n]|$)`, 'gu'),
    new RegExp(`${inFrame}\\s*${group}の(?:姿|全身|身体)(?:は|が|も)\\s*(?:まだ|もう|一切)?(?:な[いく]|無[いく]|見え(?:ない|ず)|現れ(?:ない|ず))(?=[、，。！？\\n]|$)`, 'gu'),
    new RegExp(`${group}(?:は|を)\\s*(?:この|本)(?:コマ|画面|フレーム)(?:に|へ)は?(?:入れない|登場させない|出さない)(?=[。！？\\n、]|$)`, 'gu'),
    new RegExp(`${group}の声(?:は|が)${outsidePosition}から(?:届く|届いた|聞こえる|聞こえた|響く|響いた)(?=[。！？\\n、]|$)`, 'gu'),
    new RegExp(`${outsidePosition}から${group}の声(?:は|が)(?:届く|届いた|聞こえる|聞こえた|響く|響いた)(?=[。！？\\n、]|$)`, 'gu'),
    new RegExp(`${outsidePosition}の${group}から(?:届く|聞こえる|響く)声`, 'gu'),
    new RegExp(`${group}(?:は|を)\\s*(?:描かない|描かず|描くな|表示しない|映さない|写さない|登場しない)(?=[。！？\\n、]|$)`, 'gu'),
    new RegExp(`${group}(?:は|が)\\s*(?:引き続き|そのまま)?${location}${outside}(?:の(?:前コマ|元の)?位置を維持|(?:の[^。！？\\n]{1,24}?(?:側|場所|位置))?に(?:いる|居る|残(?:る|っている)|留まる)|で(?!は?(?:ない|なく))|[。\\n]|$)`, 'gu'),
    new RegExp(`${outside}の${group}(?=へ|に|を|は|が|[、。！？\\n])`, 'gu'),
    new RegExp(`${group}(?:は|が)[^。！？\\n]{0,60}姿を見せ(?:ず|ない)[^。！？\\n]{0,30}(?:声だけ|声のみ)`, 'gu'),
  ];
  for (const rule of rules) for (const match of text.matchAll(rule)) {
    for (const name of match[1].matchAll(new RegExp(pattern, 'gu'))) absent.add(lookup[name[0]]);
  }
  for (const [alias, canonical] of Object.entries(lookup)) {
    if (!absent.has(canonical)) continue;
    const name = escapeRegex(alias);
    const body = '(?:顔|頭|後頭部|肩|手|腕|指|足|脚|背中|体|身体|姿|後ろ姿)';
    // Positive evidence of any visible part wins. Do not treat 見えない as 見える.
    const visiblePart = new RegExp(`${name}(?:の(?:[左右両片]?(?:${body}))(?:と${body})*)?(?:だけ|のみ)?(?:は|が|を)?[^。！？\\n]{0,12}(?:(?:画面内|画角内|フレーム内)(?:に|で|へ)(?!\\s*は?\\s*${absentPredicate})|(?:見える|映る|写る|見せる))`, 'u');
    const visibleBody = new RegExp(`${name}(?:は|が|を)(?:画面内|画角内|フレーム内|遠景|手前|奥|後ろ姿)[^。！？\\n]{0,20}(?:見える|映る|写る|置く|立つ|並べ)`, 'u');
    if (visiblePart.test(text) || visibleBody.test(text)) absent.delete(canonical);
  }
  return absent;
};

function hasPhysicalCastMention(text, name) {
  const actor = escapeRegex(name);
  // “Xの反応コマの空きへ” labels the receiving scene. Ignore just this
  // reference, leaving independent local action and speech in the cast.
  const reactionTarget = 'の(?:反応|リアクション)(?:小)?コマ(?:の?[上下左右](?:側|辺|端)?)?(?:の?(?:空き(?:背景|スペース)?|余白|背景))?(?=へ|に)';
  const referentialMentions = new RegExp(`${actor}(?:${reactionTarget}|の(?:跳躍|走行|移動|進行|退避)方向|への(?:連携|合図|指示)|(?:は|が)[^。！？、\\n]{0,30}(?:だとしても|たとしても|としても|かもしれない))`, 'gu');
  return text.replace(referentialMentions, '').includes(name);
}

// A scripted crop can hide a speaker's head while their hand or body stays in frame.
// This changes the balloon endpoint without removing the actor from the panel cast.
const readCroppedSpeakerHeads = (source, castList, speakers) => {
  const text = String(source).replace(BALLOON_LAYOUT_LINE_RE, '')
    .replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, '');
  const lookup = buildCastLookup(castList);
  const uniqueSpeakers = [...new Set(speakers.filter(Boolean))];
  if (hasSurfaceOnlyCrop(text)) return new Set(uniqueSpeakers);
  const hiddenHead = '(?:頭部|頭)(?:は|が|を)\\s*(?:(?:画角|画面|フレーム|コマ)外(?!(?:では)?(?:ない|なく))|入れない|入れず|映さない|写さない|描かない)';
  return new Set(uniqueSpeakers.filter(speaker => {
    const names = [speaker, ...Object.keys(lookup).filter(alias => lookup[alias] === speaker)];
    const name = `(?:${names.map(escapeRegex).join('|')})`;
    const namedHead = new RegExp(`${name}の${hiddenHead}`, 'u');
    const isolatedHands = new RegExp(`${name}の(?:手元|手首|指先|[左右両片]?手)(?:だけ|のみ)(?:が|を|は)(?:画面内に|画角内に|フレーム内に)?(?:見える|見せる|映[する]|写[する]|入れる|入る)`, 'u');
    return namedHead.test(text) || isolatedHands.test(text);
  }));
};

// Older book scripts sometimes named the speaker only in the anchor. Recover
// only when one speaker owns every line and the endpoint names that same person.
function readSavedBalloon(item, entry, soleSpeaker) {
  if (!soleSpeaker || !item || typeof item !== 'object' || Object.hasOwn(item, 'speaker')) return item;
  if (Object.keys(item).some(key => !['x', 'y', 'anchor', 'route', 'tail', 'text'].includes(key))) return item;
  if (Object.hasOwn(item, 'text') && item.text !== entry.text) return item;
  if (item.tail && item.route && item.tail !== item.route) return item;
  const anchor = String(item.anchor ?? '').trim();
  if (!anchor.startsWith(soleSpeaker)) return item;
  const endpoint = anchor.slice(soleSpeaker.length);
  if (!/^(?:|の(?:頭|頭部|頭側|口元|口元側|手元|手元側|輪郭)|[（(](?:画面外|コマ外)[）)])$/.test(endpoint)) return item;
  return { ...item, speaker: soleSpeaker, route: item.route ?? item.tail };
}

const renderBalloonLayout = (source, entries, rearSubject = '', uncertainRear = false, validCharacters = [], offscreen = new Set(), captionIndexes) => {
  const lines = [...String(source).matchAll(BALLOON_LAYOUT_LINE_RE)];
  if (!lines.length) return ''; // Existing/manual scenarios keep their supported format.
  const fail = (reason, detail) => { throw Object.assign(new Error(`BalloonLayout: ${detail}`), {code: 'BALLOON_LAYOUT_INVALID', reason}); };
  let plan;
  try { plan = JSON.parse(lines[0][1]); } catch { return fail('json', '配置JSONを読み取れません。'); }
  if (lines.length !== 1 || !Array.isArray(plan)) return fail('schema', '配置はコマごとに1つのJSON配列で指定してください。');
  if (plan.length !== entries.length) return fail('count', `配置${plan.length}件、抽出台詞${entries.length}件で一致しません。`);
  const owners = new Set(entries.map(entry => entry.sourceSpeaker || entry.speaker));
  if (owners.size === 1) {
    const [owner] = owners;
    plan = plan.map((item, i) => readSavedBalloon(item, entries[i], owner));
  }
  for (const [i, item] of plan.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('schema', `配置${i + 1}はオブジェクトで指定してください。`);
    if (typeof item.speaker !== 'string') return fail('speaker', `配置${i + 1}の話者と抽出台詞の話者が一致しません。`);
    if (!layoutSpeakerMatches(item.speaker, entries[i], validCharacters)) return fail('speaker', `配置${i + 1}の話者${JSON.stringify(item.speaker)}と抽出台詞の話者${JSON.stringify(entries[i].sourceSpeaker || entries[i].speaker)}が一致しません。`);
    if (!Number.isFinite(item.x) || item.x <= 0 || item.x >= 1) return fail('x_range', `配置${i + 1}のxは0より大きく1未満の数値にしてください。`);
    if (Object.hasOwn(item, 'y') && (!Number.isFinite(item.y) || item.y <= 0 || item.y >= 1)) return fail('y_range', `配置${i + 1}のyは0より大きく1未満の数値にしてください。`);
    if (i > 0 && plan[i - 1].x <= item.x) return fail('x_order', `配置${i + 1}のxが右から左の台詞順と一致しません。`);
    for (const key of ['anchor', 'route']) {
      if (typeof item[key] !== 'string' || !item[key].trim()) return fail(key, `配置${i + 1}の${key}が空欄です。`);
    }
  }
  if (!plan.length) return '';
  const visibleAnchor = (value, speaker) => offscreen.has(speaker)
    ? value.replace(/口元|口もと|頭の(?:見える)?輪郭|頭部|\b(?:mouth|head)(?:\s+silhouette)?\b/gi, '話者方向の画面縁')
    : speaker !== rearSubject && !uncertainRear ? value : value
    .replace(/口元|口もと|\bmouth\b|(^|の|から|\s)口(?=へ|に|の|$)/gi, (match, prefix, offset, text) => {
      // Preserve authored visibility prohibitions; only positive tail endpoints
      // are redirected. Rewriting a hidden mouth would hide the head contour.
      const before = text.slice(0, offset).split(/[。;；.!?]/).pop();
      const after = text.slice(offset + match.length);
      const hiddenAfter = /^(?:[・やと](?:顔|目|両目))*\s*(?:は|を|が)?\s*(?:見せ(?:ない|ず)|見え(?:ない|ず)|描か(?:ない|ず)|出さ(?:ない|ず)|隠す|隠れ|を隠)|^\s*(?:(?:must|should)\s+)?(?:not|never)\s+(?:be\s+)?(?:shown|visible|drawn)/i.test(after);
      const hiddenBefore = /(?:do not|don't|never)\s+(?:show|draw|expose)\s+(?:the\s+)?$|(?:hidden|invisible)\s+$/i.test(before);
      return hiddenAfter || hiddenBefore ? match : (prefix || '') + '頭の見える輪郭';
    });
  const coordinates = plan.some(item => Object.hasOwn(item, 'y'))
    ? 'panel-local x=0 left/1 right, y=0 top/1 bottom' : 'x=0 left/1 right';
  return ` BALLOON LAYOUT (NEVER PRINT; ${coordinates}; preserve Camera/Action): ${plan.map((item, i) => {
    if (isMonologueCaptionRoute(item.route)) captionIndexes?.add(i);
    const sourceMembers = parseCollectiveSpeaker(item.speaker, validCharacters)?.members || parseCollectiveSpeaker(entries[i].sourceSpeaker, validCharacters)?.members;
    const members = sourceMembers ? (collectiveMemberKeys(sourceMembers, validCharacters, false) || [])
      .map(key => (findExactCastMatch(key, validCharacters)?.split(/[（(]/)[0].trim() || key).replace(/\s/g, '')).join('・') : '';
    return `B${i + 1} x=${item.x}${Object.hasOwn(item, 'y') ? `, y=${item.y}` : ''}, [${entries[i].speaker}]${members ? ` members=${members}` : ''} ${visibleAnchor(item.anchor, entries[i].speaker)}, tail=${visibleAnchor(item.route, entries[i].speaker)}`;
  }).join('; ')}.`;
};

// Canonicalize only standalone metadata. A quoted style label remains speech.
// Keep the authored scenario unchanged; all readers share this derived form.
export const normalizePanelStyleTags = (text) => {
  const source = String(text || '');
  const quotes = collectDialogueQuotes(source.replace(/『/g, '「').replace(/』/g, '」'));
  const isQuoted = index => quotes.some(({ start, end }) => index >= start && index < end);
  const styleLine = /^[\t ]*\[[\t ]*画風[\t ]*[:：][\t ]*([^\]\r\n]+)\][\t ]*(?=\r?$)/gm;
  const firstStyle = Array.from(source.matchAll(styleLine)).find(({ index }) => !isQuoted(index));
  if (!firstStyle) return source;

  // Downstream readers use the first canonical tag. Retain any acting tag in
  // the derived panel text while giving the authored drawing style priority.
  const previousEmotion = Array.from(source.slice(0, firstStyle.index).matchAll(/\[EMOTION:[ \t]*([^\]\r\n]+)\]/gi))
    .find(({ index }) => !isQuoted(index));
  const canonical = source.replace(styleLine, (line, style, index) => {
    if (isQuoted(index)) return line;
    if (index === firstStyle.index && previousEmotion) return previousEmotion[0];
    return `[EMOTION: ${style.trim()}]`;
  });
  if (!previousEmotion) return canonical;

  const { index } = previousEmotion;
  return canonical.slice(0, index) + `[EMOTION: ${firstStyle[1].trim()}]`
    + canonical.slice(index + previousEmotion[0].length);
};

export const extractDialogueOnly = (fullPanelText, castList, options = {}) => {
  fullPanelText = normalizePanelStyleTags(fullPanelText);
  const layoutSource = fullPanelText;
  fullPanelText = String(fullPanelText).replace(BALLOON_LAYOUT_LINE_RE, '');
  fullPanelText = stripSourceMetadata(fullPanelText);
  const lines = fullPanelText.split('\n');

  // Markdown scenario blocks such as **表情:** and **演出:** may contain
  // quoted mouth shapes, breaths, or sound effects. Keep the whole visual
  // section available to Action, but never promote its contents to bubbles.
  const visualDirectionRanges = [];
  let activeStructuredSection = '';
  let sectionSearchStart = 0;
  lines.forEach(line => {
    const lineStart = fullPanelText.indexOf(line, sectionSearchStart);
    const rangeStart = lineStart === -1 ? sectionSearchStart : lineStart;
    if (lineStart !== -1) sectionSearchStart = lineStart + line.length;

    const section = getStructuredScenarioSection(line);
    if (PANEL_HEADER_RE.test(line)) {
      activeStructuredSection = '';
    } else if (section) {
      activeStructuredSection = section;
    } else if (activeStructuredSection === 'visual' && isInstructionLine(line)) {
      activeStructuredSection = '';
    }

    if (activeStructuredSection === 'visual') {
      visualDirectionRanges.push({ start: rangeStart, end: rangeStart + line.length });
    }
  });
  const isVisualDirectionOffset = (offset) => visualDirectionRanges.some(({ start, end }) => offset >= start && offset <= end);

  // Extract valid characters from castList to prevent action instructions being misidentified as speakers
  const validCharacters = collectCastNames(castList);

  const speechBubbleEntries = [];
  const explicitQuoteOffsets = new Set();
  const bubbleKeys = new Set();
  let bubbleSequence = 0;

  const pushSpeechBubble = (speaker, text, order = Number.MAX_SAFE_INTEGER, sourceSpeaker = '') => {
    const cleanText = String(text || '').trim();
    const cleanSpeaker = String(speaker || '').trim();
    if (!cleanText) return;
    const key = `${order}\u0000${cleanSpeaker}\u0000${cleanText}`;
    if (bubbleKeys.has(key)) return;
    bubbleKeys.add(key);
    speechBubbleEntries.push({
      order,
      sequence: bubbleSequence,
      speaker: cleanSpeaker,
      sourceSpeaker,
      text: cleanText
    });
    bubbleSequence++;
  };

  let lineSearchStart = 0;
  lines.forEach(line => {
    const lineStart = fullPanelText.indexOf(line, lineSearchStart);
    const lineOrder = lineStart === -1 ? lineSearchStart : lineStart;
    if (lineStart !== -1) lineSearchStart = lineStart + line.length;

    if (PANEL_HEADER_RE.test(line)) return;
    if (getStructuredScenarioSection(line)) return;
    if (isVisualDirectionOffset(lineOrder)) return;
    // [v4.6.5-fix] SE（効果音演出指示）行をスキップ: （SE: ...）や (SE: ...) の形式に加え、
    // 「音響効果：」「SE：」「効果音：」等のコロン形式も除外
    const trimmedForSE = line.trim();
    if (/^[（(]\s*SE\s*[:：]/i.test(trimmedForSE)) return;
    if (/^(?:音響効果|音響|音声|SE|効果音|SFX|BGM)\s*[:：]/i.test(trimmedForSE)) return;

    // Check if line indicates dialogue
    const match = line.match(/^(.*?)(?:[:：]|「)/);
    let isDialogue = false;
    let clean = line;
    // [v4.6.10] スピーカー名を保持してSpeech Bubbleに明記する
    let detectedSpeaker = '';

    const isInstruction = isInstructionLine(line);
    if (ACTION_NARRATION_LINE_RE.test(line)) {
      // 完結した引用だけを走査する後段より先に、行末で切れた明示台詞を拒否する。
      let quoteDepth = 0;
      for (let index = 0; index < line.length; index++) {
        if (line[index] === '「') {
          if (quoteDepth === 0) {
            const speaker = getImmediateInlineSpeakerName(line.slice(0, index), validCharacters, true);
            if (speaker) { assertDialogueQuoteBalance(line, speaker); break; }
          }
          quoteDepth++;
        } else if (line[index] === '」') quoteDepth = Math.max(0, quoteDepth - 1);
      }
    }
    if (match && match[1].trim() && !isInstruction) {
      let tempSpeaker = unwrapSpeakerLabel(match[1]).replace(/\s*(?:→|[-=]>|[:：])\s*$/u, '');
      // A parenthesis around several inline utterances opens before the first
      // owner and closes after the last. It is stage punctuation, not identity.
      if (/^[（(]/u.test(tempSpeaker) && !/[）)]/u.test(tempSpeaker)) tempSpeaker = tempSpeaker.slice(1).trim();
      // ベースとなる話者名（カッコ内のト書きを無視）
      let tempSpeakerBase = tempSpeaker.replace(/[（(].*?[）)]/g, '').trim();

      // [v2.31] 話者名バリデーション強化: ト書き誤検出防止
      // 「人物が、売店のカウンターに」のような文章が話者名として誤検出されるのを防ぐ
      // [v4.6.4] キャスト名完全一致バイパス: 助詞を含むキャスト名（例: と■のよ■ゆき子）を正しく認識
      // シナリオ内ではスペースが省略されることが多いため、スペース除去比較も行う
      const normalizedSpeaker = tempSpeakerBase.replace(/[\s・]/g, '');
      const isExactCastMatch = Boolean(parseCollectiveSpeaker(tempSpeakerBase, validCharacters)) || validCharacters.some(c => {
        const nameOnly = c.split(/[（(]/)[0].trim();
        const normalizedName = nameOnly.replace(/[\s・]/g, '');
        return nameOnly && (tempSpeakerBase === nameOnly || tempSpeakerBase === c || normalizedSpeaker === normalizedName);
      });
      const heuristicName = speakerNameForHeuristics(tempSpeakerBase);
      const hasSentenceParticles = !isExactCastMatch && /(?:が|を|に|で|へ|は|も|と|から|まで|より)/.test(heuristicName) && heuristicName.length > 5;
      const endsWithParticle = !isExactCastMatch && /(?:が|を|に|で|へ|は|も|と|から|まで|より)$/.test(heuristicName);
      const isNarrationSubject = isNarrationSubjectSpeakerCandidate(tempSpeakerBase, validCharacters);
      const isTooLong = !isExactCastMatch && heuristicName.length > 20;
      // [v4.6.3] 照明・SE・演出など舞台指示用語をメタタグとして除外
      // [v4.6.10] 「セリフ」「台詞」「Dialogue」をメタタグに追加（スピーカー誤認識防止）
      const isMetaTag = META_SPEAKER_LABEL_RE.test(tempSpeakerBase);
      // [v2.45] 効果音パターン検出: 同じ文字(長音含む)の繰り返しは効果音（シーーーン、ゴゴゴ等）
      const isSoundEffect = /^[^a-zA-Z]*([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])([ーッっ]*\1){1,}[ーッっ！!ン]*$/u.test(tempSpeakerBase);
      // [v2.45] リアクション指示混入検出: 「（リアクション」等が話者名に含まれていたら除外
      const hasReactionTag = /[（(]\s*リアクション/i.test(match[1]);

      const isUnregisteredCharacterCategory = isUnregisteredCharacterCategorySpeaker(tempSpeakerBase, validCharacters);

      if (hasSentenceParticles || endsWithParticle || isNarrationSubject || isTooLong || isMetaTag || isSoundEffect || hasReactionTag || isUnregisteredCharacterCategory) {
        // 文章構造・メタタグ・効果音・リアクション指示を含む → 話者名ではない
      } else if (isLikelyPerson(tempSpeakerBase, validCharacters) || isGenericShortSpeakerPrefix(tempSpeakerBase) || tempSpeakerBase.includes("全員") || tempSpeakerBase === "Speaker" || match[0].trim().endsWith(':') || match[0].trim().endsWith('：')) {
        isDialogue = true;
        // [v4.6.10] キャスト名を名寄せしてスピーカー名を保持
        const matchedCast = findSpeakerCastMatch(tempSpeakerBase, validCharacters);
        detectedSpeaker = matchedCast ? matchedCast.split(/[（(]/)[0].trim() : normalizeDialogueSpeakerPrefix(tempSpeakerBase);
      }
    } else if (line.trim().startsWith('「')) {
      // [v2.29] 根本修正: 行全体が「...」で完結するセリフ形式のみを判定。
      // 「没収」と書かれた袋を...のようなト書き中の引用語を誤検出しない。
      const trimmedLine = line.trim();
      // [v4.5.13] 「セリフ」（話者）の形式をサポートするため末尾のカッコを許容
      const isFullQuoteLine = /^「[^」]+」[？！。、!?\s]*([（\(][^\)）]+[\)）])?$/.test(trimmedLine);
      if (isFullQuoteLine) {
        // [v4.2.0] ト書き（動作指示）や極端に短い名詞の誤検出防止
        const quoteContent = trimmedLine.match(/^「([^」]+)」/)?.[1] || '';
        const isStageDirection = /(?:ポーズ|表情|リアクション|アクション|身振り|手振り|仕草|動作|姿勢|佇まい|構え|目線|視線|沈黙|間|無言|独白|ジェスチャー|モーション|立ち姿|座り|しぐさ|ため息|溜息|息|うなずき|頷き|首振り|指差し|腕組み|ガッツポーズ|ドヤ顔|苦笑い|苦笑|微笑|爆笑|号泣|絶叫|フリーズ|硬直|脱力|崩れ落ち|土下座|敬礼|拍手|握手|ハイタッチ|決めポーズ|威圧|威嚇|震え|よろめき|のけぞり|ずっこけ|ツッコミ|突っ込み)/.test(quoteContent);
        const isTooShortForDialogue = quoteContent.length <= 4 && !/[がをにでへはもとからよねわ！？!?…。、]/.test(quoteContent);
        if (!isStageDirection && !isTooShortForDialogue) {
          isDialogue = true;
        }
      }
    }

    // [v4.6.3] コロン形式ト書き判定: 「キャラ名：描写テキスト」で「」を含まない長文はト書き（演出指示）
    // 例: 「人物A：両腕を投げ出して大きくあくび」はセリフではなくポーズ描写
    if (isDialogue && match && (match[0].trim().endsWith(':') || match[0].trim().endsWith('：'))) {
      const restOfLine = line.substring(match.index + match[0].length);
      const hasNoQuotes = !/[「」]/.test(restOfLine);
      if (hasNoQuotes && restOfLine.trim().length > 15) {
        isDialogue = false;
      }
    }

    if (isDialogue) {
      const firstQuote = collectDialogueQuotes(clean)[0];
      if (firstQuote && SURFACE_QUOTE_POST_RE.test(clean.slice(firstQuote.end))) return;
      // 閉じ括弧欠落をコロン形式へフォールバックさせると、話者名ごと印字本文へ漏れる。
      assertDialogueQuoteBalance(line, detectedSpeaker);
      // [v4.5.13] 「セリフ」（キャラ）の形式の場合、前処理で正確に中身だけを抽出
      if (firstQuote && clean.trim().startsWith('「')) {
        const trailingSpeaker = clean.slice(firstQuote.end).match(/^\s*[（(]([^）)]+)[）)]\s*$/)?.[1];
        if (trailingSpeaker) detectedSpeaker = getExplicitSameLineSpeakerName(trailingSpeaker, validCharacters);
        clean = firstQuote.text;
      } else if (detectedSpeaker) {
        if (firstQuote) clean = firstQuote.text;
        else clean = clean.replace(/^.*?(?:[:：])\s*/, '');
      } else {
        // Remove Speaker Name and Colon
        clean = clean.replace(/^.*?(?:[:：]|「)\s*/, '');
        // トリムを行ってからカッコを除去（末尾のスペースで除去漏れが発生するのを防ぐため）
        clean = clean.trim();
        // Remove surrounding Japanese quotes to prevent hallucination in images
        clean = clean.replace(/^「+/, '').replace(/」+$/, '');
      }
      // 引用の外側の演技注記だけを除去し、引用内の括弧付き本文は保持する。
      if (!firstQuote) clean = clean.replace(/（.*?）|\(.*?\)/g, '');
      clean = clean.trim();

      pushSpeechBubble(detectedSpeaker, clean, lineOrder, match?.[1]?.trim() || detectedSpeaker);
      if (firstQuote) explicitQuoteOffsets.add(lineOrder + firstQuote.start);
    }
  });

  // [v2.22] フォールバック: キャラ名マッチに失敗しても、カギ括弧「」で囲まれたテキストがあればセリフとして抽出
  // [v2.29] ト書き誤検出防止: カギ括弧内のテキストがト書き（状況説明）でないかをチェック
  // [v4.1.6 Fix] カギ括弧の直前にキャスト名が存在する場合のみセリフとしてパースし、ロゴ名や第三者のボイス（齊藤氏等）の誤抽出を防止
  {
    let lastIndex = 0;
    for (const quote of collectDialogueQuotes(fullPanelText)) {
      const match = { index: quote.start, 1: quote.text };
      if (explicitQuoteOffsets.has(match.index)) continue;
      if (isVisualDirectionOffset(match.index)) continue;
      const dialogueText = match[1].trim();
      
      // カギ括弧の直前のテキスト（前のカギ括弧の末尾から、現在のカギ括弧の先頭まで）を取得
      const prevText = fullPanelText.substring(lastIndex, match.index);
      // [v4.6.5] lastIndex は「セリフとして処理された場合」のみ更新する（後述）。
      // 非セリフ（形状描写「へ」の字、記号、SFX等）でスキップした場合は lastIndex を進めず、
      // 話者コンテキスト（キャラ名を含むprevText）を次のマッチに引き継ぐ。
      const quoteLineStart = fullPanelText.lastIndexOf('\n', match.index) + 1;
      const quoteLineEndRaw = fullPanelText.indexOf('\n', match.index);
      const quoteLineEnd = quoteLineEndRaw === -1 ? fullPanelText.length : quoteLineEndRaw;
      const quoteLine = fullPanelText.slice(quoteLineStart, quoteLineEnd);
      const sameLinePrevText = fullPanelText.slice(quoteLineStart, match.index);
      const sameLinePostText = fullPanelText.slice(quote.end, quoteLineEnd);
      const postText = fullPanelText.substring(quote.end, quote.end + 40);
      const isSpokenQuoteByPostText = hasSpokenQuotePostContext(sameLinePostText || postText);
      if (SURFACE_QUOTE_POST_RE.test(sameLinePostText) || REPORTED_SOURCE_QUOTE_POST_RE.test(sameLinePostText)
        || (REPORTED_SOURCE_QUOTE_PRE_RE.test(sameLinePrevText) && !isSpokenQuoteByPostText)) continue;
      const immediateInlineSpeaker = getImmediateInlineSpeakerName(sameLinePrevText, validCharacters, ACTION_NARRATION_LINE_RE.test(quoteLine));
      // 状況の後ろへ同じ行で続く「話者＋引用」は、改行した台詞と同じ所有者を持つ。
      // カメラ・字幕等のメタデータや、話者のない面文字を台詞へ昇格させない。
      const isExplicitActionSpeech = Boolean(immediateInlineSpeaker) && ACTION_NARRATION_LINE_RE.test(quoteLine);

      // Same-line speaker labels are reliable. Speech verbs inside situation/reaction
      // narration become bubble contracts only when a nearby person/role can be identified.
      const hasSameLineSpeaker = isExplicitSameLineSpeakerPrefix(sameLinePrevText, validCharacters);
      const inferredSpokenSpeaker = isSpokenQuoteByPostText
        ? getSpokenQuoteSpeakerName(sameLinePrevText, validCharacters)
        : '';
      const hasValidSpeakerInPrevText = hasSameLineSpeaker || Boolean(immediateInlineSpeaker) || Boolean(inferredSpokenSpeaker);

      if (!hasValidSpeakerInPrevText) {
        // 直前にキャスト名や人物名がない場合は、セリフではなく引用や他人の発言としてスキップ
        continue;
      }

      // [v4.1.9] 形状・記号・修飾表現の除外チェック
      // 1. 長さが極めて短い、英数字・記号のみの文字列（例：Ω、∩、Aなど）は除外
      const isPureSymbol = /^[A-Za-z0-9Ω∩αβγδεζηθικλμνξοπρστυφχψω\s\-\+\*\/\\＝\?？!！]{1,3}$/.test(dialogueText);

      // [v4.6.5-fix2] 擬音語・擬態語の除外（バンッ！、ガチャン！、ガリッ！等）
      // ン・リ・ル等の一般的なSFX語尾を許容するため suffix に追加
      const isSfx = /^(バン|ドン|ガン|ドカ|バキ|ドス|ガサ|ゴト|チリン|ピンポン|カチ|パチ|ドーン|バァーン|ドォーン|バーン|ドドド|ゴゴゴ|ザザザ|ピー|ピピッ|ガチャ|ギー|ガリ|バタ|ガタ|ビリ|メリ|パリ|ドサ|ズド|ゴロ|キー|ギシ|ビシ|ガシャ|ミシ|カタ|コト|パタ|ジャリ|ズシ|グシャ|ベキ|メキ)[ッーン!！\s]*$/u.test(dialogueText);
      // [v4.6.5-fix2] 「〜と...音が」「〜と...鳴」等のSE文脈も検出
      const isSfxByPostText = hasAcousticQuotePostContext(postText);
      const isInstructionQuoteWithoutSpeechVerb = isInstructionLine(quoteLine) && !isExplicitActionSpeech && !hasSpokenQuotePostContext(sameLinePostText);
      const isLooseContextOnly = !hasValidSpeakerInPrevText;
      const isReactionNoteQuote = /(?:リアクション|Reaction)\s*[:：][^。！？!?\n]*$/i.test(sameLinePrevText);

      // 2. 直前のテキストの末尾が形状や表記指示、比喩表現などを示すものである場合は除外
      const isNotDialogueIndicator = /(?:型|字|感|と書かれた|と書く|と書き|と書いた|という|のような|風の|的な|コード|キー|マーク|記号|ラベル|吹き出し|セリフ|ポーズ)$/.test(prevText.trim());
      const preQuoteContext = prevText.slice(-40);
      // [v4.6.5-fix2] SE関連メタタグ（音響効果、効果音等）が直前にある場合も除外
      // [v4.6.6] 「一文字」「数文字」「何文字」等の複合語が「文字」に誤マッチする問題を修正
      const isVisualTextByContext =
        /(?:空中|宙|空間|画面|紙|原稿|黒板|ホワイトボード|看板|札|プレート|ノート|ページ|壁|床|(?<![一数何])文字|単語|タイトル|見出し|ラベル|テロップ|字幕|サイン|SFX|擬音|音響効果|効果音|SE|BGM|音響|音声)[^「」]{0,12}$/.test(preQuoteContext) ||
        /^(?:と)?[^。！？\n]{0,16}(?:書|描|指書|なぞ|浮か|表示|投影|刻|印字|残像|光|輝|出現|出る|現れる|走る|切り裂く)/.test(postText);

      // [v4.5.11] 3. カギ括弧の直後が助詞（が、を、に、で、へ、も、から、より）などで名詞的に使われている場合は除外
      // ※「の」は「〜の吹き出し」などの場合があるため、「と」は「〜と叫ぶ」などの場合があるため含めない。
      const isUsedAsNoun = /^[がをにでへもからより]/.test(postText.trim());

      // [v4.6.5] 4. 形状描写の除外: 「へ」の字、「Ω」型、「ω」型 等の1〜2文字カギ括弧は
      // 口の形や図形を表す描写であり、セリフではない。直後に「の字」「型」「の形」等が続く場合は除外。
      const isShapeDescription = dialogueText.length <= 2 && /^(?:の字|型|の形|の口|にゆが|に曲|に歪|に変形|に開|に大|のよう|みたい)/.test(postText.trim());

      // [v4.6.6] 表情・動作・状態の描写テキスト除外
      // 漫画の演出上カギ括弧で強調されているが、キャラが口に出すセリフではないもの
      const isExpressionOrActionDescription = (() => {
        // 1. 動作・状態イディオム（「言葉を失う」「息を呑む」等の慣用句）
        if (/^(?:言葉を失う|声を失う|息を呑む|目を見張る|目を疑う|耳を疑う|言葉にならない|声にならない|声が出ない|二の句が継げない|開いた口が塞がらない|頭が真っ白になる|血の気が引く|腰が抜ける|鳥肌が立つ|固まる|フリーズ|硬直|沈黙|絶句|呆然|唖然|戦慄|絶望|覚醒|暴走|崩壊|発狂)$/.test(dialogueText)) {
          return true;
        }
        // 2. 感情記述記号（＋やMAX等、口語では使わない表記）を含む表現描写
        if (/[＋+×]/.test(dialogueText) && /(?:MAX|ＭＡＸ|全開|全力|怒り|呆れ|驚き|喜び|悲しみ|恐怖|焦り|困惑|嫉妬|不安|感動|興奮|緊張)/.test(dialogueText)) {
          return true;
        }
        return false;
      })();

      const isVisualLabelQuote = isLikelyVisualLabelQuote(dialogueText, prevText, postText);

      if (isInstructionQuoteWithoutSpeechVerb || isLooseContextOnly || isReactionNoteQuote || (!isSpokenQuoteByPostText && (isPureSymbol || isSfx || isSfxByPostText || isNotDialogueIndicator || isVisualTextByContext || isUsedAsNoun || isShapeDescription || isExpressionOrActionDescription || isVisualLabelQuote))) {
        // [v4.6.5] 非セリフ — lastIndexを進めず、話者コンテキストを次のマッチに引き継ぐ
        continue;
      }

      // [v2.29] ト書き判定: キャラ名2名以上+動作動詞を含む長文はト書きとみなしスキップ
      const charNamesInText = validCharacters.filter(c => {
        const nameOnly = c.split(/[\(（]/)[0].trim();
        return nameOnly && dialogueText.includes(nameOnly);
      });
      const hasActionVerbs = /(?:走|逃|叫|倒|飛|投|握|振|開|閉|持|回|守|追|暴|掴|奪|叩|殴|蹴|泣|笑|怒|驚|震|立|座|歩|見|向|指|差|押|引|掲|置|取|抱|抜|落|転|上|下|入|出|乗|降|着|脱|食|飲|読|書|聞|話|歌|踊|遊|寝|起|止|始|続|終|帰|来|行|待|送|届|届|渡|受|返|払|買|売|借|貸|集|散|並|重|包|巻|結|解|切|折|曲|伸|縮|揺|動|止|消|現|隠|探|見つ)/.test(dialogueText);
      const isLikelyNarration = (charNamesInText.length >= 2 && hasActionVerbs && dialogueText.length > 15);
      // [v4.6.5] セリフとして処理された場合のみ lastIndex を更新
      lastIndex = quote.end;
      if (dialogueText && !isLikelyNarration) {
        // Infer a nearby speaker for spoken quotes embedded inside action narration.
        const fallbackSpeakerName = immediateInlineSpeaker || inferredSpokenSpeaker || getSpokenQuoteSpeakerName(sameLinePrevText, validCharacters);
        if (!fallbackSpeakerName) continue;
        if (!hasSameLineSpeaker && !immediateInlineSpeaker) {
          if (isNearDuplicateSpeechForSpeaker(speechBubbleEntries, fallbackSpeakerName, dialogueText)) continue;
          if (isCoveredByExistingSpeechBubble(speechBubbleEntries, dialogueText)) continue;
        }
        pushSpeechBubble(fallbackSpeakerName, dialogueText, match.index);
      }
    }
  }

  // [v2.22] 「吹き出し描くな」指示を廃止。セリフが無い場合でも描画を阻害しない
  if (speechBubbleEntries.length === 0) {
    if (options.forImagePrompt) {
      const layout = renderBalloonLayout(layoutSource, []);
      if (options.layoutOnly) return layout;
    }
    if (options.asEntries) return [];
    return "(Characters interact without dialogue in this panel)";
  }
  const orderedEntries = speechBubbleEntries
    .sort((a, b) => a.order - b.order || a.sequence - b.sequence);
  const entryValue = ({speaker, text, sourceSpeaker}) => ({speaker, text, ...(options.withSourceSpeaker ? {sourceSpeaker} : {})});
  if (options.asEntries && !options.forImagePrompt) return orderedEntries.map(entryValue);

  if (options.forImagePrompt) {
    const rear = extractExplicitRearSubject(fullPanelText, collectCastNameEntries(castList));
    const rearSubject = rear.subject;
    const offscreen = readOffscreenCast(fullPanelText, castList, orderedEntries.map(entry => entry.speaker));
    const croppedHeads = readCroppedSpeakerHeads(fullPanelText, castList, orderedEntries.map(entry => entry.speaker));
    const frameEdgeSpeakers = new Set([...offscreen, ...croppedHeads]);
    const captionIndexes = new Set();
    const fullLayout = renderBalloonLayout(layoutSource, orderedEntries, rearSubject, ['unresolved', 'ambiguous'].includes(rear.status), validCharacters, frameEdgeSpeakers, captionIndexes);
    const printEntries = orderedEntries.map((entry, index) => captionIndexes.has(index)
      ? entry : { ...entry, text: formatBubblePeriods(entry.text, options.showBubblePeriods) });
    const layout = options.compactMetadata
      ? fullLayout.replace(/^ BALLOON LAYOUT \(NEVER PRINT; (?:panel-local x=0 left\/1 right, y=0 top\/1 bottom|x=0 left\/1 right); preserve Camera\/Action\): /, ' BALLOON LAYOUT: ')
      : fullLayout;
    const offscreenTargets = orderedEntries.flatMap((entry,index) => frameEdgeSpeakers.has(entry.speaker) ? [`B${index+1}=>[${entry.speaker}] frame_edge`] : []);
    const croppedNames = [...croppedHeads].filter(name => !offscreen.has(name));
    const croppedContract = croppedNames.length
      ? ` For ${croppedNames.map(name => `[${name}]`).join(', ')}, keep the head outside the frame and preserve the scripted visible body parts.`
      : '';
    const entireBodyContract = orderedEntries.some(entry => offscreen.has(entry.speaker)) ? ', never expose the offscreen body or face' : '';
    const offscreenContract = offscreenTargets.length ? `\nOFFSCREEN VOICE: ${offscreenTargets.join('; ')}. This panel overrides global visible mouth/head tail rules: point the tail toward the scripted frame edge/direction; retain speech ownership${entireBodyContract}.${croppedContract}` : '';
    if (options.layoutOnly) return layout + offscreenContract;
    if (options.asEntries) return printEntries.map(entryValue);
    // 上位台本には本文だけを再掲し、話者名は各コマの尻尾メタデータに一元化する。
    if (options.forScriptLock) {
      const values = printEntries.map((entry, index) => `B${index + 1}=${JSON.stringify(entry.text)}`).join('; ');
      return `TEXT (PRINT VALUES ONLY): ${values}.`;
    }
    // Order and ownership share entries; body coordinates remain composition-dependent.
    const visibleText = printEntries
      .map((entry, index) => `B${index + 1}=${JSON.stringify(entry.text)}${!options.compactMetadata && orderedEntries.length > 1 ? ` [${index === 0 ? 'RIGHTMOST' : index === orderedEntries.length - 1 ? 'LEFTMOST' : `LEFT OF B${index}`}]` : ''}`)
      .join('; ');
    const tailTargets = orderedEntries
      .map((entry, index) => entry.speaker ? `B${index + 1}->[${entry.speaker}]` : '')
      .filter(Boolean)
      .join('; ');
    const mappedSpeakers = orderedEntries.filter((entry) => entry.speaker);
    // A validated layout already carries every speaker, endpoint and route.
    // Native compact pages hoist its nonprinting/order rules, not authored data.
    const metadataSeparator = options.separateMetadata ? '\n' : ' ';
    if (options.compactMetadata && layout) return `TEXT (PRINT VALUES ONLY): ${visibleText}.${metadataSeparator}${layout.trimStart()}${offscreenContract}`;
    if (mappedSpeakers.length >= 1) {
      const endpointTargets = orderedEntries
        .map((entry, index) => entry.speaker
          ? `B${index + 1}=>[${entry.speaker}] ${offscreen.has(entry.speaker) ? 'frame_edge (offscreen voice; never reveal body/face)' : croppedHeads.has(entry.speaker) ? 'frame_edge (head outside frame)' : entry.speaker === rearSubject ? 'visible rear-head contour (never expose mouth)' : ['unresolved', 'ambiguous'].includes(rear.status) ? 'visible contour from scripted Camera (never expose a hidden mouth)' : 'mouth/head'}`
          : `B${index + 1}=>match the visually speaking character`)
        .join('; ');
      // Compact native pages declare order and proximity once at page level.
      // Compact compiler metadata here, never by replacing authored text.
      return `TEXT (PRINT VALUES ONLY): ${visibleText}.${metadataSeparator}TAIL TIP LOCK (NEVER PRINT${options.compactMetadata ? '' : '; proximity never reassigns'}): ${endpointTargets}.${layout}${offscreenContract}`;
    }
    return `TEXT (PRINT VALUES ONLY): ${visibleText}.${metadataSeparator}TAILS (METADATA; NEVER PRINT NAMES): ${tailTargets || 'match the visually speaking character'}.`;
  }

  return orderedEntries
    .map((entry, index) => {
      const speakerTag = entry.speaker ? ` [${entry.speaker}]` : '';
      return `(Speech Bubble ${index + 1}${speakerTag}: ${JSON.stringify(entry.text)})`;
    })
    .join(', ');
};

const DIRECT_ADDRESS_SUBJECT_RE = /(?:読者|観客|視聴者|カメラ|配信|撮影|レンズ|第四の壁|メタフィクション|reader|viewer|audience|camera|livestream|broadcast|filming|fourth\s+wall|metafiction)/i;
const DIRECT_ADDRESS_ACTION_RE = /(?:話しかけ|呼びかけ|語りかけ|訴えかけ|目線を向け|正面を向|見つめ|address(?:es|ing)?|speak(?:s|ing)?\s+to|talk(?:s|ing)?\s+to|look(?:s|ing)?\s+(?:at|into)|face(?:s|ing)?|stare(?:s|ing)?|gaze(?:s|ing)?)/i;
const CAMERA_FACING_NEGATION_RE = /(?:(?:画面|カメラ|読者|観客|視聴者)[^\n。]{0,48}(?:厳禁|禁止|避け|しない|させない|向けない|見ない|見ていない|向かない|向いていない)|(?:never|do\s+not|don't|must\s+not|avoid|no\s+one|nobody)[^.\n]{0,48}(?:camera|reader|viewer|audience))/i;
const CAMERA_INSTRUCTION_LINE_RE = /^\s*\[?\s*(?:Camera|カメラワーク|CameraWork|Camera\s*Work)\s*[:：][^\n]*$/gim;
const EXPLICIT_DETAIL_CAMERA_RE = /(?:手元|真上|俯瞰|上から|超接写|接写|クローズアップ|overhead|high[- ]angle|top[- ]?down|hand[- ]?detail|macro|close[- ]?up)/i;
const EXPLICIT_REAR_CAMERA_RE = /(?:肩越し|肩ごし|背後(?:から|寄り)|背越し|over[ -]the[ -]shoulder|\bOTS\b|rear[ -]three[ -]quarter)/i;
const FUNCTIONAL_PRESENTATION_ACTION_RE = /(?:\bsubmit(?:s|ted|ting)?\b|\bpresent(?:s|ed|ing)?\b|\bshow(?:s|ed|ing)?\b|提出|提示|見せ|差し出)/i;
const FUNCTIONAL_SELF_USE_ACTION_RE = /(?:\bread(?:s|ing)?\b|\boperate(?:s|d|ing)?\b|読む|読ん|操作|確認|(?:画面|文面|書類|本|地図|カード|表示)[^。\n]{0,24}(?:見る|見て|見つめ|凝視))/i;
const INTERPERSONAL_STAGING_RE = /(?:話しかけ|語りかけ|呼びかけ|問いかけ|会話|相談|議論|打ち合わせ|返事|答え|叫ぶ|反応|リアクション|向かい合|見つめ合|振り向|speak(?:s|ing)?\s+to|talk(?:s|ing)?\s+to|ask(?:s|ing)?|answer(?:s|ing)?|repl(?:y|ies|ying)|respond(?:s|ing)?|react(?:s|ing)?|conversation|discuss(?:es|ing)?|shout(?:s|ing)?)/i;
const LISTENER_OR_REACTOR_CUE_RE = /(?:全員|一同|みんな|相手|聞き手|編集者(?:たち|一同|[0-9０-９一二三四五六七八九十]+人)?|メンバー(?:たち|一同|[0-9０-９一二三四五六七八九十]+人)?|仲間(?:たち|一同)?|リアクション|反応|→|listeners?|interlocutors?|editors?|the\s+group|everyone|all\s+of\s+them|reactors?)/i;

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildExplicitStagingSides = (text, castNames) => {
  const marker = String(text).match(/\[USER STAGING LOCK - ABSOLUTE\]\s*:\s*([^\n]+)/i)?.[1] || '';
  if (!marker) return '';

  const sentences = marker.split(/(?<=[。！？!?])\s*/u).filter(Boolean);
  for (const sentence of sentences) {
    const sentenceNames = castNames.filter((name) => sentence.includes(name));
    if (sentenceNames.length < 2) continue;

    for (const target of sentenceNames) {
      const escapedTarget = escapeRegex(target);
      const japaneseTarget = new RegExp(`${escapedTarget}(?:の方)?に(?:向かって)?(?:話しかけ|語りかけ|呼びかけ|問いかけ)`);
      const englishTarget = new RegExp(`(?:speak|talk|address)(?:s|ed|ing)?\\s+to\\s+\\[?${escapedTarget}\\]?`, 'i');
      if (!japaneseTarget.test(sentence) && !englishTarget.test(sentence)) continue;

      const sources = sentenceNames.filter((name) => name !== target);
      if (sources.length === 0) continue;
      return `SIDES> [${target}] ↔ ${sources.map((name) => `[${name}]`).join(',')}; three-quarter or rear/OTS staging; never lens/front; overrides placement.`;
    }
  }
  return '';
};

const extractExplicitRearSubject = (text, castEntries) => {
  const castNames = [...new Set(castEntries.flatMap(entry => entry.aliases))].sort((a, b) => b.length - a.length);
  const resolve = names => {
    const actors = [...new Set(castEntries.filter(entry => entry.aliases.some(alias => names.includes(alias))).map(entry => entry.nameOnly))];
    return actors.length === 1 ? {status: 'resolved', subject: actors[0]} : {status: 'ambiguous', subject: ''};
  };
  // Latin aliases must match whole identifiers (Alpha is not SuperAlpha).
  const boundedName = name => `${/^[A-Za-z0-9_]/.test(name) ? '(?<![A-Za-z0-9_])' : ''}${escapeRegex(name)}${/[A-Za-z0-9_]$/.test(name) ? '(?![A-Za-z0-9_])' : ''}`;
  // 台詞内の比喩は除外し、Camera行とト書きの明示構図を読む。
  const cameraText = (String(text || '').match(CAMERA_INSTRUCTION_LINE_RE) || []).join(' ');
  // Visible shoulder anatomy alone does not specify a rear camera position.
  const shoulderCamera = EXPLICIT_REAR_CAMERA_RE.test(cameraText) || /shoulder[ -](?:shot|view)|ショルダー(?:ショット|ビュー)/i.test(cameraText);
  const actionText = String(text || '').replace(CAMERA_INSTRUCTION_LINE_RE, '').replace(/[「『"][^」』"\n]*[」』"]/g, '')
    .split(/(?<=[。!?！？])|\n/u)
    .filter(clause => {
      // An in-scene observer's sightline is not the camera's vantage point.
      const observer = castNames.some(name => new RegExp(`${boundedName(name)}(?:は|が|\\s+(?:looks?|watches?|peeks?))`, 'i').test(clause));
      const gaze = /見る|見つめ|見守|覗|視線|目を|look|watch|peek/i.test(clause);
      const camera = /撮影|撮る|カメラ|画角|ショット|camera|shot|filmed|viewpoint/i.test(clause);
      return !(observer && gaze && !camera);
    }).join(' ');
  const castNamePattern = castNames.map(escapeRegex).join('|');
  // Cameraの撮影位置を優先し、Action内の人物の立ち位置を撮影位置と取り違えない。
  for (const [source, isCamera] of [[cameraText, true], [actionText, false]]) {
    const explicitShoulderSubject = castNames.filter((name) => {
      const escapedName = boundedName(name);
      // 衣装・役割の修飾語は許可するが、文の区切りや別人物まで跨いで
      // 肩越しの撮影対象を取り違えない。
      const japaneseShoulder = new RegExp(`\\[?${escapedName}\\]?(?:の(?:(?!${castNamePattern})[^\\n、，,。.!?！？;；はがを]){0,48}?)?(?:右|左)?(?:肩|ショルダー)(?:越し|ごし)`, 'i');
      const englishShoulder = new RegExp(`(?:over|from\\s+behind|behind)\\s+(?:the\\s+)?\\[?${escapedName}\\]?(?:['’]s)?\\s+(?:(?:right|left)\\s+)?shoulder`, 'i');
      return japaneseShoulder.test(source) || englishShoulder.test(source);
    });
    if (explicitShoulderSubject.length) return resolve(explicitShoulderSubject);
    if (isCamera && shoulderCamera) {
      const foregroundSubject = castNames.filter((name) => {
        const escapedName = boundedName(name);
        const japaneseForeground = new RegExp(`(?:手前|前景)(?:の)?(?:右|左)?\\s*\\[?${escapedName}\\]?|\\[?${escapedName}\\]?[^\\n、，,。.!?！？;；]{0,36}(?:を|が|は)?(?:手前|前景)(?:に|で)?`, 'i');
        const englishForeground = new RegExp(`(?:foreground|camera[- ]side)[^\\n,.!?;]{0,36}\\[?${escapedName}\\]?|\\[?${escapedName}\\]?[^\\n,.!?;]{0,36}(?:in|at|as)\\s+(?:the\\s+)?(?:foreground|camera[- ]side)`, 'i');
        return japaneseForeground.test(source) || englishForeground.test(source);
      });
      if (foregroundSubject.length) return resolve(foregroundSubject);
      const rearSubject = castNames.filter((name) => {
        const escapedName = boundedName(name);
        const japaneseRear = new RegExp(`\\[?${escapedName}\\]?の(?:右|左)?(?:後方|後ろ|背後|背中側)`, 'i');
        const englishRear = new RegExp(`(?:from\\s+)?behind\\s+(?:the\\s+)?\\[?${escapedName}\\]?(?![\\p{L}\\p{N}_])`, 'iu');
        return japaneseRear.test(source) || englishRear.test(source);
      });
      if (rearSubject.length) return resolve(rearSubject);
    }
    // A named but unregistered shoulder must not be replaced by another actor.
    if (/(?:[\p{L}\p{N}_]+の(?:右|左)?(?:肩|ショルダー)(?:越し|ごし)|(?:over|behind)\s+(?:the\s+)?[\p{L}\p{N}_]+[’']s\s+(?:(?:right|left)\s+)?shoulder)/iu.test(source)) {
      return {status: 'unresolved', subject: ''};
    }
  }
  return {status: 'unspecified', subject: ''};
};

// 明示された左右・前後関係を、台詞順から作る既定スロットで上書きしない。
const hasScriptedSpatialStaging = (text = '') => {
  const camera = (String(text).match(CAMERA_INSTRUCTION_LINE_RE) || []).join(' ');
  const action = String(text).replace(/[「『"][^」』"\n]*[」』"]/g, '');
  return /左|右|手前|奥|前景|中景|後景|背後|後方|肩越し|foreground|midground|background|behind|over[ -]the[ -]shoulder|front[- ](?:left|right)|rear/i.test(camera)
    || /(?:画面|コマ)(?:の)?(?:右|左)|(?:左|右)(?:手前|奥|前景|端)|(?:前景|中景|後景)|screen[- ](?:left|right)|foreground|midground|background/i.test(action);
};

const buildRequiredDepthAssignment = (speakers, listeners, requireVisibleRear = false, explicitRearSubject = '', functionalActionMode = '', preserveScriptedGaze = false, rearStatus = 'unspecified') => {
  if (!requireVisibleRear) {
    return 'VIEWPOINT FREEDOM: three-quarter/profile; bold height/tilt/foreshortening; no forced rear shoulder.';
  }
  const participants = [...new Set([
    ...speakers,
    ...listeners,
    ...(explicitRearSubject ? [explicitRearSubject] : [])
  ])];
  const partner = participants.includes(explicitRearSubject)
    ? explicitRearSubject
    : (speakers[1] || listeners[0] || 'described listener group');
  const primary = speakers.find((name) => name !== partner)
    || listeners.find((name) => name !== partner)
    || speakers[0]
    || 'active speaker';
  const primaryLabel = primary === 'active speaker' ? primary : `[${primary}]`;
  const partnerLabel = partner === 'described listener group' ? partner : `[${partner}]`;
  const functionalConsequence = functionalActionMode
    ? 'OTS FUNCTIONAL FACE CONSEQUENCE: Use the reader/operator or recipient explicitly described in Action, never Camera-side position. read/operate=self; submit/present/show=recipient. Preserve scripted contact/gaze/projection; derive visible front/back/edge from those relations.'
    : 'OTS FUNCTIONAL FACE CONSEQUENCE: Action target—read/operate=self; submit/present/show=recipient; visibility follows target side.';
  if (['unresolved', 'ambiguous'].includes(rearStatus)) {
    return `EXPLICIT REAR CAMERA: preserve the shoulder specified in Camera; never assign an actor from dialogue order. Keep scripted head turns, gaze, foreground/depth and visible contours; never expose a hidden mouth for a tail. ${functionalConsequence}`;
  }
  if (preserveScriptedGaze) {
    return `EXPLICIT REAR CAMERA: camera is physically behind ${partnerLabel}'s shoulder; rear head/shoulder FG. Scripted turns/gaze; hidden acting via head/shoulders/weight; no forced front/profile. ${functionalConsequence}`;
  }
  const visibleRearCheck = requireVisibleRear
    ? `${explicitRearSubject ? ' EXPLICIT REAR CAMERA:' : ''} VISIBLE REAR DEPTH CHECK: camera is physically behind ${partnerLabel}'s shoulder; show the back of ${partnerLabel}'s head or shoulder foreground, facing ${primaryLabel}, not as backdrop. Do NOT show ${partnerLabel}'s face front-on. ${functionalConsequence}`
    : '';
  return `DEPTH ASSIGNMENT (REQUIRED): ${primaryLabel} PRIMARY THREE-QUARTER toward ${partnerLabel}; ${partnerLabel} BACK-THREE-QUARTER OR OVER-THE-SHOULDER PARTNER toward ${primaryLabel}. Do not render this exchange as two reader-facing frontal poses.${visibleRearCheck}`;
};

// A completed action can identify an object without putting its former actor
// in this shot. Apply this only when both the explicit headcount and Camera
// independently identify the current cast. Keep ambiguous continuing actions.
const currentCastMentionText = (source, castList) => {
  const lookup = buildCastLookup(castList);
  const aliases = Object.keys(lookup).sort((a, b) => b.length - a.length);
  // Receiving an earlier statement is not visual evidence that its author is
  // in this shot. Mask only this reference occurrence; independent present
  // action, Camera mentions and actual dialogue still establish that actor.
  const causal = aliases.length ? new RegExp(`(${aliases.map(escapeRegex).join('|')})(?=の(?:(?:言葉|発言|提案|説明|指示|呼びかけ)を受け(?:て|[、,\\s]|$)|(?:動き|行動|反応)に続いて))`, 'gu') : null;
  let text = causal ? String(source || '').replace(causal, name => ' '.repeat(name.length)) : String(source || '');
  // Turning toward someone's direction or directing a gaze can be played
  // with that person outside the shot. Keep other mentions and dialogue.
  if (aliases.length) {
    const names = aliases.map(escapeRegex).join('|');
    const direction = new RegExp('(' + names + ')(?=の(?:いる)?方向(?:へ|に|を))', 'gu');
    const gaze = new RegExp('((?:目線|視線|目)を)(' + names + ')(?=(?:へ|に)(?:向け|送|投げ))', 'gu');
    text = text.replace(direction, name => ' '.repeat(name.length))
      .replace(gaze, (match, prefix, name) => prefix + ' '.repeat(name.length));
  }
  // A reserved receiving area belongs to the later breakout's connected body,
  // not a second actor in this frame. Keep the actual staging prose unchanged.
  const reservation=aliases.length?new RegExp(`(?:後続|別|次)(?:の)?コマから(${aliases.map(escapeRegex).join('|')})[^。！？\\n]{0,35}(?:空間|余白|場所)(?:を|は)[^。！？\\n]{0,12}(?:残す|空ける|確保する)`, 'gu'):null;
  if(reservation)text=text.replace(reservation,(match,name)=>match.replace(name,' '.repeat(name.length)));
  const laterReservation=aliases.length?new RegExp(`(${aliases.map(escapeRegex).join('|')})[^。！？\\n]{0,24}(?:後続|別|次)(?:の)?コマから[^。！？\\n]{0,40}(?:空間|余白|場所|位置)(?:を|は)[^。！？\\n]{0,16}(?:残す|空け|確保)`,'gu'):null;
  if(laterReservation)text=text.replace(laterReservation,(match,name)=>match.replace(name,' '.repeat(name.length)));
  const evidence = text.replace(BALLOON_LAYOUT_LINE_RE, match => ' '.repeat(match.length))
    .replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, match => ' '.repeat(match.length));
  const counts = [...evidence.matchAll(/(?:画面|画角|フレーム)内(?:は|には)[^。！？\n]*?([0-9０-９一二三四五六七八九十]+)人(?:だけ|のみ)?(?=[。！？\n]|$)/gu)]
    .map(match => {
      const value = match[1].normalize('NFKC');
      return /^\d+$/.test(value) ? Number(value) : '一二三四五六七八九十'.indexOf(value) + 1;
    });
  if (!counts.length || counts[0] < 1 || new Set(counts).size !== 1) return text;
  if (!aliases.length) return text;
  const camera = (evidence.match(CAMERA_INSTRUCTION_LINE_RE) || []).join(' ');
  const offscreen = readOffscreenCast(evidence, castList);
  const cameraCast = new Set(aliases.filter(name => camera.includes(name) && !offscreen.has(lookup[name])).map(name => lookup[name]));
  if (cameraCast.size !== counts[0]) return text;
  const clause = new RegExp(`(^|[。！？!?、,；;\\n:：]\\s*)(${aliases.map(escapeRegex).join('|')})(?:が|の)([^。！？!?、,；;\\n]{1,60}?[ただ])([\\p{Script=Han}\\p{Script=Katakana}A-Za-z0-9０-９ー]{1,30})(?:は|が)([^。！？!?、,；;\\n]{1,80})(?=[。！？!?、,；;\\n]|$)`, 'gmu');
  return text.replace(clause, (match, prefix, name, pastAction, object, state, offset) => {
    if (cameraCast.has(lookup[name]) || evidence.slice(offset, offset + match.length) !== match
      || aliases.some(alias => object.includes(alias)) || /(?:て|で)(?:い|おっ)た$/u.test(pastAction)) return match;
    // Object location or a completed/passive object state is evidence of the
    // object, not of the earlier actor. An active main verb (e.g. creaking),
    // nominalized event, or accusative object with an implicit actor is not.
    const objectState = /に(?:は)?(?:ある|在る)(?:$|[。\s])|(?:れ|られ)(?:て(?:いる|ある)|た)?$/u.test(state);
    if (!objectState) return match;
    return prefix + match.slice(prefix.length + name.length);
  });
};

export const buildPanelEyeLineRule = (panelText, castList) => {
  const text = String(panelText || '');
  const offscreen = readOffscreenCast(text, castList);
  const dialogue = extractDialogueOnly(text, castList);
  const speakers = [...dialogue.matchAll(/Speech Bubble \d+ \[([^\]]+)\]/g)]
    .map((match) => match[1].trim())
    .filter((name, index, names) => name && names.indexOf(name) === index && !offscreen.has(name));
  const actionAndDialogueText = currentCastMentionText(text, castList).replace(CAMERA_INSTRUCTION_LINE_RE, '');
  const castEntries = collectCastNameEntries(castList);
  const canonicalCastNames = [...new Set(castEntries.map(entry => entry.nameOnly))];
  const mentionedCastNames = canonicalCastNames
    .filter((name) => actionAndDialogueText.includes(name) && !offscreen.has(name));
  const rear = extractExplicitRearSubject(text, castEntries);
  const explicitRearSubject = rear.subject;
  const cameraText = (text.match(CAMERA_INSTRUCTION_LINE_RE) || []).join(' ');
  const requestedRearCamera = rear.status !== 'unspecified' || EXPLICIT_REAR_CAMERA_RE.test(cameraText);
  const explicitDetailCamera = !explicitRearSubject && EXPLICIT_DETAIL_CAMERA_RE.test(cameraText);
  const functionalActionMode = FUNCTIONAL_PRESENTATION_ACTION_RE.test(actionAndDialogueText)
    ? 'presentation'
    : FUNCTIONAL_SELF_USE_ACTION_RE.test(actionAndDialogueText)
      ? 'self-use'
      : '';
  // Direct address must be one positive action clause, not a camera mention
  // combined with an unrelated actor's gaze elsewhere in the panel.
  const explicitDirectAddress = extractActionOnly(text).split(/[。！？!?;\n]|\.(?:\s|$)/u).some(clause =>
    !CAMERA_FACING_NEGATION_RE.test(clause)
    && DIRECT_ADDRESS_SUBJECT_RE.test(clause)
    && DIRECT_ADDRESS_ACTION_RE.test(clause));
  const stagedSpeakerAndListener = speakers.length === 1
    && INTERPERSONAL_STAGING_RE.test(actionAndDialogueText)
    && (mentionedCastNames.length >= 2 || LISTENER_OR_REACTOR_CUE_RE.test(actionAndDialogueText));

  if (explicitDirectAddress) {
    return 'DIRECT-ADDRESS EXCEPTION: camera-facing is allowed only for the explicit in-story address; all others retain their scripted gaze targets.';
  }
  const scriptedGaze = /視線|目線|目は|目を|振り返|気にして|見つめ|見据|凝視|注視|眺め|見上げ|見下ろ|睨|を見る|を見返|へ振り向|へ顔を向け|\b(?:gaze|looks? at|watches?)\b/i.test(extractActionOnly(text));
  if (/\[USER STAGING LOCK - ABSOLUTE\]/i.test(actionAndDialogueText)) {
    const stagingSides = buildExplicitStagingSides(actionAndDialogueText, mentionedCastNames);
    const listeners = mentionedCastNames.filter((name) => !speakers.includes(name));
    return `EYE-LINE LOCK: obey USER STAGING LOCK exactly for speakers and listeners; never lens/front unless explicit direct address. ${stagingSides} ${buildRequiredDepthAssignment(speakers, listeners, requestedRearCamera, explicitRearSubject, functionalActionMode, true, rear.status)} Camera preserves the scenario direction.`;
  }
  if (scriptedGaze) {
    const listeners = mentionedCastNames.filter(name => !speakers.includes(name));
    const cameraLock = requestedRearCamera
      ? buildRequiredDepthAssignment(speakers, listeners, true, explicitRearSubject, functionalActionMode, true, rear.status)
      : explicitDetailCamera ? 'EXPLICIT DETAIL CAMERA LOCK: preserve overhead/detail framing and depth.' : 'Preserve scripted camera and depth.';
    return `EYE-LINE LOCK: keep each actor's scripted gaze target; no forced mutual/lens gaze. ${cameraLock}`;
  }
  if (speakers.length < 2 && !stagedSpeakerAndListener) {
    if (requestedRearCamera) {
      const listeners = mentionedCastNames.filter((name) => !speakers.includes(name));
      return `EYE-LINE LOCK: preserve each scripted gaze target; never lens/front. ${buildRequiredDepthAssignment(speakers, listeners, true, explicitRearSubject, functionalActionMode, false, rear.status)} Camera preserves the scenario direction.`;
    }
    return explicitDetailCamera
      ? 'EXPLICIT DETAIL CAMERA LOCK: preserve the scripted overhead, hand-detail, or close-up framing; do not invent a rear shoulder or force frontal portraits.'
      : '';
  }

  const participants = mentionedCastNames.length > 0 ? mentionedCastNames : speakers;
  const listeners = participants.filter((name) => !speakers.includes(name));
  const roleStaging = speakers.length === 1
    ? (listeners.length > 0
      ? `[${speakers[0]}] addresses ${listeners.map((name) => `[${name}]`).join(', ')}; listeners look back.`
      : `[${speakers[0]}] addresses the described listener group; group looks back.`)
    : `${speakers.map((name) => `[${name}]`).join(' ↔ ')} address their counterparts; reactors watch the active speaker.`;

  if (explicitDetailCamera) {
    return `EYE-LINE LOCK: ${roleStaging} never lens/front. EXPLICIT DETAIL CAMERA LOCK: preserve the scripted overhead, hand-detail, or close-up framing; do not invent a rear shoulder or force frontal portraits. Camera preserves scenario direction.`;
  }

  return `EYE-LINE LOCK: ${roleStaging} never lens/front. ${buildRequiredDepthAssignment(speakers, listeners, requestedRearCamera, explicitRearSubject, functionalActionMode, false, rear.status)} Camera preserves scenario direction.`;
};

export const cleanseActionGagSymbols = (actionText) => {
  if (!actionText) return actionText;
  
  const gagSymbols = {
    'POPPING VEIN': 'a cartoon popping vein symbol (symbolic representation only, do NOT draw the letters "POPPING VEIN" or any text)',
    'POPPING VEINS': 'cartoon popping vein symbols (symbolic representation only, do NOT draw the letters "POPPING VEINS" or any text)',
    'LARGE SWEAT DROP': 'a cartoon sweat drop symbol on the head (symbolic representation only, do NOT draw the letters "LARGE SWEAT DROP" or any text)',
    'LARGE SWEAT DROPS': 'cartoon sweat drop symbols (symbolic representation only, do NOT draw the letters "LARGE SWEAT DROPS" or any text)',
    'SWEAT DROP': 'a cartoon sweat drop symbol (symbolic representation only, do NOT draw the letters "SWEAT DROP" or any text)',
    'SWEAT DROPS': 'cartoon sweat drop symbols (symbolic representation only, do NOT draw the letters "SWEAT DROPS" or any text)',
    'ANGER MARK': 'a cartoon anger mark (symbolic representation only, do NOT draw the letters "ANGER MARK" or any text)',
    'ANGER MARKS': 'cartoon anger marks (symbolic representation order, do NOT draw the letters "ANGER MARKS" or any text)',
    'SHOCK LINES': 'cartoon shock lines (symbolic representation only, do NOT draw the letters "SHOCK LINES" or any text)',
    'SPEED LINES': 'dynamic speed lines (symbolic representation only, do NOT draw the letters "SPEED LINES" or any text)'
  };
  
  let cleansed = actionText;
  for (const [key, replacement] of Object.entries(gagSymbols)) {
    const regex = new RegExp(`\\b${key}\\b`, 'gi');
    cleansed = cleansed.replace(regex, replacement);
  }
  return cleansed;
};

const WRITTEN_TEXT_CONTEXT_RE = /(?:\bwritten\b|\bhandwriting\b|air-writing|finger-writing|\bsignage\b|\bsign\b|\blabel\b|board text|screen text|printed text|text on|letters on|\bposter\b|\u6587\u5b57|\u6570\u5b57|\u6570\u5024|\u91d1\u984d|\u624b\u66f8\u304d|\u7a7a\u4e2d\u306b|\u66f8\u304b\u308c|\u66f8\u304f|\u66f8\u304d|\u66f8\u3044\u305f|\u770b\u677f|\u63b2\u793a|\u8cbc\u308a\u7d19|\u30dd\u30b9\u30bf\u30fc|\u9ed2\u677f|\u30db\u30ef\u30a4\u30c8\u30dc\u30fc\u30c9|\u30ce\u30fc\u30c8\u306b|\u7d19\u306b|\u8cc7\u6599|\u9805\u76ee|\u30b9\u30de\u30db\u753b\u9762|\u753b\u9762|\u30b9\u30af\u30ea\u30fc\u30f3|\u30e2\u30cb\u30bf\u30fc|\u30c7\u30a3\u30b9\u30d7\u30ec\u30a4|\u8868\u793a|\u901f\u5831|\u70b9\u6ec5|\u30d5\u30a9\u30f3\u30c8|\u5370\u5b57|\u523b\u5370|\u30e9\u30d9\u30eb|\u6a19\u8b58)/i;
const SOUND_CONTEXT_RE = /(?:sound|sfx|onomatopoeia|audio|hum|buzz|\u97f3|\u64ec\u97f3|\u52b9\u679c\u97f3|BGM|\u9cf4|\u30d6\u30fc\u30f3|\u30ce\u30a4\u30ba)/i;
// [v4.6.3] MOOD_CONTEXT_RE から頻出語（表情・反応・状態・感情）を除外。
// これらはセリフ周辺のト書きに頻繁に出現し、セリフのカギ括弧まで誤って置換してしまう原因となっていた。
const ACTION_QUOTED_TEXT_RE = /[\u300c\u300e"\u201c\u201d]([^\u300c\u300d\u300e\u300f"\u201c\u201d]{1,80})[\u300d\u300f"\u201c\u201d]/g;

const protectNonDialogueTextHints = (actionText) => {
  if (!actionText) return actionText;

  // A quoted list shares its owning clause. Contents of adjacent quotes are
  // data, not context that can reclassify another label as speech/mood/sound.
  const quotes = [...actionText.matchAll(ACTION_QUOTED_TEXT_RE)];
  const quoteContext = (offset) => {
    let first = quotes.findIndex(quote => quote.index === offset);
    let last = first;
    const isListGap = (left, right) => /^[\s、,，・/／]*$/.test(
      actionText.slice(left.index + left[0].length, right.index));
    while (first > 0 && isListGap(quotes[first - 1], quotes[first])) first--;
    while (last + 1 < quotes.length && isListGap(quotes[last], quotes[last + 1])) last++;
    const start = quotes[first].index;
    const end = quotes[last].index + quotes[last][0].length;
    return {
      leftContext: actionText.slice(Math.max(0, start - 60), start).replace(ACTION_QUOTED_TEXT_RE, '').split(/[。！？!?\n]/).at(-1),
      rightContext: actionText.slice(end, end + 60).replace(ACTION_QUOTED_TEXT_RE, '').split(/[。！？!?\n]/)[0],
    };
  };

  const removedSpokenQuoteMarker = '\uE000';
  const removedSoundQuoteMarker = '\uE001';
  const protectedText = actionText.replace(ACTION_QUOTED_TEXT_RE, (match, _content, offset, fullText) => {
    // [v4.6.2] 1〜2文字の引用（「へ」「O」など）は表情・記号として保護
    if (_content.length <= 2) {
      return match;
    }

    // [v4.6.5-fix2] セリフ判定: カギ括弧の直前にキャラ名パターン（片仮名/漢字/ひらがな + 任意の句読点）がある場合、
    // これはセリフである可能性が極めて高い。extractActionOnly が除去し損ねたセリフを
    // ここで破壊すると extractDialogueOnly のフォールバックも失敗し、セリフが完全消失する。
    const immediateLeft = fullText.slice(Math.max(0, offset - 12), offset).trimEnd();
    // 直前が「キャラ名」パターン（CJK文字 + 任意の句読点・空白）で終わっている場合はスキップ
    // [v4.6.5-fix2] 句読点（、。）やカッコ閉じ（）の直後でもCJK文字がその前にあればセリフと判定
    const isLikelyDialogue = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u25A0-\u25FF■][、。！？!?）)」』\s]*$/.test(immediateLeft);
    // [v4.6.5-fix2] 文脈ウィンドウを56→30文字に縮小。
    // 隣接するセリフの語彙（「オーラ」「鳴らし」等）を誤って文脈として拾い、
    // MOOD_CONTEXT_RE / SOUND_CONTEXT_RE が誤マッチする問題を防止。
    const { leftContext, rightContext } = quoteContext(offset);
    const context = `${leftContext} ${rightContext}`;

    if (hasAcousticQuotePostContext(rightContext)) {
      return removedSoundQuoteMarker;
    }

    if (REPORTED_SOURCE_QUOTE_POST_RE.test(rightContext)
      || (REPORTED_SOURCE_QUOTE_PRE_RE.test(leftContext) && !hasSpokenQuotePostContext(rightContext))) {
      return match;
    }

    if (hasSpokenQuotePostContext(rightContext)) {
      return removedSpokenQuoteMarker;
    }

    if (SURFACE_QUOTE_POST_RE.test(rightContext) || WRITTEN_TEXT_CONTEXT_RE.test(context)) {
      return match;
    }

    if (SOUND_CONTEXT_RE.test(context)) {
      return removedSoundQuoteMarker;
    }

    if (isLikelyDialogue) {
      return match;
    }

    // Unclassified quoted context remains source data; it is not a new bubble.
    return match;
  });

  return protectedText
    .replace(/\uE001\s*(?:という|っていう)\s*(?=音|爆音|銃声|足音)/g, '')
    .replace(/\uE001\s*(?:と|って)\s*(?=鳴|響|聞こ|する)/g, '')
    .replace(/\uE001/g, '')
    .replace(/\uE000\s*(?:と|って)?\s*/g, '')
    .replace(/\uE000/g, '');
};

export const extractActionOnly = (fullPanelText, castList, placementRule = "") => {
  fullPanelText = normalizePanelStyleTags(fullPanelText);
  fullPanelText = String(fullPanelText).replace(BALLOON_LAYOUT_LINE_RE, '');
  fullPanelText = stripSourceMetadata(fullPanelText);
  const lines = fullPanelText.split('\n');

  const validCharacters = collectCastNames(castList);
  let activeStructuredSection = '';

  const actionLines = lines.filter(line => {
    if (NO_DIALOGUE_LINE_RE.test(line)) return false;
    if (PANEL_HEADER_RE.test(line)) {
      activeStructuredSection = '';
      return false;
    }
    const structuredSection = getStructuredScenarioSection(line);
    if (structuredSection) {
      activeStructuredSection = structuredSection;
      return false;
    }
    if (activeStructuredSection === 'visual' && isInstructionLine(line)) {
      activeStructuredSection = '';
    }
    if (activeStructuredSection === 'visual') {
      return line.trim() !== '';
    }
    const match = line.match(/^(.*?)(?:[:：]|「)/);
    let isDialogue = false;
    const isInstruction = isInstructionLine(line);
    if (match && match[1].trim() && !isInstruction) {
      let tempSpeaker = match[1].replace(/^(SFX|効果音|BGM|Action)/i, '').trim();
      tempSpeaker = unwrapSpeakerLabel(tempSpeaker);
      // [v4.6.4] キャスト名完全一致バイパス: 助詞を含むキャスト名（例: と■のよ■ゆき子）を正しく認識
      const normalizedSpeakerA = tempSpeaker.replace(/[\s・]/g, '');
      const isExactCastMatch = Boolean(parseCollectiveSpeaker(tempSpeaker, validCharacters)) || validCharacters.some(c => {
        const nameOnly = c.split(/[（(]/)[0].trim();
        const normalizedName = nameOnly.replace(/[\s・]/g, '');
        return nameOnly && (tempSpeaker === nameOnly || tempSpeaker === c || normalizedSpeakerA === normalizedName);
      });
      const heuristicName = speakerNameForHeuristics(tempSpeaker);
      const hasSentenceParticles = !isExactCastMatch && /[がをにでへはもとからまでより]/.test(heuristicName) && heuristicName.length > 5;
      const isNarrationSubject = isNarrationSubjectSpeakerCandidate(tempSpeaker, validCharacters);
      // [v4.6.3] extractDialogueOnly と閾値を統一（12→20）。不一致だとセリフがAction側に残り、protectNonDialogueTextHintsで破壊される
      const isTooLong = !isExactCastMatch && heuristicName.length > 20;
      // [v4.6.3] 照明・SE・演出など舞台指示用語をメタタグとして除外
      // [v4.6.10] 「セリフ」「台詞」「Dialogue」をメタタグに追加
      const isMetaTag = META_SPEAKER_LABEL_RE.test(tempSpeaker);
      // [v2.45] 効果音パターン検出
      const isSoundEffect = /^[^a-zA-Z]*([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])([ーッっ]*\1){1,}[ーッっ！!ン]*$/u.test(tempSpeaker.replace(/[（(].*$/, '').trim());
      const hasReactionTag = /[（(]\s*リアクション/i.test(match[1]);
      
      const isUnregisteredCharacterCategory = isUnregisteredCharacterCategorySpeaker(tempSpeaker, validCharacters);

      if (hasSentenceParticles || isNarrationSubject || isTooLong || isMetaTag || isSoundEffect || hasReactionTag || isUnregisteredCharacterCategory) {
        // Not a dialogue speaker (meta tag, sound effect, or reaction directive)
      } else if (isLikelyPerson(tempSpeaker, validCharacters) || isGenericShortSpeakerPrefix(tempSpeaker) || tempSpeaker === "全員" || tempSpeaker === "Speaker" || match[0].trim().endsWith(':') || match[0].trim().endsWith('：')) {
        isDialogue = true;
      }
    } else if (!isInstruction && line.trim().startsWith('「')) {
      const trimmedLine = line.trim();
      const isFullQuoteLine = /^「[^」]+」[？！。、!?\s]*$/.test(trimmedLine);
      if (isFullQuoteLine) {
        // [v4.2.0] ト書き（動作指示）や極端に短い名詞の誤検出防止
        const quoteContent = trimmedLine.match(/^「([^」]+)」/)?.[1] || '';
        const isStageDirection = /(?:ポーズ|表情|リアクション|アクション|身振り|手振り|仕草|動作|姿勢|佇まい|構え|目線|視線|沈黙|間|無言|独白|ジェスチャー|モーション|立ち姿|座り|しぐさ|ため息|溜息|息|うなずき|頷き|首振り|指差し|腕組み|ガッツポーズ|ドヤ顔|苦笑い|苦笑|微笑|爆笑|号泣|絶叫|フリーズ|硬直|脱力|崩れ落ち|土下座|敬礼|拍手|握手|ハイタッチ|決めポーズ|威圧|威嚇|震え|よろめき|のけぞり|ずっこけ|ツッコミ|突っ込み)/.test(quoteContent);
        const isTooShortForDialogue = quoteContent.length <= 4 && !/[がをにでへはもとからよねわ！？!?…。、]/.test(quoteContent);
        if (!isStageDirection && !isTooShortForDialogue) {
          isDialogue = true;
        }
      }
    }

    // [v4.6.3] コロン形式ト書き判定: extractDialogueOnly と同期
    if (isDialogue && match && (match[0].trim().endsWith(':') || match[0].trim().endsWith('：'))) {
      const restOfLine = line.substring(match.index + match[0].length);
      const hasNoQuotes = !/[「」]/.test(restOfLine);
      if (hasNoQuotes && restOfLine.trim().length > 15) {
        isDialogue = false;
      }
    }

    if (isDialogue) {
      const firstQuote = collectDialogueQuotes(line)[0];
      if (firstQuote && SURFACE_QUOTE_POST_RE.test(line.slice(firstQuote.end))) isDialogue = false;
    }

    const isHeader = line.match(/^\[\d+コマ目/);
    const isEmpty = line.trim() === '';
    return !isDialogue && !isHeader && !isEmpty;
  });

  const visualDirectionQuotes = [];
  let actionStr = actionLines.map((line) => {
    if (!STAGING_GAG_LINE_RE.test(line) && !ACOUSTIC_VISUAL_LINE_RE.test(line) && !SCENE_LETTERING_LINE_RE.test(line)) return line;
    const protectedLine = line.replace(ACTION_QUOTED_TEXT_RE, (match) => {
      const token = `\uE100${visualDirectionQuotes.length}\uE101`;
      visualDirectionQuotes.push(match);
      return token;
    });
    return stripMatchingStructuralWrapper(protectedLine);
  }).join(' ').trim();
  
  // [v2.30] Sanitize action string to remove common trailing onomatopoeia/gag SFX that causes unwanted speech bubbles
  actionStr = actionStr.replace(/[ 　]*(ズコー|ガーン|チーン|ドッ|バシッ|ドカーン|バーン)[。、！？!?\s]*$/g, '');
  
  // [v3.39] ト書き・リアクション指示のカッコを外し、テキストとしての描画を防ぐ
  actionStr = actionStr.replace(/[（(](?:Camera|Location|Outfit|EMOTION|状況(?:演出)?|Action|リアクション|Reaction|設定|背景|Background|カメラワーク|CameraWork|Camera\s*Work)[:：]?\s*(.*?)[)）]/gi, '$1');

  // [FIX] 角括弧で囲まれた制御タグ（[EMOTION: ...]・[Camera: ...] 等）が
  //   「visual only」のはずのアクション文に漏れ込むのを除去する。
  //   これらは画像モデルにとって制御トークン/ノイズであり、(1) ラベル文字をそのまま
  //   描画する、(2) パネルの Camera 欄と二重・競合してカメラ指定がブレる、
  //   (3) 不明な感情タグ（例: OVERDRIVE_SUSPENSE）が意図しない画風へ誘導する、
  //   といったシナリオ↔画像の不整合の原因になっていた。
  //   ※ EMOTION はパネルの PANEL STYLE LOCK 欄、Camera は Camera 欄で既に正規化済み。
  actionStr = actionStr.replace(/\[\s*(?:EMOTION|Camera|Location|Outfit|Action|Reaction|Background|カメラワーク|CameraWork|Camera\s*Work|Punchline)\s*[:：][^\]]*\]/gi, ' ');
  // [FIX] 「状況:」「Situation:」等のラベル語だけを除去し、後続の視覚描写本文は残す。
  actionStr = actionStr.replace(ACTION_VISUAL_LABEL_RE, ' ');
  // 上記除去で生じた連続スペースを圧縮
  actionStr = actionStr.replace(/[ 　]{2,}/g, ' ').trim();

  actionStr = actionStr || "Characters interacting dynamically based on dialogue.";

  // [v2.02] Duplication Removal: If character is already forced in placement, gently remove them from the explicit action subject if possible to prevent cloning hallucination
  if (placementRule) {
    validCharacters.forEach(c => {
      // Extract just the name part before any parenthesis if it exists (e.g. "人物A (Alias)" -> "人物A")
      const nameOnly = c.split('(')[0].trim();
      if (placementRule.includes(nameOnly)) {
        // Optional: We can replace exact matches of the name with pronouns or just strip it if it causes too much duplication, 
        // but a safer route for the prompt is to just let the action be, BUT we modify the overall layout rules instead below.
        // For now, we just pass the actionStr, but AI cloning is mostly solved by the rule additions we make to the main prompt.
      }
    });
  }

  return protectNonDialogueTextHints(cleanseActionGagSymbols(actionStr))
    .replace(/\uE100(\d+)\uE101/g, (_match, index) => visualDirectionQuotes[Number(index)] || '')
    .replace(/で\s*と(?=呟|つぶや|言|叫|話|問|答)/g, 'で')
    .replace(/([。！？!?])\s*と(?:呟|つぶや|言|叫|話|問|答)[^、。！？!?]*[、。]?/g, '$1')
    .replace(/[ 　]{2,}/g, ' ')
    .trim();
};

export const injectOutfitReminder = (actionText, activeOutfit) => {
  if (!activeOutfit) return actionText;
  return `(Outfit assignment: ${activeOutfit}) ${actionText}`;
};

export const extractPlacementRule = (fullPanelText, castList, options = {}) => {
  fullPanelText = normalizePanelStyleTags(fullPanelText);
  fullPanelText = stripSourceMetadata(fullPanelText);
  const compact = Boolean(options.compact);
  const monochrome = options.colorMode === 'monochrome';
  const lines = fullPanelText.split('\n');
  // [v2.28] EMOTIONタグ行・状況行をフィルタリングしてスピーカー抽出の汚染を防止
  const dialogLines = lines.filter(line => {
    const trimmed = line.trim();
    if (PANEL_HEADER_RE.test(trimmed)) return false;
    if (getStructuredScenarioSection(trimmed)) return false;
    if (/^\[EMOTION:/i.test(trimmed)) return false;
    if (/^状況(?:演出)?[：:]/i.test(trimmed)) return false;
    if (isInstructionLine(trimmed)) return false;
    return trimmed.includes('：') || trimmed.includes(':') || trimmed.includes('「');
  });

  // キャラ名バリデーション用リストと名寄せマップ
  const validCharsForPlacement = collectCastNames(castList);
  const charLookup = buildCastLookup(castList);

  let speakers = [];
  dialogLines.forEach(line => {
    const match = line.match(/^(.*?)(?:[:：]|「)/);
    if (match && match[1].trim()) {
      let speaker = unwrapSpeakerLabel(match[1].replace(/^(SFX|効果音|BGM|Action|状況(?:演出)?|EMOTION|[\(（].*?[\)）])/gi, ''));
      // [v4.6.4] キャスト名完全一致バイパス: 助詞を含むキャスト名（例: と■のよ■ゆき子）を正しく認識
      const normalizedSpeakerP = speaker.replace(/[\s・]/g, '');
      const isExactCastMatchP = validCharsForPlacement.some(c => {
        const normalizedName = c.replace(/[\s・]/g, '');
        return c === speaker || normalizedSpeakerP === normalizedName;
      });
      const hasSentenceParticles = !isExactCastMatchP && /[がをにでへはもとからまでより]/.test(speaker) && speaker.length > 5;
      const isNarrationSubjectP = isNarrationSubjectSpeakerCandidate(speaker, validCharsForPlacement);
      const isTooLong = !isExactCastMatchP && speakerNameForHeuristics(speaker).length > 12;
      // [v4.6.3] 照明・SE・演出など舞台指示用語をメタタグとして除外
      // [v4.6.10] 「セリフ」「台詞」「Dialogue」をメタタグに追加
      const isMetaTag = META_SPEAKER_LABEL_RE.test(speaker);
      const isSoundEffect = /^[^a-zA-Z]*([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])([ーッっ]*\1){1,}[ーッっ！!ン]*$/u.test(speaker.replace(/[（(].*$/, '').trim());
      const hasReactionTag = /[（(]\s*リアクション/i.test(match[1]);
      const isDummySpeaker = Boolean(parseCollectiveSpeaker(speaker, validCharsForPlacement)) || /^(全員|みんな|Speaker)$/i.test(speaker);
      if (hasSentenceParticles || isNarrationSubjectP || isTooLong || isMetaTag || isSoundEffect || hasReactionTag || isDummySpeaker) return;
      // [v4.6.3] コロン形式ト書き判定: extractDialogueOnly と同期
      if (match[0].trim().endsWith(':') || match[0].trim().endsWith('：')) {
        const restOfLine = line.substring(match.index + match[0].length);
        if (!/[「」]/.test(restOfLine) && restOfLine.trim().length > 15) return;
      }
      if (speaker && !/^(EMOTION|NORMAL|CHIBI_GAG|GEKIGA|SHOUJO|HORROR|BLANK|IMPACT|WATERCOLOR|RETRO|GLITTER|SHADOW|SPEED|FLASHBACK|UKIYOE|POP_ART|SKETCH|NEON|THICK_PAINT|PASTEL|CEL|DARK_ANIME|THIN_LINE|HIGH_SATURATION|SUMI_INK|MONOCHROME_ACCENT|GOLDEN_HOUR)$/i.test(speaker)) {
        // キャラ名判定と名寄せ
        const matchedChar = findSpeakerCastMatch(speaker, validCharsForPlacement);
        if (matchedChar || isLikelyPerson(speaker, validCharsForPlacement) || match[0].trim().endsWith(':') || match[0].trim().endsWith('：')) {
          const canonicalName = matchedChar ? charLookup[matchedChar] : speaker;
          if (!speakers.includes(canonicalName)) {
            speakers.push(canonicalName);
          }
        }
      }
    }
  });

  const offscreen = readOffscreenCast(fullPanelText, castList, speakers);
  speakers = speakers.filter(speaker => !offscreen.has(speaker));
  const hasMultipleBubbles = /\bB2=/.test(extractDialogueOnly(fullPanelText, castList, { forImagePrompt: true }));
  if (speakers.length >= 2) {
    const identities = speakers.map(name => `[${name}] (${compactIdentityTraits(getCharTraitsFromMatrix(name, castList, { monochrome }))})`).join('; ');
    if (compact) return `PLACEMENT/IDENTITY: ${identities}. Preserve Camera/Action body positions, depth and contacts; never derive body positions from dialogue order. Bubbles independent: B1 rightmost; B2/B3+ strictly leftward; never reverse; tails to actual speakers.`;
    return `PLACEMENT/IDENTITY: ${identities}. Preserve Camera/Action body positions, depth, framing and contacts; never derive body positions from dialogue order. Unspecified positions follow scene interaction, not fixed horizontal slots. Place bubbles in nearby negative space, right-to-left in dialogue order, with clear tails to actual speakers; reflow balloons without moving actors or obscuring faces, important hands and props. DO NOT MIRROR scripted staging.`;
  } else if (speakers.length === 1) {
    const traits0 = getCharTraitsFromMatrix(speakers[0], castList, { monochrome });
    if (readCroppedSpeakerHeads(fullPanelText, castList, speakers).has(speakers[0])) {
      return `CRITICAL PLACEMENT & IDENTITY: [${speakers[0]}] (${traits0 || 'see reference'}). Preserve the Camera/Action crop and visible body parts. Put balloons in clear space, right-to-left for multiple bubbles, with tails toward the scripted frame edge.`;
    }
    if (hasMultipleBubbles) return `CRITICAL PLACEMENT & IDENTITY: [${speakers[0]}] (${traits0 || 'see reference'}) is the speaking focus. Preserve Camera/Action body positions; bubbles independent: B1 rightmost; B2/B3+ strictly leftward in nearby empty space; tails reach [${speakers[0]}] mouth/head.`;
    return `CRITICAL PLACEMENT & IDENTITY: [${speakers[0]}] (${traits0 || 'see reference'}) is the speaking focus. Preserve Camera/Action body positions. Place the sole balloon body in empty space near [${speakers[0]}], not beside a different character; its speaker-facing tail must reach [${speakers[0]}] mouth/head.`;
  }
  return `CRITICAL PLACEMENT: Follow the natural dialogue flow.`;
};

const DIEGETIC_REPLICA_NOUN_PATTERN = '(?:ミニチュア|極小(?:の)?(?:人物|人|キャラ)?|縮小(?:版|模型|像)|ジオラマ|人形|フィギュア|鏡像|反射像|鏡の中|写真(?:の中|内)|画面(?:の中|内)|映像(?:の中|内)|絵(?:の中|内)|ポスター(?:の中|内)|miniature|diorama|replica|reflection|inside (?:a |the )?(?:screen|photo|picture|painting))';
const DIEGETIC_REPLICA_CUE_RE = new RegExp(DIEGETIC_REPLICA_NOUN_PATTERN, 'iu');

const extractDiegeticReplicaNames = (text, allPanelCharacters) => {
  // A later "画面には...写る" refers to the established device display,
  // not the manga's whole frame. Keep ordinary "画面内に立つ" physical.
  if(/再生画面|(?:カメラ|スマホ|端末|モニター)[^。！？\n]{0,20}画面/u.test(text)) {
    text=text.replace(/画面(?=には[^。！？\n]*(?:写|映|表示))/gu,'画面内');
  }
  text=text.replace(/再生画面/gu,'画面内');
  if (!DIEGETIC_REPLICA_CUE_RE.test(text)) return [];
  const contexts = String(text).split(/[。！？\n]/u).filter(part => DIEGETIC_REPLICA_CUE_RE.test(part));
  if (contexts.length === 0) return [];
  const count = allPanelCharacters.length;
  const countLabels = [String(count), '一二三四五六七八九十'[count - 1]].filter(Boolean);
  const groupPattern = `(?:全員|一同|みんな|全キャラ|全メンバー|everyone|all characters|${countLabels.map(label => `${label}人`).join('|')})`;
  const wholeCast = contexts.some(part => new RegExp(
    `(?:${DIEGETIC_REPLICA_NOUN_PATTERN}[^。！？\\n]*${groupPattern}|${groupPattern}[^。！？\\n]*${DIEGETIC_REPLICA_NOUN_PATTERN})`,
    'iu',
  ).test(part.normalize('NFKC')));
  const explicit = allPanelCharacters.filter(name => {
    const escapedName = escapeRegex(name.normalize('NFKC'));
    return contexts.some(part => {
      const normalized = part.normalize('NFKC');
      return new RegExp(
        `(?:${DIEGETIC_REPLICA_NOUN_PATTERN}(?:\\s*の\\s*|\\s+of\\s+|.{0,8}を写した|.{0,8}を模した)?${escapedName}|${escapedName}(?:\\s*の\\s*|.{0,8}としての|.{0,8}を写した)?${DIEGETIC_REPLICA_NOUN_PATTERN})`,
        'iu',
      ).test(normalized);
    });
  });
  return wholeCast ? [...allPanelCharacters] : explicit;
};

// PageCompositionの名前だけでは登場を確定しない。元コマの肯定的な描画指示を
// 照合し、無言のゲストと画中人物を分ける。引用・名前の表示・不在は根拠にしない。
const scriptedFigurePresence = (panelText, castList, candidates) => {
  if (!candidates.length) return [];
  const action = extractActionOnly(panelText, castList)
    .replace(/^\s*\[(?:Camera|EMOTION):[^\n]*$/gim, '')
    .replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, '');
  const absent = readOffscreenCast(action, castList, candidates);
  const clauses = action.split(/[。！？\n]/u);
  const figure = '(?:風刺)?(?:再現像|肖像|人物像|イラスト|姿|像)';
  const verticalMovement = /(?:タラップ|階段|石段|段差|梯子|はしご|スロープ|坂道|足場)(?:を|から|へ|に)[^が、。！？\n]{0,24}(?:[上下降]り(?:る|て|た|ながら|始め)|[上下登昇](?:る|っ[てた]|り(?:ながら|始め))|上が(?:る|っ[てた]))/gu;
  const nonVisibleMovement = /(?:画面外|画角外|フレーム外|予定|計画|つもり|と(?:話|説明|語|言))/u;
  const castNames = [...new Set([...collectCastNames(castList), ...candidates].filter(Boolean))];
  if (!castNames.length) return [];
  const actorNames = castNames.sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
  const actorSubject = new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}A-Za-z0-9])(${actorNames})(?:だけ|のみ)?(?:は|が|も)`, 'gu');
  const wornClothing = /(?:服|衣装|正装|礼服|喪服|羽織|着物|浴衣|作業着|普段着|スーツ|ジャケット|ジャンパー|コート|ドレス|シャツ|ワンピース|ローブ|ポンチョ|鎧|パーカー|帽子)\s*(?:姿(?:だ|である|です)?|を(?:着ている|着用している|羽織っている|まとっている|かぶっている))$/u;
  const hasNamedOutfit = (clause, name) => {
    const actor = [...clause.matchAll(actorSubject)][0];
    if (actor?.[1] !== name || nonVisibleMovement.test(clause)) return false;
    const prefix = clause.slice(0, actor.index).trim();
    if (prefix && !/^(?:写真|ポスター|絵|映像)(?:の中で|内で)$/u.test(prefix)) return false;
    const description = clause.slice(actor.index + actor[0].length).trim();
    return !/[、，,]|(?:明日|翌日|次回|回想する|想像する)/u.test(description) && wornClothing.test(description);
  };
  const hasNamedVerticalMovement = (clause, name) => !nonVisibleMovement.test(clause)
    && [...clause.matchAll(verticalMovement)].some(movement => {
      const precedingActors = [...clause.slice(0, movement.index).matchAll(actorSubject)];
      return precedingActors.at(-1)?.[1] === name;
    });
  return [...new Set(candidates)].flatMap(name => {
    if (!name || absent.has(name)) return [];
    const escaped = escapeRegex(name);
    const namedSubject=`(?<![\\p{Script=Han}\\p{Script=Katakana}A-Za-z0-9])${escaped}`;
    const bodySubject = new RegExp(`${namedSubject}の(?:大きな|小さな|巨大な|手前の|前景の)*(?:上半身|全身|半身|頭部|胴体|顔|頭|肩|腕|足|手)(?:だけ|のみ)?(?:は|が|も|を)`, 'u');
    const subject = new RegExp(`${namedSubject}(?:の${figure})?(?:だけ|のみ)?(?:は|が|も|を)`, 'u');
    const depiction = new RegExp(`(?:${escaped}の${figure}|(?:再現像|肖像|人物像)の${escaped}|(?:画面(?:の中|内)|映像(?:の中|内)|写真(?:の中|内)|絵(?:の中|内))の${escaped}|(?:写真|ポスター|絵|映像)(?:の中で|内で)${escaped}|${escaped}の(?:大きな|小さな)*(?:上半身|全身|半身|顔|頭部)(?:が|を)(?:写真|ポスター|絵|映像)に[^。！？\\n]{0,8}(?:描|写|映))`, 'u');
    const visible = clauses.filter(clause => (subject.test(clause)||bodySubject.test(clause))
      && (/立[つちっ]|座[るりっ]|歩[くきい]|走[るりっ]|踊|笑|振|見上|見下|頷|うなず|掲|持|傾|下ろ|伸|ひね|見守|待[つっ]|ポーズ|構え|手を|腕を|膝を|腰を|身を|顔を|体を|身体を|見える|映[るしっ]|写[るしっ]|描[くきいか]|見せ|保持|占める/u.test(clause)
        || hasNamedVerticalMovement(clause, name) || hasNamedOutfit(clause, name))
      && !/(?:描かない|描かず|描くな|表示しない|映さない|写さない|姿を見せない|姿を見せず|不在|登場しない|消えている)/u.test(clause));
    if (!visible.length) return [];
    return [{name, kind: visible.some(clause => !depiction.test(clause)) ? 'physical' : 'depicted'}];
  });
};

// Casting a supplied generic reference as a scripted role is not recognition of
// a real person's face. Bind only the unique unused-reference/role pair; leave
// multiple choices to the existing planner/rendering path without extra bodies.
export function resolveScriptedReferenceRoles(castList, storyText='', scriptedNames=[]) {
  const entries=collectCastNameEntries(castList),known=entries.flatMap(entry=>entry.aliases);
  const references=entries.filter(entry=>isGenericRoleSpeaker(entry.nameOnly)&&!entry.aliases.some(alias=>String(storyText).includes(alias)));
  if(!references.length)return {bindings:[],guests:[],unresolvedReferences:[]};
  const guests=[...new Set([...scriptedNames,...extractDialogueOnly(storyText,castList,{asEntries:true}).map(entry=>entry.speaker)])]
    .filter(name=>name&&!known.includes(name)&&!parseCollectiveSpeaker(name,collectCastNames(castList)));
  const bindings=guests.length===1&&references.length===1?[{referenceName:references[0].nameOnly,scriptedName:guests[0]}]:[];
  return {bindings,guests,unresolvedReferences:bindings.length||!guests.length?[]:references.map(entry=>entry.nameOnly)};
}
export function buildScriptedReferenceRoleInstruction({bindings,guests,unresolvedReferences}) {
  if(bindings.length)return bindings.map(({referenceName,scriptedName})=>`REFERENCE ROLE BINDING: [${referenceName}] reference appearance is assigned to scripted role [${scriptedName}]: ONE same physical actor, not an extra person. Preserve supplied appearance and scripted acting; this casting inference is not face identification. Labels are metadata, never printed.`).join('\n')+'\n';
  if(unresolvedReferences.length)return `REFERENCE ROLE ALLOCATION: generic appearance references ${JSON.stringify(unresolvedReferences)} are casting material for scripted guests ${JSON.stringify(guests)}. Infer fitting assignments from scene/traits in the existing plan; labels do not establish real identity. Do not add bodies for reference labels or remove a scripted visible guest. Metadata, never printed.\n`;
  return '';
}

// An explicitly recorded screen scene keeps its speakers inside that recording.
// A bare 「画面」 (the manga frame) or a name in dialogue is not such authority.
const screenOnlyCast = (panelText, castList, candidates) => {
  const action=extractActionOnly(panelText,castList)
    .replace(/「[^」]*」|『[^』]*』|"[^"\n]*"/gu,'');
  const clauses=action.split(/[。！？\n]/u);
  return [...new Set(candidates)].filter(name=>{
    const n=escapeRegex(name);
    const device='(?:モニター|テレビ|スクリーン|スマートフォン|スマホ|端末|ディスプレイ)';
    const screenContext=new RegExp(device,'u').test(action)?'|画面内':'';
    const title='(?:氏|さん|代表|書記局長|社長|選手)?';
    const depicted=new RegExp(`(?:${device}(?:の画面)?(?:内|の中)[^。！？\\n]{0,24}${n}|${n}${title}の(?:別個の|別の)?(?:記者)?会見映像|${n}の(?:映像|動画|写真|肖像)|(?:映像内|写真内${screenContext})の${n}|(?:映像|動画)に切り替わ[りる]、?\\s*${n}${title}(?:は|が))`,'u');
    const positive=clauses.some(clause=>depicted.test(clause)
      &&!/(?:描かない|映さない|表示しない|文字だけ|名前だけ)/u.test(clause));
    // A phone photo can be described in a separate sentence. Account for
    // every mention so a person also standing beside the viewer stays live.
    if(!positive && screenContext){
      const photo=new RegExp(`写真(?:の中|内)(?:では?|には?|の)[^。！？\\n]{0,60}?${n}の(?:顔|姿|上半身|全身)(?=が|は|を|だけ|も)`,'u');
      const caption=new RegExp(`写真の(?:顔|人物|姿)(?:は|が)${n}本人`,'u');
      const mentions=clauses.filter(clause=>clause.includes(name));
      if(mentions.some(clause=>photo.test(clause))){
        return mentions.every(clause=>clause.split(name).length===2
          && (photo.test(clause)||caption.test(clause))
          && !/(?:写っていな|写さな|写らな|描かな|映さな|表示しな|文字だけ|名前だけ|画面の外|現場で)/u.test(clause));
      }
    }
    const live=new RegExp(`${n}(?:は|が)[^。！？\\n]{0,14}(?:モニターの(?:横|隣|前)|画面の外|現場で|実際に登場)`,'u');
    return positive&&!clauses.some(clause=>live.test(clause));
  });
};

const explicitActorMotion = /(?:用意(?:して|する|しながら)|持(?:って|つ|ち)|握(?:って|る|り)|運(?:んで|ぶ|び)|座(?:って|る|り)|立(?:って|つ|ち)|歩(?:いて|く|き)|走(?:って|る|り)|見(?:る|て|つめ)|笑(?:って|う|い)|頷(?:いて|く|き)|うなず(?:いて|く|き)|話(?:して|す|しながら)|聞(?:いて|く|き)|画面外|画角外|フレーム外)/u;
// A continuation can describe the subject's body without naming them again.
// Only use a bare body-part clause, never another actor's following reaction.
const bodyActionParts = '(?:目|瞳|視線|背筋?|上体|首|顔|眉|口|肩|腕|腰|膝|[左右両片]?手)';
const bodyActionVerb = '(?:向け|落と|引[くきい]|上げ|下げ|動か|閉じ|開[くきけ]|伸ば|傾け|戻[すし]|反ら|すくめ|結[ぶびん]|支え|押さえ)';
const actorBodyReaction = new RegExp(`^[^、,，]{0,32}${bodyActionParts}(?:を|で)[^、,，]{0,24}${bodyActionVerb}`, 'u');
const actorBodyContinuation = new RegExp(`^\\s*${bodyActionParts}(?:を|で)`, 'u');

const framedShortSubject = (name, cameraLines) => {
  const body = '(?:上半身|全身|半身|頭部|顔|頭|肩|腕|手|胴体|背中|腰|脚|足|視線)(?:の輪郭)?';
  const placement = new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}A-Za-z0-9])${escapeRegex(name)}の(?:右|左)?${body}(?=[はがをもとや、，,。\\s]|$)[^。！？\\n]{0,36}(?:入れ|収め|捉え|映[すし]|写[すし]|見せ|残[すし]|描[くき])`, 'u');
  return cameraLines.some(line => placement.test(line)
    && !/(?:写真|肖像|画面内|映像内|絵の中|再現像|回想|画面外|画角外|映さない|描かない)/u.test(line));
};

// Resolve a short Japanese subject only with concrete evidence of their action
// or framing. Registering every name suffix globally would count words like 花/光.
const resolveLocalCastSubjects = (text, castList) => {
  const entries = collectCastNameEntries(castList);
  const quoted = /(「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”)/gu;
  const unquoted = text.replace(quoted, '');
  const cameraLines = unquoted.split('\n').filter(line => /^\s*\[?Camera\s*[:：]/iu.test(line));
  return text.split(quoted).map((part, index) => index % 2 ? part : part.replace(
    /((?:^|[。！？\n:：、])\s*(?:(?:奥|背景|後方|手前|画面[左右])(?:では|で|には|に))?)([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,12})(は|が)([^。！？\n]*)/gu,
    (clause, prefix, subject, particle, action) => {
      if (entries.some(entry => entry.aliases.includes(subject))) return clause;
      const candidates = entries.filter(entry => entry.nameOnly.length > subject.length && entry.nameOnly.endsWith(subject));
      if (candidates.length !== 1) return clause;
      const fragments = action.split(/[、,，]/u);
      const firstOtherActor = fragments.findIndex((fragment, fragmentIndex) => {
        if (fragmentIndex === 0) return false;
        const nextSubject = fragment.trim().match(/^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,12})(?:は|が|も)/u)?.[1];
        return nextSubject && entries.some(entry => entry !== candidates[0]
          && (entry.aliases.includes(nextSubject) || entry.nameOnly.endsWith(nextSubject)));
      });
      const [first, ...continuations] = firstOtherActor < 0 ? fragments : fragments.slice(0, firstOtherActor);
      const ownAction = [first, ...continuations].some(part => explicitActorMotion.test(part))
        || actorBodyReaction.test(first)
        || continuations.some(part => actorBodyContinuation.test(part) && actorBodyReaction.test(part));
      if (!ownAction && !framedShortSubject(subject, cameraLines)) return clause;
      return `${prefix}${candidates[0].nameOnly}${particle}${action}`;
    },
  )).join('');
};

const qualifiedCastAliases = castList => {
  const entries = collectCastNameEntries(castList);
  return entries.map(entry => ({ entry, alias: entry.nameOnly.includes('の') ? entry.nameOnly.split('の').at(-1) : '' }))
    .filter(({ alias }) => alias.length >= 2 && !entries.some(entry => entry.aliases.includes(alias)));
};
const resolveLocalCastBodyReferences = (text, castList) => {
  const shortened = qualifiedCastAliases(castList);
  return text.split(/(「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”)/gu).map((part, index) => {
    if (index % 2) return part;
    return part.replace(/[^。！？\n]+/gu, clause => {
      if (/(?:写真|図鑑|の模型|のレプリカ|回想|思い出|話題|について|名前だけ|文字だけ|画面外|画角外|描かない)/u.test(clause)) return clause;
      let resolved = clause;
      for (const { entry, alias } of shortened) {
        if (shortened.filter(candidate => candidate.alias === alias).length !== 1) continue;
        const prefix = entry.nameOnly.slice(0, -alias.length);
        // A concrete body/camera target establishes visibility independently of
        // a small verb whitelist (掛かる/見通す are as physical as 掛ける/見る).
        resolved = resolved.replace(new RegExp(`(?<![\\p{Script=Han}\\p{Script=Katakana}A-Za-z])${escapeRegex(alias)}(?=(?:自身|自分)?の[、,，\\s]*(?:(?:大きな|太い|右|左|前|後|閉じた|露出した|開いた){0,3})(?:腕|胸|胴|頭|顔|首|肩|背|腹|腰|脚|足|手|爪|牙|角|翼|尾|体|身体|側面|正面)(?:部|先端|先|上面|下面|頂|元)?(?=の|は|が|を|に|へ|で|と|も|から|より|[、。！？・/\\s\\]]|$)|を(?:固定|拘束|攻撃|押|引|殴|斬|切|掴|つか|見据))`, 'gu'),
          (name, offset) => resolved.slice(0, offset).endsWith(prefix) ? name : entry.nameOnly);
      }
      return resolved;
    });
  }).join('');
};

// Resolve a collective only from an explicit counted list in user staging.
// Do not infer allies, species or a party from names in a mixed cast bible.
const namedCastSubgroups = (context, castList) => {
  const entries=collectCastNameEntries(castList);
  const aliases=entries.flatMap(entry=>entry.aliases.map(alias=>({alias,name:entry.nameOnly}))).sort((a,b)=>b.alias.length-a.alias.length);
  const groups=[];
  const declarations=String(context||'').normalize('NFKC').replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu,'')
    .split(/[。！？\n]/u).filter(clause=>!/(?:写真|回想|思い出|について|名前だけ|文字だけ)/u.test(clause)).join('\n');
  for(const match of declarations.matchAll(/(?<![0-9])([1-9][0-9]?|[一二三四五六七八九])人[、:：]\s*([^。！？\n]+)/gu)) {
    const count=Number(match[1])||'一二三四五六七八九'.indexOf(match[1])+1;
    let rest=match[2];const members=[];
    for(let i=0;i<count;i++) {
      const choices=aliases.filter(({alias})=>rest.startsWith(alias)&&/^(?:[・、,と]|を|が|は|の|$)/u.test(rest.slice(alias.length)));
      if(!choices.length||new Set(choices.filter(c=>c.alias===choices[0].alias).map(c=>c.name)).size!==1)break;
      const found=choices[0];members.push(found.name);rest=rest.slice(found.alias.length);
      if(i<count-1){if(!/^[・、,と]/u.test(rest))break;rest=rest.slice(1).trimStart();}
    }
    const extraMember=/^[・、,と]/u.test(rest)&&aliases.some(({alias})=>rest.slice(1).trimStart().startsWith(alias));
    if(members.length===count&&new Set(members).size===count&&!extraMember)groups.push(members);
  }
  return [...new Map(groups.map(group=>[[...group].sort().join('\0'),group])).values()];
};

export const CONTACT_DETAIL_CAST_RULE = 'CONTACT DETAIL: このコマの見える人体は共有辺から届いた部位。独立した人物は0人。背景と物を描き、接点へ伸びる輪郭は送り側の人物から一続きにする。';

export const extractCastLimitRule = (fullPanelText, castList, options = {}) => {
  fullPanelText = stripSourceMetadata(fullPanelText);
  const compact = Boolean(options.compact);
  const lines = fullPanelText.split('\n');

  // Find valid cast names and create a lookup for full character objects
  // 日本語名とローマ字名両方に対応できるようにする
  const validCharacters = collectCastNames(castList);
  const flatCharLookup = buildCastLookup(castList);
  const referenceRoles=resolveScriptedReferenceRoles(castList,options.storyText||fullPanelText,options.scriptedNames||[]);
  for(const {referenceName,scriptedName} of referenceRoles.bindings) {
    for(const alias of collectCastNameEntries(castList).find(entry=>entry.nameOnly===referenceName).aliases)flatCharLookup[alias]=scriptedName;
    flatCharLookup[scriptedName]=scriptedName;
  }
  const charLookup = Object.fromEntries(
    Object.entries(flatCharLookup).map(([alias, name]) => [alias, { name, full: name }])
  );
  // An authored foreground crossing is owned and counted in its source frame.
  // It is neither a new local actor nor an absent character to erase here.
  const scriptedNames = (options.scriptedNames || []).filter(name => typeof name === 'string' && name.trim());
  const entries = extractDialogueOnly(fullPanelText, castList, {forImagePrompt: true, asEntries: true, withSourceSpeaker: true});
  const scriptedFigures = scriptedFigurePresence(fullPanelText, castList, scriptedNames)
    .map(figure => ({ ...figure, name: flatCharLookup[figure.name] || figure.name }));
  const scriptedDepictions = [...new Set([...scriptedFigures.filter(figure => figure.kind === 'depicted').map(figure => figure.name),
    ...screenOnlyCast(fullPanelText,castList,[...scriptedNames,...Object.values(flatCharLookup),...entries.map(entry=>entry.speaker)])]
    .map(name => flatCharLookup[name] || name))];
  const resolvePageName = name => flatCharLookup[name] || (scriptedNames.includes(name) ? name : null);
  const incomingCast=new Set((options.incomingCast||[]).map(resolvePageName).filter(Boolean));
  const sameActionCast=new Set((options.sameActionCast||[]).map(resolvePageName).filter(name=>incomingCast.has(name)));
  const overlayCast=new Set((options.overlayCast||[]).map(resolvePageName).filter(Boolean));
  const pageCast=new Set([...incomingCast,...overlayCast]);
  const castScope=buildScriptedReferenceRoleInstruction(referenceRoles)+(pageCast.size?`LOCAL CAST SCOPE: 以下はこの場面の独立人物のみ。${[...pageCast].map(name=>`[${name}]`).join(', ')}の越境身体は元コマで一度だけ数え、この人数・不在・描法の規則から除外。別身体を追加せず一続きの前景を保持。この小コマ自身の別時点の登場は下記人数に含み、前景と混同して消さない。\n`:'')
    +(sameActionCast.size?`CONTINUOUS CAST: ${[...sameActionCast].map(name=>`[${name}]`).join(', ')}. 元のコマから続く各一体がこの瞬間の動作・発話を担う。\n`:'')
    +(scriptedDepictions.length?`SCRIPTED DEPICTED FIGURES: ${scriptedDepictions.map(name=>`[${name}]`).join(', ')}. 画面/絵の中の描像。指定の大きさ/ポーズ/連続性を保持。現場の身体数・ABSENT対象外で、来館者化/消去/小さな複製化は禁止。PAGE DOMINANT FIGUREは指定境界だけを一体で越え、別の身体を増やさない。\n`:'');

  // The bubble parser is the source of truth for speakers, including multiple
  // utterances on one line and speakers written after the quote.
  const speakers = [...new Set(entries.flatMap(({speaker, sourceSpeaker}) => {
    const group = parseCollectiveSpeaker(sourceSpeaker || speaker, validCharacters);
    // Count the actual owners of explicit collective dialogue, including guests.
    // An unqualified group still relies on the scripted cast/action context.
    const owners = group ? collectiveMemberKeys(group.members, validCharacters) || [] : [speaker];
    return owners.map(owner => {
      const alias = findSpeakerCastMatch(owner, validCharacters);
      return alias ? charLookup[alias].name : owner;
    });
  }))];

  // [v3.95] セリフ行以外のテキストを抽出して登場人物を検出する (セリフ内言及によるキャラ誤認バグの完全排除)
  const actionAndMetaLines = [];
  lines.forEach(line => {
    if (PANEL_HEADER_RE.test(line)) return;
    if (/^\s*Action\s*[:：]/i.test(line)) {
      actionAndMetaLines.push(line);
      return;
    }
    const match = line.match(/^(.*?)(?:[:：]|「)/);
    let isDialogue = false;
    if (match && match[1].trim()) {
      let tempSpeaker = match[1].replace(/^(SFX|効果音|BGM|Action)/i, '').trim();
      tempSpeaker = unwrapSpeakerLabel(tempSpeaker);
      // [v4.6.4] キャスト名完全一致バイパス: 助詞を含むキャスト名（例: と■のよ■ゆき子）を正しく認識
      const normalizedSpeakerC = tempSpeaker.replace(/[\s・]/g, '');
      const isExactCastMatchC = Boolean(parseCollectiveSpeaker(tempSpeaker, validCharacters)) || validCharacters.some(c => {
        const nameOnly = c.split(/[（(]/)[0].trim();
        const normalizedName = nameOnly.replace(/[\s・]/g, '');
        return nameOnly && (tempSpeaker === nameOnly || tempSpeaker === c || normalizedSpeakerC === normalizedName);
      });
      const hasSentenceParticles = !isExactCastMatchC && /[がをにでへはもとからまでより]/.test(tempSpeaker) && tempSpeaker.length > 5;
      const isNarrationSubjectC = isNarrationSubjectSpeakerCandidate(tempSpeaker, validCharacters);
      const isTooLong = !isExactCastMatchC && speakerNameForHeuristics(tempSpeaker).length > 12;
      // [v4.6.10] 「セリフ」「台詞」「Dialogue」をメタタグに追加
      const isMetaTag = META_SPEAKER_LABEL_RE.test(tempSpeaker);
      const isSoundEffect = /^[^a-zA-Z]*([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])([ーッっ]*\1){1,}[ーッっ！!ン]*$/u.test(tempSpeaker.replace(/[（(].*$/, '').trim());
      const hasReactionTag = /[（(]\s*リアクション/i.test(match[1]);
      
      if (hasSentenceParticles || isNarrationSubjectC || isTooLong || isMetaTag || isSoundEffect || hasReactionTag) {
        // メタタグ等
      } else if (isLikelyPerson(tempSpeaker, validCharacters) || tempSpeaker === "全員" || tempSpeaker === "Speaker" || match[0].trim().endsWith(':') || match[0].trim().endsWith('：')) {
        isDialogue = true;
      }
    } else if (line.trim().startsWith('%NOTHING%')) { // dummy check to avoid duplicate tag
      // noop
    } else if (line.trim().startsWith('「')) {
      const trimmedLine = line.trim();
      const isFullQuoteLine = /^「[^」]+」[？！。、!?\s]*$/.test(trimmedLine);
      if (isFullQuoteLine) {
        // [v4.2.0] ト書き（動作指示）や極端に短い名詞の誤検出防止
        const quoteContent = trimmedLine.match(/^「([^」]+)」/)?.[1] || '';
        const isStageDirection = /(?:ポーズ|表情|リアクション|アクション|身振り|手振り|仕草|動作|姿勢|佇まい|構え|目線|視線|沈黙|間|無言|独白|ジェスチャー|モーション|立ち姿|座り|しぐさ|ため息|溜息|息|うなずき|頷き|首振り|指差し|腕組み|ガッツポーズ|ドヤ顔|苦笑い|苦笑|微笑|爆笑|号泣|絶叫|フリーズ|硬直|脱力|崩れ落ち|土下座|敬礼|拍手|握手|ハイタッチ|決めポーズ|威圧|威嚇|震え|よろめき|のけぞり|ずっこけ|ツッコミ|突っ込み)/.test(quoteContent);
        const isTooShortForDialogue = quoteContent.length <= 4 && !/[がをにでへはもとからよねわ！？!?…。、]/.test(quoteContent);
        if (!isStageDirection && !isTooShortForDialogue) {
          isDialogue = true;
        }
      }
    }
    if (!isDialogue) {
      actionAndMetaLines.push(line);
    }
  });
  // Mask only an explicit incoming fragment/foreground mention. The same name's
  // separate local action/dialogue remains authoritative.
  // Tokenize all known names longest-first so a foreign short name cannot mask a different registered actor.
  const incomingAliases=[...new Set([...Object.keys(flatCharLookup),...scriptedNames,...pageCast])].sort((a,b)=>b.length-a.length);
  const castMention=incomingAliases.length?new RegExp(incomingAliases.map(escapeRegex).join('|'),'gu'):null;
  const actionText=resolveLocalCastBodyReferences(resolveLocalCastSubjects(actionAndMetaLines.join('\n'),castList),castList);
  // An explicitly neighbouring actor can also be named as the target of a gaze
  // or gesture. Only those references move outside the local body census.
  const adjacentBefore=/(?:次|前|隣|別|[左右上下])の?(?:コマ|パネル|枠)(?:にいる|内の|の)\s*$/u;
  const adjacentAfter=/^の(?:いる|立つ|待つ)(?:次|前|[左右上下]?隣|[左右上下])(?:の?(?:コマ|枠|パネル)|へ|に|側)/u;
  const adjacentTargets=new Set();
  const unquoted=actionText.replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu,' ');
  for(const mention of castMention?unquoted.matchAll(castMention):[]) {
    if(adjacentBefore.test(unquoted.slice(0,mention.index))||adjacentAfter.test(unquoted.slice(mention.index+mention[0].length)))
      adjacentTargets.add(resolvePageName(mention[0]));
  }
  const localActionText=actionText.replace(/[^。！？\n]+/gu,clause=>{
    if(!castMention)return clause;
    const mentions=[...clause.matchAll(castMention)];
    let local=clause;
    for(let i=mentions.length-1;i>=0;i--) {
      const mention=mentions[i],end=mention.index+mention[0].length;
      const name=resolvePageName(mention[0]);
      const before=clause.slice(0,mention.index);
      const ownAction=clause.slice(end,mentions[i+1]?.index??clause.length).split(/(?:が、|一方|しかし|けれど|whereas|while)/iu)[0];
      const adjacentReference=adjacentTargets.has(name)&&(adjacentBefore.test(before)||adjacentAfter.test(ownAction)
        ||/^(?:を(?:見|眺め|向)|(?:に|へ)(?:向|届|差し出|渡|見せ)|の(?:方|ほう)(?:へ|を|に))/u.test(ownAction));
      const fromSource=/(?:コマ|パネル|枠|panel|frame|gutter)[^。！？\n、]{0,40}(?:越える|越えた|はみ出す|はみ出した|越境する|越境した)\s*$/iu.test(before);
      const ownedPart=/^(?:自身|自分)?の(?:同じ|一続きの|大きな|小さな|右|左)*(?:身体|体|全身|半身|頭|顔|肩|腕|手|指|胴|腰|胸|脚|足|(?:[黒白金赤茶銀]|前|後ろ)?髪|輪郭|シルエット)(?:首|先|元|のひら)?(?=[はがのへをにでもとや、・\s]|から|だけ|$)/u.test(ownAction);
      const crossing=/(?:コマ|パネル|枠|panel|frame|gutter)/iu.test(clause)
        &&(ownedPart||/(?:コマ|パネル|枠|panel|frame|gutter)/iu.test(ownAction))&&/(?:越え|はみ出|越境|extends? into|cross(?:es|ing)?)|(?:コマ|パネル|枠)[0-9０-９]*から(?:連続して|続いて)重な/iu.test(ownAction);
      // A reaction may describe watching/filming the foreground. Scope these
      // references to the incoming actor only. Keep other mentions and speech.
      const watchingOverlay=/(?:目|視線|顔|カメラ|レンズ)(?:を|は|が|も)\s*$/u.test(before)
        && /^(?:へ|に)(?:向け|向き|向く|視線を送)/u.test(ownAction)
        || /^の[^、。！？\n]{1,12}(?:方向|方角)(?:へ|に)/u.test(ownAction)
        || /^の(?:動き|演技|動作|キャッチ|ジャンプ|プレー|走り|飛び込み)を(?:撮|映|追|見守)/u.test(ownAction);
      // Japanese may put the receiving edge before the incoming actor. Require
      // both a frame reference and an actual overlap, not just a previous beat.
      const overlapsBorder=ownedPart && (
        /(?:差し込み|コマ|パネル|枠)[^、。！？\n]{0,20}(?:端|縁|線|境)[^、。！？\n]{0,12}(?:重な|覆|隠|かか)/u.test(ownAction)
        || (/(?:コマ|パネル|枠)(?:から|より)(?:一続きで)?(?:続く|連なる|伸びる|伸びた)\s*$|(?:差し込み|コマ|パネル|枠)[^、。！？\n]{0,12}(?:端|縁|線|境)(?:に|を|へ)は?[、\s]*$/u.test(before)
          && /^[^、。！？\n]{1,23}(?:が|は|だけ|で)(?:重な|覆|隠|かか)/u.test(ownAction)));
      // Naming a stationary belonging identifies the prop, not a visible actor.
      const stationaryProperty=!ownedPart
        && /^の[^、。！？\n「」]{1,24}?(?:は|が)[^、。！？\n「」]{0,18}(?:置かれ|残され|置いてある|載っている|転がっている)/u.test(ownAction);
      // The owner of a received item need not have a second body here. A
      // visible body part, separate action or speaking appearance still counts.
      const priorTransfer=/^から(?:手)?渡された|^から(?:受け取った|借りた|預かった|もらった)/u.test(ownAction);
      const heldProperty=!ownedPart&&/^の[^、。！？\n]{1,32}を/u.test(ownAction)
        &&/(?:受け取|受けと|受取|受け継|取り上げ|渡され|掲げ|見せ|差し出|握|持[つちっ]|調べ)/u.test(ownAction);
      if(stationaryProperty||adjacentReference||(pageCast.has(name)&&(fromSource||crossing||watchingOverlay||overlapsBorder||priorTransfer||heldProperty)))
        local=local.slice(0,mention.index)+' '.repeat(mention[0].length)+local.slice(end);
    }
    return local;
  });
  const actionAndMetaText = currentCastMentionText(localActionText, castList);
  const offscreenCast = readOffscreenCast(actionAndMetaText, castList, speakers);
  const hasBroadGroupCue = /(?:全員|みんな|一同|全キャラ|全メンバー|主要人物全員|メンバー全員|全員集合|everyone|all characters|the whole group)/i.test(actionAndMetaText);

  // Visual Action テキストからも登場キャラ名を検出
  const allPanelCharacters = speakers.filter(speaker => !offscreenCast.has(speaker));
  const canonicalValidCharacters = [...new Set(Object.values(charLookup).map(obj => obj.name))];
  const explicitRearSubject = extractExplicitRearSubject((pageCast.size||adjacentTargets.size)?localActionText:fullPanelText, collectCastNameEntries(castList)).subject;
  // An unqualified group subject refers to the registered cast, not unnamed mobs.
  // Keep qualified groups such as 社員全員 separate from the main cast.
  const hasUnqualifiedCastGroup = /(?:^|[。！？\n:：／、])\s*(?:全員|一同|みんな|他のメンバー)(?:が|は|も|で|、)/u.test(actionAndMetaText);
  // 無修飾の「N人が/は」は、登録人数と一致するときだけキャスト一同として扱う。
  // 「客N人」などの別集団、台詞内の人数、人数不一致からは全員登場を推測しない。
  const castCount = canonicalValidCharacters.length;
  const countLabels = [String(castCount), ...('一二三四五六七八九十'[castCount - 1] ? ['一二三四五六七八九十'[castCount - 1]] : [])];
  const hasCountedCastGroup = castCount > 0 && new RegExp(`(?:^|[。！？\\n:：／、（(])\\s*(?:この|その)?(?:${countLabels.join('|')})人(?:が|は|も|で|、)`, 'u').test(actionAndMetaText.normalize('NFKC'));
  const remainingCount = castCount - speakers.length;
  const remainingLabels = [String(remainingCount), '一二三四五六七八九十'[remainingCount - 1]].filter(Boolean);
  const hasRemainingCastGroup = speakers.length > 0 && remainingCount > 0
    && new RegExp(`(?:奥|後方|背景|背後)[^。！？\\n]*他の(?:${remainingLabels.join('|')})人(?:が|は|も|で)`, 'u').test(actionAndMetaText);
  const hasAllMainCastCue = hasUnqualifiedCastGroup || hasCountedCastGroup || hasRemainingCastGroup || /(?:他キャラ全員|キャラ全員|全キャラ|全メンバー|全員集合|メンバー全員|主要人物全員|all characters|the whole main cast)/i.test(actionAndMetaText);
  if (hasAllMainCastCue) {
    canonicalValidCharacters.forEach((canonicalName) => {
      if (!offscreenCast.has(canonicalName) && !allPanelCharacters.includes(canonicalName)) {
        allPanelCharacters.push(canonicalName);
      }
    });
  }
  const namedGroups=namedCastSubgroups(options.groupContext,castList);
  const visibleGroupText=actionAndMetaText.replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu,'');
  const visibleGroupClauses=visibleGroupText.split(/[。！？\n]/u).filter(clause=>
    !/(?:画面外|画角外|フレーム外|描かない|映さない|写さない|について|回想|思い出|写真|肖像|映像|モニター|テレビ|スクリーン|(?:写る|映る|写った|映った)画面|絵の中)/u.test(clause));
  const presentCompanions=visibleGroupClauses.some(clause=>
    /(?:^|[:：、])\s*(?:周囲の|周りの|近くの|残る|他の)?仲間(?:たち|達)?(?:は|が|も)[^。！？\n]*(?:(?:目|視線)を向け|見[るて]|構え|立[つちっ]|座[るりっ]|走[るりっ]|退[くきい]|身を|手を)/u.test(clause));
  const countedNamedGroup=namedGroups.filter(group=>{
    const labels=[String(group.length),'一二三四五六七八九'[group.length-1]].filter(Boolean);
    return visibleGroupClauses.some(clause=>new RegExp(`(?:^|[：:、（(]|で|に|から)\\s*(?:この|その)?(?:${labels.join('|')})人(?=と|が|は|も|を|で|、)`,'u').test(clause));
  });
  const subsetGroups=namedGroups.length===1&&(presentCompanions||countedNamedGroup.length===1)?namedGroups:[];
  for(const group of subsetGroups)for(const name of group) {
    if(!offscreenCast.has(name)&&!allPanelCharacters.includes(name))allPanelCharacters.push(name);
  }
  const visibleActionMentions = actionAndMetaText.replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, '');
  const foreignPhysicalMentions=new Set(castMention?[...visibleActionMentions.matchAll(castMention)].map(match=>resolvePageName(match[0])).filter(name=>pageCast.has(name)):[]);
  validCharacters.forEach(charName => {
    const canonicalName = charLookup[charName].name;
    if (!offscreenCast.has(canonicalName) && !allPanelCharacters.includes(canonicalName) && (pageCast.has(canonicalName)?foreignPhysicalMentions.has(canonicalName):hasPhysicalCastMention(visibleActionMentions,charName))) {
      allPanelCharacters.push(canonicalName);
    }
  });
  const localScriptedFigures=(localActionText!==actionText||pageCast.size)?scriptedFigurePresence(localActionText,castList,scriptedNames)
    .map(figure=>({...figure,name:flatCharLookup[figure.name]||figure.name}))
    .filter(figure=>!pageCast.has(figure.name)||foreignPhysicalMentions.has(figure.name)):scriptedFigures;
  for (const figure of localScriptedFigures) {
    if (figure.kind === 'physical' && !offscreenCast.has(figure.name) && !allPanelCharacters.includes(figure.name)) allPanelCharacters.push(figure.name);
  }
  // 画中だけの登場を、参照があるという理由で現場の身体として追加しない。
  for (let i=allPanelCharacters.length-1;i>=0;i--) {
    if (scriptedDepictions.includes(allPanelCharacters[i])) allPanelCharacters.splice(i,1);
  }
  // A guest introduced by dialogue remains a person when later acting silently.
  // Infer a shortened subject only when it identifies one known story guest.
  const guestSpeakers = new Map();
  const storyText = validCharacters.length || scriptedNames.length ? options.storyText || '' : '';
  for (const {speaker,sourceSpeaker} of extractDialogueOnly(storyText,castList,{asEntries:true,withSourceSpeaker:true})) {
    if (!speaker || findSpeakerCastMatch(speaker,validCharacters) || parseCollectiveSpeaker(speaker,validCharacters)) continue;
    // The dialogue parser drops parenthetical annotations. Keep distinct original
    // labels separate when deciding whether a silent subject is unambiguous.
    const label = speakerTypographyKey(sourceSpeaker || speaker).normalize('NFKC');
    guestSpeakers.set(label,speaker);
  }
  const visibleGuestText = actionAndMetaText.replace(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/gu, '')
    .split(/[。！？\n]/u).filter(clause=>!/(?:画面外|画角外|フレーム外|コマ外|描かない|描かず|映さない|写さない|表示しない|不在|登場しない|文字だけ|写真の中|画面内の)/u.test(clause)).join('\n');
  const guestSubjects = visibleGuestText.normalize('NFKC').matchAll(/(?:(?<!\d)(\d{1,3}歳)|(?:^|[。！？\n、:：]|の|と|を|に|へ|で)\s*)([\p{Script=Han}\p{Script=Katakana}ー]{2,})(?=は|が)/gu);
  for (const [,age,subject] of guestSubjects) {
    const candidates = [...guestSpeakers].filter(([label,name]) =>
      name.normalize('NFKC').endsWith(subject) && (!age || label.endsWith('('+age+')')));
    if (candidates.length !== 1 || validCharacters.some(name=>name.endsWith(subject))) continue;
    const [label,speaker] = candidates[0];
    const guest = scriptedNames.find(name=>speakerTypographyKey(name).normalize('NFKC')===label) || speaker;
    if ([speaker,guest].some(name=>scriptedDepictions.includes(name) || allPanelCharacters.includes(name) || offscreenCast.has(name))) continue;
    allPanelCharacters.push(guest);
  }

  if (explicitRearSubject && !offscreenCast.has(explicitRearSubject) && !allPanelCharacters.includes(explicitRearSubject)) {
    allPanelCharacters.push(explicitRearSubject);
  }

  // A continuous foreground owns the actor at this instant, even when the
  // receiving camera describes the same actor again or they speak here.
  // The dialogue and other local actors retain their original panel.
  for (let i=allPanelCharacters.length-1;i>=0;i--) {
    if (sameActionCast.has(allPanelCharacters[i])) allPanelCharacters.splice(i,1);
  }

  // 吹き出し数カウント: セリフ行（「」付き）の数を数えてソロショット判定の矛盾を防ぐ
  let dialogueLineCount = 0;
  lines.forEach(line => {
    const trimmed = line.trim();
    if (trimmed.includes('「') && trimmed.includes('」')) {
      dialogueLineCount++;
    } else if (/^[^（(【\[]*?[:：]\s*「/.test(trimmed)) {
      dialogueLineCount++;
    }
  });

  // スピーカー最大3名をメインアクターとして登録
  const panelActors = speakers.filter(speaker => !offscreenCast.has(speaker)&&!scriptedDepictions.includes(speaker)&&!sameActionCast.has(speaker)).slice(0, 3).map(s => `[${s}]`);
  const explicitRearActor = explicitRearSubject && !offscreenCast.has(explicitRearSubject) && !sameActionCast.has(explicitRearSubject) ? `[${explicitRearSubject}]` : '';
  const allCharBrackets = allPanelCharacters.map(c => `[${c}]`);
  const replicaNames = extractDiegeticReplicaNames(actionAndMetaText, [...new Set([...allPanelCharacters,...canonicalValidCharacters])]).filter(name=>!scriptedDepictions.includes(name));
  const replicaBrackets = replicaNames.map(c => `[${c}]`);
  // 肩越しの手前人物と、奥で注目される話者を混同しない。
  // 無言コマでもActionに明記された登場人物をキャスト制約へ残す。
  // 話者がいないことを「登場人物がいない」と誤解して全員をABSENTにしない。
  const foregroundActors = explicitRearActor
    ? [explicitRearActor]
    : (panelActors.length > 0 ? panelActors : allCharBrackets);

  // [v2.69] 背景キャスト統合ロジックを完全廃止 (No-Show 除外指示への置換)
  // このコマに一切登場しないキャラ（No-Show）を特定
  const noShowCharacters = canonicalValidCharacters.filter(c => !allPanelCharacters.includes(c)&&!pageCast.has(c)&&!scriptedDepictions.includes(c)&&!referenceRoles.unresolvedReferences.includes(c));

  const storyGuests = allPanelCharacters.filter(c => !canonicalValidCharacters.includes(c));

  const excludesExtraPeople = /(?:追加の|他の|ほかの|余分な)(?:客|人物|人|モブ)(?:は|が)?(?:いない|居ない|なし|描かない)|(?:no extra|no other) (?:people|customers|humans)/i.test(fullPanelText);
  const hasMob = !excludesExtraPeople && (
    /(モブ|スタッフ|観客|群衆|兵士|客|人々|クラスメイト|生徒たち|社員|ファンたち|ファン|通行人)/.test(actionAndMetaText)
    || (!hasAllMainCastCue && /全員|みんな/.test(actionAndMetaText))
  );

  if (foregroundActors.length > 0) {
    const mainFocus = panelActors.length > 0 ? panelActors.join(' and ') : foregroundActors.join(' and ');
    const medium = options.colorMode === 'color' && !options.preserveReferenceStyle
      ? options.effectiveStyle ?? extractEmotionStyle(fullPanelText) : '';
    const mediumCast = ['POP_ART', 'WATERCOLOR', 'GEKIGA'].includes(medium)
      ? allCharBrackets.map(name => `${name}=${medium}`) : allCharBrackets;
    let cloneWarning = compact
      ? `CAST COUNT: ${mediumCast.join(', ')} each EXACTLY ONCE; no named-character duplicates.`
      : `ANTI-CLONE REMINDER: ${mediumCast.join(', ')} — each appears EXACTLY ONCE. If a character is mentioned in both the placement rule AND the visual action, they are the SAME person — do NOT draw a second copy.`;
    cloneWarning += '\nCAST INSTANCE LOCK: allocate each named actor one physical body silhouette at scripted depth, including background actors. Every Camera/Action/dialogue/reaction mention updates that same physical body; never clone, omit a required actor, or substitute a depicted replica. Preserve scripted crops, hidden faces and expressive depth.';
    if (replicaBrackets.length > 0) {
      cloneWarning += `\nDIEGETIC REPLICA LAYER: ${replicaBrackets.join(', ')} may appear as one tiny replica each, fully inside the explicitly scripted container/surface. Replicas are representations, not additional physical actors; never render them full-size or outside that container/surface.`;
    }
    if (storyGuests.length > 0) {
      const guestNames = storyGuests.map(c => `[${c}]`).join(', ');
      cloneWarning += compact
        ? `\nGUEST CONTINUITY: ${guestNames} are story-required stable people; preserve identity, age, clothing, props and action/spatial continuity when recurring.`
        : `\nSTORY-REQUIRED GUEST CONTINUITY: ${guestNames} are legitimate characters without reference sheets. Draw each exactly once where required; if recurring, preserve the same identity, age, clothing, prop ownership and action/spatial continuity. Never clone, substitute or omit them while their scripted action remains.`;
    }
    
    if (!pageCast.size && !hasMob && allPanelCharacters.length === 1 && dialogueLineCount <= 1) {
      cloneWarning += compact
        ? `\nSOLO: only ${allCharBrackets[0]}; no other people or second copy.`
        : `\nSOLO SHOT (SINGLE CHARACTER SCENE): Since only ${allCharBrackets[0]} is listed, THIS IS A SOLO SHOT. Do NOT draw ANY other person. Do NOT draw a second copy of ${allCharBrackets[0]}. Leave the surrounding space empty rather than adding people.`;
    } else if (!pageCast.size && !hasMob && allPanelCharacters.length === 1 && dialogueLineCount >= 2) {
      cloneWarning += compact
        ? `\nMONOLOGUE: all bubbles belong to ${allCharBrackets[0]}; no extra person.`
        : `\nNOTE: Multiple speech bubbles in this panel are ALL spoken by ${allCharBrackets[0]} (monologue/soliloquy). Draw only ${allCharBrackets[0]} — do NOT add a second character just because there are multiple bubbles.`;
    }
    
    // クローン防止: 空間（前景・後景）で縛る
    const foreground = foregroundActors.join(' and ');
    const bgActors = allCharBrackets.filter(b => !foregroundActors.includes(b));
    const background = bgActors.length > 0 ? bgActors.join(', ') : 'NO ONE ELSE';
    const otsInstanceConstraint = explicitRearActor
      ? (compact
        ? `\nOTS CAST INSTANCE LOCK: ${explicitRearActor}'s rear head/shoulder foreground is that character's sole instance; never draw ${explicitRearActor} again or in BG.`
        : `\nOTS CAST INSTANCE LOCK: The rear head/shoulder foreground depiction of ${explicitRearActor} is that character's one and only instance. Do not repeat ${explicitRearActor} elsewhere in the panel or background.`)
      : '';
    
    // 登場しないキャラへの強力な除外指示（Negative Constraints）を生成
    let negativeConstraint = "";
    if (noShowCharacters.length > 0) {
      const absent=noShowCharacters.filter(c=>!replicaNames.includes(c));
      const noShowNames = absent.map(c => `[${c}]`).join(', ');
      negativeConstraint = !absent.length?'':compact
        ? `\nABSENT: do NOT draw ${noShowNames}.`
        : `\nDo NOT draw ${noShowNames} in this panel. They are completely absent from this scene.`;
      const representedOnly=noShowCharacters.filter(c=>replicaNames.includes(c));
      if(representedOnly.length) negativeConstraint+=`\nPHYSICALLY ABSENT: ${representedOnly.map(c=>`[${c}]`).join(', ')} appear only inside the scripted replica surface/container, never as extra physical people.`;
    }

    // [v4.2.1] モブキャラ検出ロジック：本文にモブが含まれる場合はABS制限を緩和する
    let spatialConstraint;
    if (!explicitRearActor && hasScriptedSpatialStaging(fullPanelText)) {
      const depthRule = compact
        ? "CAST DEPTH: Action contact wins if Camera depth conflicts; move that actor's sole body within reach of the prop, never borrow another actor's hand. Keep the shot and other layers; no speaker-based FG slots or duplicates."
        : "CAST DEPTH: preserve Camera/Action foreground, midground and background assignments unless Action requires physical contact with a prop outside an actor's reach. Action contact wins if Camera depth conflicts: move that actor's sole body within reach of the prop while keeping the camera angle and other actors' layers. Never borrow another actor's hand, draw a detached arm, or duplicate the actor. Speaking alone does not change depth.";
      spatialConstraint = `\n${depthRule}${negativeConstraint}\n${hasMob ? 'Allow only the background people required by Action.' : (replicaBrackets.length > 0 ? `PHYSICAL TOTAL ${allPanelCharacters.length} full-size bodies; no other full-size actors.` : `NO OTHER ACTORS: exactly ${allPanelCharacters.length} bodies.`)}`;
    } else if (hasMob) {
      spatialConstraint = compact
        ? `\nFG only: ${foreground}. BG only: ${background} plus required adult mobs.${negativeConstraint}${otsInstanceConstraint}\nNo repeated FG characters in BG.`
        : `\nFOREGROUND MUST CONTAIN ONLY: ${foreground}.\nBACKGROUND MUST CONTAIN ONLY: ${background} and background characters (mob).\n${negativeConstraint}${otsInstanceConstraint}\nAllow additional background characters (mobs) as required by the action. Do not draw any main character in the background if they are already in the foreground.`;
    } else {
      spatialConstraint = compact
        ? `\nFG only: ${foreground}. BG only: ${background}.${negativeConstraint}${otsInstanceConstraint}\n${replicaBrackets.length > 0 ? `PHYSICAL TOTAL ${allPanelCharacters.length} full-size bodies; no other full-size actors.` : `NO OTHER ACTORS: exactly ${allPanelCharacters.length} bodies.`}`
        : `\nFOREGROUND MUST CONTAIN ONLY: ${foreground}.\nBACKGROUND MUST CONTAIN ONLY: ${background}.${negativeConstraint}${otsInstanceConstraint}\n${replicaBrackets.length > 0 ? `PHYSICAL TOTAL ${allPanelCharacters.length} full-size bodies; no other full-size actors.` : `ABSOLUTELY NO OTHER ACTORS ALLOWED. Do not draw any character in the background if they are already in the foreground. Total EXACTLY ${allPanelCharacters.length} distinct cast bodies.`}`;
    }

    return castScope+(compact
      ? `CAST LIMIT: required cast ${mainFocus}; focus follows Camera/Action.\n${cloneWarning}${spatialConstraint}`
      : `CRITICAL CAST PLACEMENT: Include ${mainFocus}; optical focus follows Camera/Action, not cast count.\n${cloneWarning}${spatialConstraint}`);
  } else {
    // 登場キャラクターが検出されなかった場合でも、キャスト全体から除外指示を出すことは可能
    if (options.contactDetail && sameActionCast.size && !hasMob && !hasBroadGroupCue && !hasCountedCastGroup
      && !scriptedDepictions.length && !referenceRoles.unresolvedReferences.length
      && !/顔|表情|頭部|全身|上半身|胴体|肩越し|\b(?:face|torso|portrait|crowd)\b|full[ -]body|over[ -]the[ -]shoulder/iu.test(actionText)) {
      return castScope+CONTACT_DETAIL_CAST_RULE;
    }
    if ((hasBroadGroupCue || hasCountedCastGroup) && !sameActionCast.size) {
      return castScope+(compact
        ? `CRITICAL CAST PLACEMENT: broad group cue is required by the action; draw the relevant visible group, one generic adult for any non-cast speaker, and never duplicate the same character.`
        : `CRITICAL CAST PLACEMENT: The action uses a broad group cue such as "all characters", "everyone", "全員", "みんな", or "一同". Treat that group as explicitly required by the panel action. Draw the relevant visible group described by the action, and if a speech bubble names a speaker outside the reference cast, draw exactly one generic adult speaker for that bubble. Do NOT exclude registered main characters solely because they are not dialogue speakers in this panel. NEVER draw the exact same character twice.`);
    }

    let negativeConstraint = "";
    if (canonicalValidCharacters.length > 0) {
      const allNames = canonicalValidCharacters.filter(c=>!pageCast.has(c)&&!scriptedDepictions.includes(c)).map(c => `[${c}]`).join(', ');
      negativeConstraint = compact
        ? `\nABSENT unless explicitly required: ${allNames}.`
        : `\nDo NOT draw ${allNames} unless explicitly required.`;
    }
    return castScope+(compact
      ? `CRITICAL CAST PLACEMENT: follow the action naturally; never duplicate a character.${negativeConstraint}`
      : `CRITICAL CAST PLACEMENT: Follow the panel's action naturally. NEVER draw the exact same character twice.${negativeConstraint}`);
  }
};

// --- Emotion Style Functions (Phase 3-C: App.jsx assemblePrompt -> externalized) ---

const EMOTION_STYLE_ALIAS_RULES = [
  ['HORROR', /\b(PANIC|GROTESQUE|FEAR|TERROR|CREEPY|SPOOKY|GHOST|HAUNT|DREAD)\b/],
  ['BLANK', /\b(FROZEN|FREEZE|EMPTY|VOID|NUMB|STUNNED|STIFF|WHITEOUT|SOULLESS)\b/],
  ['IMPACT', /\b(SHOCK|ABSURD|EXPLOSIVE|EXPLOSION|CRASH|IMPACT|ULTRA|EXTREME|OVERDRIVE|HYPER\s+GAG)\b/],
  ['GLITTER', /\b(HYPER|ANTICIPATION|EXCITED|EXCITEMENT|JOY|TRIUMPH|CONFIDENT|CONFIDENCE|SPARKLE|SPARKLING)\b/],
];

const PANEL_STYLE_NAME_ALIASES = new Map([
  ['通常', 'NORMAL'], ['通常の絵柄', 'NORMAL'], ['通常アニメ', 'NORMAL'],
  ['POP', 'POP_ART'], ['ポップ', 'POP_ART'], ['ポップアート', 'POP_ART'],
  ['水彩', 'WATERCOLOR'], ['水彩画', 'WATERCOLOR'], ['透明水彩', 'WATERCOLOR'],
  ['劇画', 'GEKIGA'], ['劇画調', 'GEKIGA'],
  ['スケッチ', 'SKETCH'], ['線画', 'SKETCH'], ['鉛筆スケッチ', 'SKETCH'],
  ['ちび', 'CHIBI_GAG'], ['ちびギャグ', 'CHIBI_GAG'], ['ちびキャラ', 'CHIBI_GAG'],
  ['チビ', 'CHIBI_GAG'], ['チビギャグ', 'CHIBI_GAG'], ['チビキャラ', 'CHIBI_GAG'],
  ['CHIBI', 'CHIBI_GAG'], ['CHIBI GAG', 'CHIBI_GAG'], ['SUPER DEFORMED', 'CHIBI_GAG'],
]);

const normalizeEmotionTagToKnownStyle = (rawTag = '') => {
  const raw = String(rawTag || '').normalize('NFKC').trim().toUpperCase();
  const namedStyle = PANEL_STYLE_NAME_ALIASES.get(raw);
  if (namedStyle) return namedStyle;
  const knownKeys = Object.keys(EMOTION_STYLES).sort((a, b) => b.length - a.length);

  const directKey = knownKeys.find((key) => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^A-Z_])${escaped}($|[^A-Z_])`).test(raw);
  });
  if (directKey) return directKey === 'HORROR' ? 'GEKIGA' : directKey;

  const normalized = ` ${raw.replace(/[^A-Z]+/g, ' ')} `;
  const alias = EMOTION_STYLE_ALIAS_RULES.find(([, pattern]) => pattern.test(normalized));
  return alias ? (alias[0] === 'HORROR' ? 'GEKIGA' : alias[0]) : 'NORMAL';
};

// A displayed style tag inside a character's line is not a drawing instruction.
export const extractRawEmotionTag = (panelText) => {
  const normalized = normalizePanelStyleTags(panelText);
  const quotes = collectDialogueQuotes(normalized.replace(/『/g, '「').replace(/』/g, '」'));
  for (const match of normalized.matchAll(/\[EMOTION:[ \t]*([^\]\r\n]+)\]/gi)) {
    if (!quotes.some(({ start, end }) => match.index >= start && match.index < end)) {
      return match[1].trim();
    }
  }
  return '';
};

export const extractEmotionStyle = (panelText, fallback = 'NORMAL') => {
  const raw = extractRawEmotionTag(panelText);
  return raw ? normalizeEmotionTagToKnownStyle(raw) : fallback;
};

// [GAG-OVERLAY] 元の感情タグから「ギャグ／コメディ意図」を検出する。
//   normalizeEmotionTagToKnownStyle と同様に非英字をスペース化してから語境界判定し、
//   日本語のコメディ語は原文に対して直接判定する。
const COMEDY_INTENT_EN_RE = /\s(?:GAG|COMIC|COMEDY|COMEDIC|FUNNY|HUMOR|HUMOUR|SILLY|GOOFY|WACKY|SLAPSTICK)\s/;
const COMEDY_INTENT_JA_RE = /ギャグ|コメディ|コミカル|お笑い|笑い|ボケ|ツッコミ|ずっこけ|ズッコケ/;
const rawTagHasComedyIntent = (rawTag = '') => {
  const raw = String(rawTag || '');
  const normalized = ` ${raw.toUpperCase().replace(/[^A-Z]+/g, ' ')} `;
  return COMEDY_INTENT_EN_RE.test(normalized) || COMEDY_INTENT_JA_RE.test(raw);
};

// [GAG-OVERLAY] シリアス系の暗い画風に写像されたが、元タグがコメディ意図を持つ場合に
//   「画風は維持しつつコミカルな崩しを許可」する加点オーバーレイを当てる対象スタイル。
//   画風そのものは差し替えない（表現の幅を削らない＝ホラーコメディ等を成立させる）。
const SERIOUS_STYLES_FOR_GAG_OVERLAY = new Set(['HORROR', 'GEKIGA', 'SHADOW', 'DARK_ANIME']);
const GAG_INTENT_OVERLAY = `\nGAG INTENT OVERLAY: the source emotion is comedic at its core (a gag), so KEEP this panel's dark/dramatic rendering exactly as specified — lighting, heavy shadows, palette, and composition stay — but let the humor read THROUGH it. Allow exaggerated cartoon reactions, over-the-top expressions, and comedic timing inside this serious art style (horror-comedy / dramatic-comedy). Do NOT play it straight-serious, and do NOT flatten the dramatic styling into a plain chibi gag.`;

// [v2.31] パネルの感情スタイル指示を構築（マルチキャラ対応）
export const OPENAI_COLOR_GEKIGA_STYLE = `THIS PANEL ONLY: high-intensity GEKIGA faces, not anime faces with gritty backgrounds. ${GEKIGA_FACE_CONSTRUCTION} Fine dense directional crosshatching ON faces/hands is primary; solid black is a local secondary accent, with fine white gaps between strokes. FULL COLOR. ${OPAQUE_COLOR_RENDERING} Keep identity/age and scripted emotion/gaze/pose/Camera; no added anger, age or wrinkles. Same face means same identity, not retained anime proportions.`;

const OPENAI_MONOCHROME_GEKIGA_STYLE = `THIS PANEL ONLY: redraw GEKIGA faces. ${GEKIGA_FACE_CONSTRUCTION} Fine dense directional crosshatching ON faces/hands is primary; solid black is a local secondary accent, with fine white gaps between strokes. Same identity, not anime proportions. Keep identity/age, scripted emotion/gaze/pose/Camera; no added anger, age or wrinkles. 白紙に墨一色。白肌の明部は墨線の間を無地白とし、灰色・網点の下地なし。光源に沿う局所影、褐色肌、衣服のトーンは残す。`;
const NORMAL_COLOR_RENDERING = `${NORMAL_COLOR_G_PEN} ${OPAQUE_COLOR_RENDERING}`;
export const buildNormalPanelRendering = (colorMode='color') => colorMode==='monochrome'
  ? resolveMonochromeRenderIntent({style:'NORMAL'}).lineRule
  : NORMAL_COLOR_RENDERING;

// The same actor construction travels through ordinary/native and API/Web
// paths. It changes the drawing medium, never the camera or visible cast.
export const buildActorMediumInstruction = (style, colorMode = 'color') => {
  const contract = STYLE_DRAWING_CONTRACTS[style];
  const construction = colorMode === 'monochrome'
    ? contract?.actorRenderingMonochrome || contract?.actorRendering
    : contract?.actorRendering;
  // Color cast rosters bind each visible name to the local medium. The shared
  // media/camera/acting contracts retain all-actor, crop and hidden-face scope.
  return construction ? `ACTOR MEDIUM${colorMode === 'monochrome' ? ` ${style}` : ''}: ${construction}` : '';
};

export const buildEmotionBlock = (panelText, colorMode = 'color', { preserveReferenceStyle = false, hasCharacterReferences = true, seriousTone = false, providerFamily = '', resetChibiProportions = false } = {}) => {
  const rawEmotionTag = extractRawEmotionTag(panelText);
  const emo = normalizeEmotionTagToKnownStyle(rawEmotionTag);
  if (preserveReferenceStyle) {
    if (!hasCharacterReferences) return `\nTEXT-ONLY PANEL ACTING ONLY: interpret [EMOTION: ${emo}] as expression, gaze, posture and timing only. Keep the same established linework, rendering, facial construction and body proportions across all four panels; no panel-specific art-style or proportion change.`;
    return `\nREFERENCE-SHEET PANEL ACTING ONLY: interpret [EMOTION: ${emo}] as expression, gaze, posture and timing only. Keep the same reference-sheet linework, rendering, facial construction and body proportions; no panel-specific art-style or proportion change.`;
  }
  if (seriousTone && (emo === 'CHIBI_GAG' || /CHIBI(?:_GAG)?|COMEDY/i.test(rawEmotionTag))) {
    return `${colorMode === 'monochrome' ? '' : '\nNORMAL PANEL RENDERING: ' + NORMAL_COLOR_RENDERING}\nSERIOUS PANEL ACTING ONLY: interpret the emotion cue through expression, gaze, posture, timing, camera and lighting. Keep normal anatomy and the selected serious visual style; no chibi form, comic deformation, gag overlay or proportion change.`;
  }
  const anatomyReset = resetChibiProportions && ['NORMAL', 'GEKIGA', 'WATERCOLOR', 'POP_ART', 'SKETCH'].includes(emo)
    ? '\nPANEL ANATOMY RESET: ordinary body/head ratio, no inherited chibi; facial anatomy follows THIS medium. Explicit scripted proportions win.' : '';
  if (emo === 'NORMAL') return (colorMode === 'monochrome' ? '' : '\nNORMAL PANEL RENDERING: ' + NORMAL_COLOR_RENDERING) + anatomyReset;
  const actorInstruction = buildActorMediumInstruction(emo, colorMode);
  const actorBlock = actorInstruction ? '\n' + actorInstruction : '';
  if (colorMode === 'monochrome') {
    const gag = !seriousTone && SERIOUS_STYLES_FOR_GAG_OVERLAY.has(emo) && rawTagHasComedyIntent(rawEmotionTag)
      ? '\nGAG INTENT OVERLAY: retain dramatic ink/shadows while allowing exaggerated cartoon reactions and comedic timing; do not play the gag straight-serious.' : '';
    // 色に依存しない頭身指定は両モードで共有。複数人物のIMPACTは既存の全員可視レシピを優先。
    const proportions = emo === 'CHIBI_GAG'
      ? 'CHIBI: Explicit user proportions win; otherwise retain shortened body and enlarged head within the requested Camera/Action.'
      : EMOTION_STYLES[emo]?.proportionsMulti === undefined ? EMOTION_STYLES[emo]?.proportions : '';
    const proportionLock = proportions ? `\nPROPORTION OVERRIDE: ${proportions}` : '';
    const lineRule = providerFamily === 'chatgpt' && emo === 'GEKIGA'
      ? OPENAI_MONOCHROME_GEKIGA_STYLE
      : resolveMonochromeRenderIntent({ style: emo, preserveReferenceStyle, seriousTone }).lineRule;
    return `\nMONOCHROME PANEL STYLE LOCK: ${emo}; ${lineRule} Preserve script/Camera/Action, cast, glasses and wardrobe tone assignments.${proportionLock}${gag}${anatomyReset}${actorBlock}`;
  }
  const s = EMOTION_STYLES[emo];
  const styleLock = `PANEL STYLE LOCK: ${emo}; use the selected style recipe below; preserve identity and canonical wardrobe.`;

  // [GAG-OVERLAY] 元タグがコメディ意図を持ち、かつシリアス系の暗い画風に写像された場合のみ、
  //   画風は維持したまま「コミカルな崩し許可」を加点する（例: [EMOTION: PANIC_GAG] → HORROR）。
  const rawTag = rawEmotionTag;
  const gagOverlay = (SERIOUS_STYLES_FOR_GAG_OVERLAY.has(emo) && rawTagHasComedyIntent(rawTag))
    ? (seriousTone ? '' : GAG_INTENT_OVERLAY)
    : '';

  // [v2.31] IMPACT等のソロ演出スタイルがマルチキャラパネルで使われた場合、
  // 「顔アップで60-80%」指示がANTI-FLOATING-EYE RULEと矛盾するのを防ぐ
  // [v3.83] 五感ラベル・メタタグがスピーカーとして誤カウントされるのを防止
  // [v4.6.10] 「セリフ」「台詞」「Dialogue」をメタタグに追加
  const speakersInPanel = [];
  panelText.split('\n').forEach(line => {
    // EMOTIONタグ行を除外
    if (/^\[EMOTION:/i.test(line.trim())) return;
    const m = line.match(/^(.*?)(?:[:：]|「)/);
    if (m && m[1].trim()) {
      const sp = unwrapSpeakerLabel(m[1]);
      if (sp && !speakersInPanel.includes(sp) && !META_SPEAKER_LABEL_RE.test(sp)) speakersInPanel.push(sp);
    }
  });
  const isMultiChar = speakersInPanel.length >= 2;

  // マルチキャラ用フォールバックが定義されている場合はそちらを使用
  if (isMultiChar && s.styleMulti) {
    let block = `\n${styleLock}\nStyle: ${s.styleMulti}`;
    if (s.proportionsMulti) block += `\nPROPORTION OVERRIDE: ${s.proportionsMulti}`;
    if (s.vfxMulti) block += `\nVFX: ${s.vfxMulti}`;
    if (s.surfaceException) block += `\nSTYLE EXCEPTION: ${s.surfaceException}. Intentional style marks may model faces and skin; no unrelated noise.`;
    return block + actorBlock + gagOverlay + anatomyReset;
  }

  const style = providerFamily === 'chatgpt' && emo === 'GEKIGA' ? OPENAI_COLOR_GEKIGA_STYLE : s.style;
  let block = `\n${styleLock}\nStyle: ${style}`;
  if (s.proportions) block += `\nPROPORTION OVERRIDE: ${s.proportions}`;
  if (s.vfx) block += `\nVFX: ${s.vfx}`;
  if (s.surfaceException) block += `\nSTYLE EXCEPTION: ${s.surfaceException}. Intentional style marks may model faces and skin; no unrelated noise.`;
  return block + actorBlock + gagOverlay + anatomyReset;
};

// --- Clean Cast List (Phase 3-C: castList parsing -> externalized) ---
// [v2.30] キャストリストからWEIGHTSタグを抽出してクリーンなデータに整形
export const cleanCastList = (castList, activeOutfit) => {
  let cleanCastData = "";
  let currentCharacter = "";
  const sourceCast = activeOutfit ? stripReferenceWardrobe(castList) : castList;
  const castLines = sourceCast.split('\n');
  for (let i = 0; i < castLines.length; i++) {
    const line = castLines[i].replace(/\*\*/g, '').trim();
    const headingMatch = line.match(CAST_HEADING_RE);
    if (headingMatch) {
      currentCharacter = normalizeCastDisplayName(headingMatch[1]);
      if (!isValidCastHeadingName(currentCharacter)) {
        currentCharacter = "";
        continue;
      }
      cleanCastData += `\n- Character [${currentCharacter}]: `;
    }
    if (!headingMatch && /^#{2,}/.test(line)) {
      continue;
    }
    if (!currentCharacter) continue;
    
    const weightsMatch = line.match(/\[WEIGHTS?\]:\s*(.*)/i);
    if (weightsMatch) {
      let tags = weightsMatch[1].replace(/\|/g, '').trim();
      if (tags && tags !== "()" && tags !== "-") {
        cleanCastData += tags + ", ";
      }
      continue;
    }
    const weightedTags = line.match(/\([a-zA-Z\s_-]+:\d+\.?\d*\)/g);
    if (weightedTags && weightedTags.length >= 2) {
      cleanCastData += weightedTags.join(', ') + ", ";
    } else if (!headingMatch && line && !/^[|#]/.test(line)) {
      cleanCastData += line + ", ";
    }
  }
  if (!cleanCastData.trim()) {
    cleanCastData = sourceCast.trim(); // fallback must not restore reference clothing
  }
  return cleanCastData.trim();
};
