import React from 'react';
import { MANGA_SKILL_DOWNLOAD, FIVE_APP_SKILL_DOWNLOAD } from '../lib/mcp/distribution.js';

const skills = {
  standalone: {
    label: '漫画シナリオ制作スキルを取得',
    description: '1ページ〜長編のシナリオをAIと相談するためのスキルです。通常の手動制作には必須ではありません。作画・保存まで進めるときはローカルMCPを使います。',
    download: MANGA_SKILL_DOWNLOAD,
    manual: 'manga-standalone-skill-guide-ja.pdf',
    manualLabel: '単体版の説明書PDFをダウンロード',
  },
  connected: {
    label: '5アプリ連携 制作スキルを取得',
    download: FIVE_APP_SKILL_DOWNLOAD,
    manual: 'manga-five-app-skill-guide-ja.pdf',
    manualLabel: '5アプリ連携の説明書PDFをダウンロード',
    apps: [
      ['物語バズメーカー', '題材探し'],
      ['AI Story Maker', '台本'],
      ['AI Character Sheet Maker', '人物設定'],
      ['Super FURU AI 4-koma System', '作画'],
      ['AI Comic Translation Tool', '翻訳'],
    ],
  },
};

function SkillMenu({ skill }) {
  function closeOnEscape(event) {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.preventDefault();
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary').focus();
  }

  return <details className="workflow-skill-menu" name="workflow-production-skills" onKeyDown={closeOnEscape}>
    <summary className="manga-skill-download-link">{skill.label}</summary>
    <div className="workflow-skill-panel">
      {skill.description && <p>{skill.description}</p>}
      {skill.apps && <ul aria-label="連携する5アプリ">
        {skill.apps.map(([name, role]) => <li key={name}><span>{name}</span><span>{role}</span></li>)}
      </ul>}
      <a className="workflow-skill-zip" href={skill.download} target="_blank" rel="noopener noreferrer">制作スキルZIPをダウンロード</a>
      <a className="workflow-skill-manual" href={`${import.meta.env.BASE_URL}downloads/${skill.manual}`} download={skill.manual}>{skill.manualLabel}</a>
    </div>
  </details>;
}

export default function MangaSkillDownloadLink() {
  return <SkillMenu skill={skills.standalone} />;
}

export function FiveAppSkillDownloadLink() {
  return <SkillMenu skill={skills.connected} />;
}
