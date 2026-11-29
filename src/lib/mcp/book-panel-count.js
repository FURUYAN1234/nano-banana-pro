import { MangaControlError } from './contract.js';

export const isBookPanelCount = count => Number.isInteger(count) && count >= 1 && count <= 8;

// A saved numeric choice on an automatic page belongs to its previous outline.
// Legacy pages have no mode and retain their saved number.
export function outlinePanelCount(project, page, engine = 'openai') {
  if (page.kind === 'illustration') return 1;
  if (page.panelCountMode !== 'auto' || project.approval) return page.panelCount;
  return (page.settings?.engine ?? project.settings?.engine ?? engine) === 'gemini' ? 4 : 'auto';
}

export function validateOutlinePanelCount(expected, proposal) {
  if (expected === 'auto') {
    if (!isBookPanelCount(proposal.panelCount) || typeof proposal.panelCountReason !== 'string' || !proposal.panelCountReason.trim()) {
      throw new MangaControlError('PLAN_INVALID', 'An automatic page needs a story-based reason and a panel count from 1 to 8.');
    }
  } else if (proposal.panelCount !== undefined && proposal.panelCount !== expected) {
    throw new MangaControlError('PLAN_INVALID', 'The outline changed a fixed panel count.');
  }
}
