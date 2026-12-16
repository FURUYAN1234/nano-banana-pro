import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const name = 'ComfyUI_H3_FourPanel_NonLM_20261023195344_authfix1.zip';
const published = new URL(`https://github.com/FURUYAN1234/nano-banana-pro/releases/download/v8.7.5/${name}`);
const expectedHash = '4656bffaa29503e0d49440616a092206584da1982b68efd53b4da19a98fdb310';

// Source checkouts do not ship release attachments. Use exactly the same bytes
// as the publisher's staged asset before inspecting or executing any fixture.
export async function readWorkflowTestArchive() {
  const override = process.env.H3_CUSTOM_NODE_ZIP;
  let url = override ? pathToFileURL(override) : new URL(`../../.release-assets/${name}`, import.meta.url);
  let bytes;
  try {
    bytes = await readFile(url);
  } catch (error) {
    if (override || error.code !== 'ENOENT') throw error;
    url = published;
    const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error(`Published workflow archive returned HTTP ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expectedHash) throw new Error('Workflow archive checksum does not match the pinned release');
  return {bytes, url};
}
