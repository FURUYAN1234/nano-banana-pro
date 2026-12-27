import {printProfiles} from './print-plan.js';

// The interactive editor opts into proportional fitting. Keep explicit
// placement choices and the book/automation print contract independent.
export function defaultPageFit(profile) {
  return printProfiles.find(p=>p.id===profile)?.fit==='match'?'inner':'contain';
}

export function changePaper(settings,profile) {
  const next={...settings,profile,tiffMarks:false};
  if(profile==='shincomi')return {...next,color:'mono',variant:'both',formats:['tif'],book:false};
  if(settings.profile==='shincomi')return {...next,variant:'with',color:'rgb'};
  return next;
}

export const resetPlacement=p=>({...p,cropApproved:false,stretchApproved:false,panelConfirmed:false});
