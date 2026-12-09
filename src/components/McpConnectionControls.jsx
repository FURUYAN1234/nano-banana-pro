import React from 'react';
import { createPortal } from 'react-dom';
import { MCP_OPERATION_LABELS } from '../lib/mcp/operation-labels.js';

export default function McpConnectionControls({status,claimed,canConnect,onConnect,onDisconnect,manualSaveActive = false}) {
  if(typeof document==='undefined')return null;
  const offerConnection = (!claimed || Boolean(status.error)) && (canConnect || status.connecting);
  const label=status.error?(claimed?'MCP 接続を確認':'MCP停止済み・接続確認なし'):status.connected?status.busy
    ? `MCP｜${MCP_OPERATION_LABELS[status.operation]||'AI操作中'}${status.pageIndex?`・${status.pageIndex}ページ`:''}`:'MCP 接続済み':'MCP 接続待ち';
  return createPortal(<aside inert={manualSaveActive || undefined} className={`mcp-controls-corner ${claimed?'mcp-controls-claimed':'mcp-controls-unclaimed'}`} aria-label="ローカルMCP接続">
    <span className={`mcp-corner-status ${status.connected&&!status.error?'mcp-corner-connected':''}`} role="status" title={status.error||label}>{label}</span>
    {offerConnection && <button type="button" className="mcp-corner-button" disabled={!canConnect||status.connecting} onClick={onConnect}>AI操作を許可</button>}
    {claimed && <button type="button" className="mcp-corner-button mcp-corner-disconnect" disabled={status.connecting} onClick={onDisconnect}>停止して手動に戻る</button>}
  </aside>,document.body);
}
