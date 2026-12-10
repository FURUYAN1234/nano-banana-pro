import popArt from '../assets/panel-medium-pop-art.png?inline';
import watercolor from '../assets/panel-medium-watercolor.png?inline';
import gekiga from '../assets/panel-medium-gekiga.png?inline';
import { selectPanelMediumStyles } from './panel-medium-reference.js';

// Static visual vocabulary: generated once, with no extra generation per page.
// Its anonymous subject is excluded from character/material identity by the role manifest.
const sampleImages = { POP_ART: popArt, WATERCOLOR: watercolor, GEKIGA: gekiga };

export function getBuiltinPanelMediumReference(options) {
  const styles = selectPanelMediumStyles(options);
  return styles.length ? styles.map(style => ({ style, imageUrl: sampleImages[style] })) : null;
}
