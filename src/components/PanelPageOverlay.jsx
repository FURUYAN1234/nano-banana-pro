import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import { frameAtPagePoint, regionOutline, ringPath, shapePath } from '../lib/panel-outline.js';

export default function PanelPageOverlay({ host, page, frames, selectedIndex, label, onSelect, disabled }) {
  const id = useId();
  if (!host) return null;
  return createPortal(<svg className="panel-page-overlay" viewBox={`0 0 ${page.width} ${page.height}`}
    role="group" aria-label="原稿のコマを選択" onClick={event => {
      if (disabled) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const frame = frameAtPagePoint(frames, (event.clientX - rect.left) * page.width / rect.width,
        (event.clientY - rect.top) * page.height / rect.height);
      if (frame) onSelect(frame.index);
    }}>
    {frames.map((frame, position) => {
      const { region, index } = frame;
      const name = label(frame, position);
      const outline = ringPath(regionOutline(region));
      const maskId = `${id}-panel-${index}`;
      return <g key={index}>
        <defs><mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={page.width} height={page.height}>
          <path d={outline} fill="white" />
          {region.exclusions?.map((hole, i) => <path key={i} d={shapePath(hole)} fill="black" fillRule="evenodd" />)}
        </mask></defs>
        <path d={outline} mask={`url(#${maskId})`} role="button" aria-label={`原稿上の${name}`}
          aria-pressed={selectedIndex === index} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
          className="panel-page-region" vectorEffect="non-scaling-stroke"
          onKeyDown={event => {
            if (!disabled && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              onSelect(index);
            }
          }}><title>{name}</title></path>
      </g>;
    })}
  </svg>, host);
}
