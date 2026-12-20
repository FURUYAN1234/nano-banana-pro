import { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import { renderMangaMeshReference } from './manga-background-3d.js';

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_VERTICES = 90_000;
const MAX_TRIANGLES = 50_000;
const FORMAT_ERROR = 'GLB 2.0の構造または静的な三角形のデータが不正です。';
const invalid = (message=FORMAT_ERROR) => { throw new Error(message); };
const uint = value => Number.isSafeInteger(value) && value >= 0;
const vector = (value,size) => Array.isArray(value) && value.length === size
  && value.every(number=>Number.isFinite(number) && Math.abs(number) <= 100_000);

function inspectJson(data) {
  const pending = [[data,0]];
  let count = 0;
  while (pending.length) {
    const [entry,depth] = pending.pop();
    if (depth > 48 || ++count > 120_000) invalid('GLBの構造が複雑すぎます。');
    if (!entry || typeof entry !== 'object') continue;
    if (Array.isArray(entry) && entry.length > 4096) invalid('GLBの構造が複雑すぎます。');
    for (const [key,value] of Object.entries(entry)) {
      if (/^(?:uri|scripts?)$/i.test(key)) invalid('URI参照やスクリプトを含むGLBは読み込めません。');
      pending.push([value,depth+1]);
    }
  }
  if (data.asset?.version !== '2.0' || data.extensionsRequired?.length || data.extensionsUsed?.length
    || data.skins?.length || data.animations?.length) invalid('拡張・スキン・アニメーションのない静的なGLB 2.0を使用してください。');
  if (data.images?.length || data.textures?.length) invalid('埋め込みのテクスチャ画像は未対応です。材質色付きのGLBを使用してください。');
  for (const [key,limit] of [['nodes',512],['meshes',512],['scenes',32],['materials',512],['accessors',4096],['bufferViews',4096],['cameras',32]]) {
    if (data[key] !== undefined && (!Array.isArray(data[key]) || data[key].length > limit)) {
      invalid('GLBのノード、材質またはメッシュ構造が上限を超えています。');
    }
  }
}

function readContainer(bytes) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 28 || bytes.byteLength > MAX_BYTES) invalid('20 MiB以下のGLB 2.0を使用してください。');
  const view = new DataView(bytes);
  if (view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2
    || view.getUint32(8,true) !== bytes.byteLength) invalid();
  const jsonLength = view.getUint32(12,true);
  const binHeader = 20 + jsonLength;
  if (!jsonLength || jsonLength % 4 || jsonLength > 2_097_152 || binHeader + 8 > bytes.byteLength
    || view.getUint32(16,true) !== 0x4e4f534a) invalid();
  const binLength = view.getUint32(binHeader,true);
  const binOffset = binHeader + 8;
  if (binLength % 4 || view.getUint32(binHeader+4,true) !== 0x004e4942 || binOffset + binLength !== bytes.byteLength) invalid();
  let data;
  try { data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(bytes,20,jsonLength))); }
  catch { invalid(); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid();
  inspectJson(data);
  const internalSize = data.buffers?.[0]?.byteLength;
  if (!Array.isArray(data.buffers) || data.buffers.length !== 1 || !uint(internalSize)
    || internalSize > binLength || internalSize < binLength - 3) invalid();
  return {data,view:new DataView(bytes,binOffset,internalSize)};
}

function accessor(data,bin,id,position) {
  const item = uint(id) && data.accessors?.[id];
  const buffer = uint(item?.bufferView) && data.bufferViews?.[item.bufferView];
  if (!item || !buffer || buffer.buffer !== 0 || item.sparse || item.normalized || !uint(item.count)
    || item.count === 0 || item.count > (position?MAX_VERTICES:MAX_TRIANGLES*3)) invalid();
  const packed = position ? 12 : ({5121:1,5123:2,5125:4})[item.componentType];
  if ((position && (item.componentType !== 5126 || item.type !== 'VEC3'))
    || (!position && (item.type !== 'SCALAR' || !packed))) invalid();
  const stride = buffer.byteStride ?? packed;
  const bufferStart = buffer.byteOffset ?? 0;
  const itemStart = item.byteOffset ?? 0;
  const component = position ? 4 : packed;
  const width = itemStart + (item.count - 1)*stride + packed;
  if (![stride,bufferStart,itemStart,buffer.byteLength].every(uint)
    || stride < packed || stride > 252 || stride % component || (!position && stride !== packed)
    || itemStart % component || (bufferStart+itemStart) % component
    || width > buffer.byteLength || bufferStart + buffer.byteLength > bin.byteLength) invalid();
  const offset = i=>bufferStart+itemStart+i*stride;
  return {count:item.count, component, offset};
}

function localMatrix(node) {
  if (node.matrix !== undefined) {
    if (!vector(node.matrix,16) || node.matrix[3] || node.matrix[7] || node.matrix[11] || node.matrix[15] !== 1) invalid();
    return new Matrix4().fromArray(node.matrix);
  }
  const translation = node.translation ?? [0,0,0], q = node.rotation ?? [0,0,0,1], scale = node.scale ?? [1,1,1];
  if (!vector(translation,3) || !vector(q,4) || !vector(scale,3) || Math.abs(Math.hypot(...q)-1) > .02) invalid();
  return new Matrix4().compose(new Vector3(...translation),new Quaternion(...q).normalize(),new Vector3(...scale));
}

