import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { regionOutline, shapePath } from '../lib/panel-outline.js';

const buttonStyle = { width: 'auto', margin: 0, padding: '6px 10px' };
const limit = (value, max) => Math.min(max, Math.max(0, Math.round(value)));
const rectangle = ([x1, y1], [x2, y2]) => [[x1,y1],[x2,y1],[x2,y2],[x1,y2]];

function OutlineSurface({ onPage = false, image, page, disabled, rectMode, rings, active, cursor, setCursor, addPoint, onRectangle }) {
  const gesture = useRef(null);
  const [dragOutline, setDragOutline] = useState(null);
  function eventPoint(event) {
    const box = event.currentTarget.getBoundingClientRect();
    return [limit((event.clientX - box.left) * page.width / box.width, page.width),
      limit((event.clientY - box.top) * page.height / box.height, page.height)];
  }

  return <svg viewBox={`0 0 ${page.width} ${page.height}`} tabIndex={disabled ? -1 : 0} role="group"
      aria-label={onPage ? '表示中の原稿に輪郭を指定' : '原稿上の輪郭を指定'}
      className={onPage ? 'panel-page-overlay' : undefined}
      style={{ display: 'block', width: '100%', ...(onPage ? {} : { maxWidth: 580, height: 'auto' }),
        cursor: 'crosshair', touchAction: rectMode ? 'none' : 'pan-y' }}
      onPointerDown={e => {
        if (disabled || !e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, point: eventPoint(e) };
      }}
      onPointerMove={e => {
        const start = gesture.current;
        if (disabled || !start || start.id !== e.pointerId || (!rectMode && e.pointerType === 'touch')) return;
        if (Math.hypot(e.clientX-start.x, e.clientY-start.y) > 6) setDragOutline(rectangle(start.point, eventPoint(e)));
      }}
      onPointerCancel={() => { gesture.current = null; setDragOutline(null); }}
      onPointerUp={e => {
        const start = gesture.current;
        gesture.current = null;
        setDragOutline(null);
        if (disabled || !start || e.pointerId !== start.id) return;
        const end = eventPoint(e);
        if ((rectMode || e.pointerType !== 'touch') && Math.hypot(e.clientX-start.x, e.clientY-start.y) > 6) {
          if (start.point[0] !== end[0] && start.point[1] !== end[1]) {
            onRectangle(start.point, end);
          }
        } else addPoint(end);
      }}
      onKeyDown={e => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addPoint(cursor); return; }
        const move = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}[e.key];
        if (move) {
          e.preventDefault();
          const step = e.shiftKey ? 1 : Math.max(1, Math.round(Math.min(page.width, page.height) / 100));
          setCursor([limit(cursor[0]+move[0]*step, page.width), limit(cursor[1]+move[1]*step, page.height)]);
        }
      }}>
      {!onPage && <image href={image} width={page.width} height={page.height} />}
      {rings.map((ring, i) => {
        const style = { fill: i ? '#f87171' : '#38bdf8', fillOpacity: .23, stroke: i ? '#ef4444' : '#0284c7', strokeWidth: 2, vectorEffect: 'non-scaling-stroke' };
        return Array.isArray(ring) ? <polygon key={i} points={ring.map(p => p.join(',')).join(' ')} {...style} /> :
          <path key={i} d={shapePath(ring)} fillRule="evenodd" {...style} />;
      })}
      {Array.isArray(active) && active.map(([x,y], i) => <circle key={i} cx={x} cy={y} r={page.width * .005} fill="#0284c7" stroke="white" vectorEffect="non-scaling-stroke" />)}
      {dragOutline && <polygon aria-hidden="true" points={dragOutline.map(p => p.join(',')).join(' ')}
        fill="none" stroke={rings.length > 1 ? '#ef4444' : '#0284c7'} strokeWidth="2" strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />}
      <circle cx={cursor[0]} cy={cursor[1]} r={page.width * .009} fill="none" stroke="#f59e0b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>;
}

