import {panelMap} from './panel-folders.js';

// The prompt and the export buttons must always use the same readiness check.
export function panelSaveState(mode,scan,editing,hideDialogue){
  if(mode==='materials')return {kind:'materials',plan:null};
  if(!scan||editing)return {kind:'pending',plan:false};
  const {width,height,regions,shared,count}=scan;
  const missing=Array.from({length:count},(_,i)=>i+1).filter(n=>!regions[n-1]);
  if(missing.length)return {
    kind:'missing',plan:false,title:'コマの範囲を指定してください',
    description:missing.join('・')+'コマ目の枠がありません。コマ数を確認し、下の番号を選んで囲んでください。',
  };
  const plan={width,height,regions,shared,hideDialogue};
  try{panelMap(plan,width,height);}
  catch(error){
    return {kind:'invalid',plan:false,title:'コマの範囲を直してください',
      description:error.message+(error.message.includes('重なり')?' 番号を入れ替える途中なら、もう一方のコマも囲み直してください。':'')};
  }
  if(scan.check)return {
    kind:'confirm',plan:false,title:'読み順の確認が必要です',
    description:'青い番号を1から順に見て、合っていれば原稿の下の「この読み順で確定」を押してください。',
  };
  return {kind:'ready',plan,
    title:count===1?'1コマのため読み順の確定は不要です':scan.manual?'読み順は設定済みです':'読み順は自動で判定しました',
    description:'確定ボタンを押す必要はありません。青い枠と番号が合っていれば、そのまま下の保存ボタンから必要な形式を選んでください。',
  };
}
