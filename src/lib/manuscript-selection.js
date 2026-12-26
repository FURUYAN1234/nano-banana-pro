export function changePaper(settings,profile) {
  const next={...settings,profile,tiffMarks:false};
  if(profile==='shincomi')return {...next,color:'mono',variant:'both',formats:['tif'],book:false};
  if(settings.profile==='shincomi')return {...next,variant:'with',color:'rgb'};
  return next;
}

export const resetPlacement=p=>({...p,cropApproved:false,stretchApproved:false,panelConfirmed:false});