export default function PanelOutlinePicker({ image, page, count, panelNumber, onNumberChange, overlayHost, disabled, onConfirm, onCancel, shared=false, lockDraft=false }) {
  const [drafts, setDrafts] = useState({});
  const [cursorPosition, setCursorPosition] = useState(null);
  const [rectMode, setRectMode] = useState(false);
  const frame = page.frames.find(item => item.panelNumber === panelNumber && (page.readingOrderConfirmed || item.selectionMethod === 'manual'));
  const region = frame?.region;
  const draft = drafts[panelNumber];
  const rings = draft ?? (region ? [regionOutline(region), ...(region.exclusions || [])] : [[]]);
  const active = draft?.at(-1);
  const unfinished = lockDraft && !shared && count > 1 && (Boolean(active?.length) || rings.length > 1) && Boolean(draft);
  const cursor = cursorPosition?.number === panelNumber ? cursorPosition.point : (Array.isArray(active) ? active.at(-1) : null) ??
    (region ? [region.x + region.width / 2, region.y + region.height / 2] : [page.width / 2, page.height / 2]).map(Math.round);
  const ready = draft ? (Array.isArray(active) ? active.length : active?.outline?.length) >= 3 : Boolean(region);
  const setRings = next => setDrafts(all => ({ ...all, [panelNumber]: next }));
  const setCursor = point => setCursorPosition({ number: panelNumber, point });
  const editRing = points => setRings([...(draft?.slice(0, -1) || []), points]);

  function addPoint(point) {
    if (disabled) return;
    setCursor(point);
    const current = Array.isArray(active) ? active : [];
    if (rectMode && current.length === 1) {
      if (current[0][0] !== point[0] && current[0][1] !== point[1]) editRing(rectangle(current[0], point));
    } else if (rectMode) {
      editRing([point]);
    } else if (current.length < 96 && (!current.length || current.at(-1).some((v, i) => v !== point[i]))) {
      editRing([...current, point]);
    }
  }
  function undo() {
    if (!draft) return;
    if (Array.isArray(active) && active.length) editRing(active.slice(0, -1));
    else if (draft.length > 1) setRings(draft.slice(0, -1));
  }
  const surfaceProps = { image, page, disabled, rectMode, rings, active, cursor, setCursor, addPoint,
    onRectangle(start, end) { editRing(rectangle(start, end)); setCursor(end); } };

  return <div style={{display:'grid', gap:'var(--outline-gap, 12px)'}}>
    <label hidden={shared} className="outline-number"><span>修正するコマ</span>
      <select aria-label="修正するコマ" value={panelNumber} disabled={disabled || unfinished} onChange={e => {
        setCursorPosition(null);
        onNumberChange(Number(e.target.value));
      }}>
        {Array.from({length:count}, (_,i) => <option key={i} value={i+1}>{i+1}コマ目</option>)}
      </select>
    </label>
    {unfinished && <p role="status" style={{margin:0}}>別のコマを選ぶ前に、今の範囲を「この範囲を使う」で確定するか、「戻る」で取り消してください。</p>}
    <p style={{margin:0}} aria-live="polite">{shared?'枠をまたぐ演出':panelNumber+'コマ目'}{!draft && region ? 'の輪郭を表示中。点を置くと囲み直せます。' :
      `の${rings.length > 1 ? '除外範囲' : shared?'範囲':'修正範囲'}を指定中。`}</p>
    <label><input type="checkbox" checked={rectMode} disabled={disabled} onChange={e => setRectMode(e.target.checked)} /> 四角で囲む</label>
    <p style={{margin:0}}>{rectMode ? '対角の2点を押すか、角から反対の角までドラッグしてください。' :
      '縁に沿って3点以上を押してください。キーボードでは矢印で移動し、Enterで点を置けます。'}</p>
    <OutlineSurface key={panelNumber} {...surfaceProps} />
    {overlayHost && createPortal(<OutlineSurface key={panelNumber} {...surfaceProps} onPage />, overlayHost)}
    <div className="outline-actions" style={{display:'flex', flexWrap:'wrap', gap:'var(--outline-gap, 6px)'}}>
      <button type="button" style={buttonStyle} disabled={disabled || !draft || (!active?.length && rings.length === 1)} onClick={undo}>1点戻す</button>
      <button type="button" style={buttonStyle} disabled={disabled || !ready || rings.length >= 17} onClick={() => setRings([...rings, []])}>除外する範囲を追加</button>
      {draft && region && <button type="button" style={buttonStyle} disabled={disabled} onClick={() => { setRings(undefined); setCursorPosition(null); }}>元の輪郭に戻す</button>}
      <button type="button" style={buttonStyle} disabled={disabled || !ready} className="outline-confirm" onClick={() => onConfirm({panelNumber, outline:rings[0], exclusions:rings.slice(1)})}>この範囲を使う</button>
      <button type="button" style={buttonStyle} disabled={disabled} onClick={onCancel}>戻る</button>
    </div>
  </div>;
}