function meshColor(data,id) {
  if (id !== undefined && (!uint(id) || !data.materials?.[id])) invalid();
  const factor = data.materials?.[id]?.pbrMetallicRoughness?.baseColorFactor;
  if (factor === undefined) return [.72,.72,.72];
  if (!vector(factor,4) || factor.some(value=>value<0 || value>1)) invalid();
  return factor.slice(0,3);
}

function authoredView(data,id,matrix) {
  const camera = uint(id) && data.cameras?.[id];
  if (!camera) invalid();
  const from = new Vector3().setFromMatrixPosition(matrix);
  const at = new Vector3(0,0,-1).transformDirection(matrix).add(from);
  const up = new Vector3(0,1,0).transformDirection(matrix);
  const basis = {from:from.toArray(),at:at.toArray(),up:up.toArray()};
  if (camera.type === 'perspective') {
    const field = camera.perspective?.yfov;
    if (!Number.isFinite(field) || field <= 0 || field >= Math.PI) invalid();
    return {...basis,hfov: 2*Math.atan(1.5*Math.tan(field/2))*180/Math.PI};
  }
  if (camera.type !== 'orthographic') invalid();
  const {xmag,ymag} = camera.orthographic ?? {};
  if (![xmag,ymag].every(Number.isFinite) || xmag <= 0 || ymag <= 0) invalid();
  const height = Math.max(ymag,xmag/1.5);
  return {...basis,ortho:[height*1.5,height]};
}

const fitView = bounds => {
  const target = bounds.getCenter(new Vector3());
  const back = new Vector3(1,.61,1.42).normalize();
  const right = new Vector3(0,1,0).cross(back).normalize();
  const up = back.clone().cross(right);
  const hfov=52;
  const horizontal = .85*Math.tan(hfov*Math.PI/360);
  const vertical = horizontal/1.5;
  let distance = .1;
  // Fit all boundary corners at the preview angle and reserve a stable margin.
  for (let i=0;i<8;i++) {
    const corner = new Vector3(
      i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z).sub(target);
    distance = Math.max(distance,corner.dot(back) + Math.max(Math.abs(corner.dot(right))/horizontal,Math.abs(corner.dot(up))/vertical));
  }
  const from = target.clone().addScaledVector(back,distance);
  return {from:from.toArray(),at:target.toArray(),hfov};
};

export function parseGlbReference(bytes) {
  const {data,view:bin} = readContainer(bytes);
  const roots = data.scenes?.[data.scene ?? 0]?.nodes;
  if (!Array.isArray(roots) || roots.length > 512) invalid();
  const triangles = [], bounds = new Box3(), visited = new Set();
  const pending = roots.map(id=>({id,parent:new Matrix4(),level:0})).reverse();
  let vertexCount = 0, primitives = 0, view;
  while (pending.length) {
    const {id,parent,level}=pending.pop();
    const node=uint(id)&&data.nodes?.[id];
    if (!node || visited.has(id) || level > 32 || node.skin !== undefined || node.weights !== undefined) invalid('GLBのシーングラフが不正か深すぎます。');
    visited.add(id);
    const matrix=parent.clone().multiply(localMatrix(node));
    if (node.camera !== undefined && !view) view=authoredView(data,node.camera,matrix);
    if (node.children !== undefined) {
      if (!Array.isArray(node.children) || pending.length+node.children.length>512) invalid('GLBのノード数が上限を超えています。');
      for (const child of [...node.children].reverse()) pending.push({id:child,parent:matrix,level:level+1});
    }
    if (node.mesh === undefined) continue;
    const mesh=uint(node.mesh)&&data.meshes?.[node.mesh];
    if (!Array.isArray(mesh?.primitives) || mesh.weights !== undefined) invalid();
    for (const primitive of mesh.primitives) {
      if (++primitives>1024 || (primitive?.mode ?? 4)!==4 || primitive?.targets?.length) invalid('静的な三角形のGLBだけに対応しています。');
      const position=accessor(data,bin,primitive.attributes?.POSITION,true);
      const indices=primitive.indices === undefined ? null : accessor(data,bin,primitive.indices,false);
      const count=indices?.count ?? position.count;
      vertexCount+=position.count;
      if (count % 3 || vertexCount>MAX_VERTICES || triangles.length+count/3>MAX_TRIANGLES) {
        invalid('GLBは頂点9万、三角形5万までです。');
      }
      const color=meshColor(data,primitive.material);
      const points=Array.from({length:position.count},(_,i)=>{
        const at=position.offset(i);
        const xyz=[0,4,8].map(delta=>bin.getFloat32(at+delta,true));
        if (!vector(xyz,3)) invalid();
        const point=new Vector3(...xyz).applyMatrix4(matrix);
        if (!vector(point.toArray(),3)) invalid();
        bounds.expandByPoint(point);
        return point;
      });
      const method=({1:'getUint8',2:'getUint16',4:'getUint32'})[indices?.component];
      const readIndex=indices ? i=>bin[method](indices.offset(i),true) : i=>i;
      for (let offset=0;offset<count;offset+=3) {
        const triangle=[points[readIndex(offset)],points[readIndex(offset+1)],points[readIndex(offset+2)]];
        if (triangle.some(point=>!point)) invalid();
        triangles.push({points:triangle,color});
      }
    }
  }
  if (!triangles.length || bounds.isEmpty()) invalid('GLBに表示できる静的な立体がありません。');
  return {triangles,view:view??fitView(bounds)};
}

export async function prepareGlbReference(file) {
  if (!file || !uint(file.size) || file.size > MAX_BYTES) invalid('20 MiB以下のGLB 2.0を使用してください。');
  const {triangles,view}=parseGlbReference(await file.arrayBuffer());
  return renderMangaMeshReference(triangles,view);
}
