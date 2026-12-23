import React from 'react';
import { BookOpen, Contact, ExternalLink, PenTool } from 'lucide-react';

const RELATED_APPS = {
  character: {
    url: 'https://furuyan1234.github.io/character-sheet-maker/',
    name: 'キャラクターメーカー',
    icon: Contact,
    action: 'キャラの設定画を作る',
    description: '髪型や服装を決めて、STEP1で使う設定画を作れます。',
  },
  story: {
    url: 'https://furuyan1234.github.io/story-maker/',
    name: 'Story Maker',
    icon: BookOpen,
    action: '物語や台本を練る',
    description: 'あらすじを台本にして、STEP2に貼り付けられます。',
  },
  nazori: {
    url: 'https://furuyan1234.github.io/ai-tracer-nazori-kun/',
    name: 'AIトレーサー なぞり君',
    icon: PenTool,
    action: '原稿からペン線と色を取り出す',
    description: '漫画を線と色のレイヤーに分けて、部分ごとに描き直せます。',
  },
};

export default function RelatedAppLink({ app, apps = [app] }) {
  return (
    <nav className="related-apps" aria-label="専用アプリ">
      <div className="related-apps-heading">
        <strong>もっとこだわるなら、専用アプリへ</strong>
        <span>Super FURU AI 4-koma Systemだけで漫画を作れます。</span>
      </div>
      <div className={apps.length > 1 ? 'related-apps-key-help' : undefined}>
        {apps.map(id => {
          const { url, icon: Icon, name, action, description } = RELATED_APPS[id];
          return (
            <a key={id} className="related-app-link" href={url} target="_blank" rel="noopener noreferrer">
              <Icon className="related-app-icon" size={20} aria-hidden="true" />
              <strong>{action}</strong>
              <span className="related-app-link-name">{name}</span>
              <span className="related-app-link-description">{description}</span>
              <ExternalLink className="related-app-link-external" size={14} aria-label="別タブで開く" />
            </a>
          );
        })}
      </div>
    </nav>
  );
}
