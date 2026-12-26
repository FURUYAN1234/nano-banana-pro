// Use paths only. No SVG or XML markup from the local worker is trusted.
const line=/^[MLACQZ0-9eE.,+ \-]+$/;
export async function addPreciseInk(file,{paths,width,height}) {
  const source=await file.text();
  const tag=source.match(/<svg\b[^>]*>/)?.[0]||'';
  if(!Number.isInteger(width)||!Number.isInteger(height)||!tag.includes('width="'+width+'"')||
      !tag.includes('height="'+height+'"')||!Array.isArray(paths))
    throw Error('高精細の線を抽出できませんでした。原画と通常保存はそのまま使えます。');
  // A blank or uninked page is still a valid export.
  if(!paths.length)return file;
  const nodes=paths.map(({d,center,widths,opacity})=>{
    if(typeof d!=='string'||typeof center!=='string'||!line.test(d)||!line.test(center)||
       !Number.isFinite(opacity)||opacity<0||opacity>1||!Array.isArray(widths)||!widths.every(Number.isFinite))
      throw Error('高精細の線データを確認できませんでした。');
    return '<path fill="#000000" fill-rule="nonzero" opacity="'+opacity+'" d="'+d+
      '" data-ink-center="'+center+'" data-ink-widths="'+widths.join(' ')+'"/>';
  });
  const end=source.lastIndexOf('</svg>');
  if(end<0)throw Error('SVGの終端を確認できませんでした。');
  return new Blob([source.slice(0,end),'<g id="precise-ink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:groupmode="layer" inkscape:label="高精細ペン線（CLIPと共通の抽出）" style="display:none">',
    ...nodes,'</g>',source.slice(end)],{type:file.type});
}
