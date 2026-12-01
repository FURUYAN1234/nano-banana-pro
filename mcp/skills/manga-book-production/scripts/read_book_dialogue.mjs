import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [appRoot, bookFile] = process.argv.slice(2);
if (!appRoot || !bookFile) throw new Error('Specify the trusted manga app directory and the project JSON.');
const library = file => pathToFileURL(path.resolve(appRoot, 'src', 'lib', file)).href;
const { getScenarioPanelBlocks } = await import(library('scenario-validation.js'));
const { bookDetailDialogueEntries } = await import(library('mcp/book-detail.js'));
const source = JSON.parse((await readFile(bookFile, 'utf8')).replace(/^\uFEFF/, ''));
const project = source.project ?? source;
const detail = project.plan?.detail?.pages;
if (!Array.isArray(detail) || detail.length !== project.pages.length) {
    throw new Error('The detailed plan for every page is required.');
}
const lines = [];
for (const [index, page] of project.pages.entries()) {
    const script = detail[index];
    if (page.id !== script.pageId) throw new Error('Detailed plan and page order differ.');
    const panels = page.kind === 'illustration'
        ? [{ num: 1, text: script.direction || script.scenario || '' }]
        : getScenarioPanelBlocks(script.scenario);
    if (panels.length !== page.panelCount || panels.some((panel, i) => panel.num !== i + 1)) {
        throw new Error('The expected panels could not all be read on page ' + page.index);
    }
    for (const panel of panels) {
        for (const entry of bookDetailDialogueEntries(panel.text, project.castBible)) {
            lines.push({ page: page.index, panel: panel.num, speaker: entry.sourceSpeaker ?? entry.speaker, text: entry.text });
        }
    }
}
console.log(JSON.stringify(lines));
