// 事件處理，最後啟動 App
/* ---------- events ---------- */
document.addEventListener('click',e=>{
  const tb=e.target.closest('[data-tab]');
  if(tb){tab=tb.dataset.tab;render();window.scrollTo(0,0);return}
  const el=e.target.closest('[data-action]');if(!el)return;
  const a=el.dataset.action,id=el.dataset.id;
  switch(a){
    case 'open-add':openAdd('expense');break;
    case 'close':closeSheet();break;
    case 'type':setType(el.dataset.t);break;
    // v46 外幣
    case 'cur':curTap();break;
    case 'curpick':setCur(el.dataset.c);break;
    case 'fxedit':draft.fxEdit=!draft.fxEdit;sheetRender();if(draft.fxEdit){const r=document.getElementById(draft.fx&&draft.fx.rate?'fxTwd':'fxRate');if(r)r.focus()}break;
    case 'fxre':fxLoad(draft);syncAmount();break;
    case 'curdel':delCurrency(el.dataset.c);break;
    case 'fxnow':fxRefresh(true).then(c=>{renderIfSettings();toast(c.day===today()?'已更新匯率':'目前無法取得匯率，請稍後再試')});break;
    case 'kp':pressKey(el.dataset.k);break;
    case 'kpshow':{const a=document.activeElement;if(a&&a.blur)a.blur();document.getElementById('sheet').classList.remove('kp-hide');break}
    case 'catall':draft.view='cats';sheetRender();document.getElementById('sheet').scrollTop=0;break;
    case 'catback':draft.view=null;sheetRender();break;
    case 'catpick':draft.catId=id;draft.view=null;sheetRender();break;
    case 'cat':draft.catId=id;refreshCatUI();break;
    case 'subcat':{const c=catById(id),p=catParent(c);draft.catId=draft.catId===id&&p?p.id:id;refreshCatUI();break} // v50: tap the chosen sub-category again to go back to its main category
    case 'save':saveDraft();break;
    case 'tx':openTx(id);break;
    case 'stx':openShared(el.dataset.jid,id);break;
    case 'swdel':swipeDelete(el.dataset.ref);break;
    case 'colorpick':openColor(id,el.dataset.jid,el.dataset.cal==='1');break;
    case 'cset':if(!colorUI.edit)applyColor(el.dataset.c);break;
    case 'cuse':applyColor(colorUI.custom);break;
    case 'cadd':addMyColor();break;
    case 'cedit':toggleColorEdit();break;
    case 'cdel':delMyColor(el.dataset.c);break;
    case 'setsec':toggleSection(el.dataset.k);break;
    case 'kindok':S.kindNote=false;persist();render();break; // v43 conversion notice: dismissed for every device
    case 'catgrp':toggleCatGroup(el.dataset.k);break;
    case 'memgrp':toggleMemGroup(el.dataset.k);break;
    case 'jsx':{ // a contribution / cover row of a personal jar: show that shared jar's records for the same month
      const jid=el.dataset.jid;
      if(!Cloud.jars[jid]){openJarSpend(jid,el.dataset.k,el.dataset.m);break} // no longer a member: explain instead
      listBucket=SJ+jid;listMonth=el.dataset.m;listCat=null;resetPie();render();window.scrollTo(0,0);break}
    case 'vertap':verTap();break;
    case 'devopen':openDev('home');break;
    case 'devgo':devView=el.dataset.v;if(devView==='changelog')clOpen=new Set(CHANGELOG.length?[CHANGELOG[0].v]:[]);devRender();break;
    case 'clsec':{const v=el.dataset.v;if(clOpen.has(v))clOpen.delete(v);else clOpen.add(v);devRender(true);break}
    case 'devclose':closeDev();break;
    case 'devoff':try{localStorage.setItem(DEV_KEY,'0')}catch(_){}closeDev();render();toast('已關閉開發者模式');break;
    case 'grreset':S.gradeRules=null;persist();devRender(true);toast('已恢復預設條件');break;
    case 'gcadd':{const u=ensureThemeText(el.dataset.t);u.comments[el.dataset.g].push('');persist();devRender(true);const ins=document.querySelectorAll(`#dev [data-edit=gc][data-g="${el.dataset.g}"]`);if(ins.length)ins[ins.length-1].focus();break}
    case 'gcdel':{const u=ensureThemeText(el.dataset.t),l=u.comments[el.dataset.g];if(l.length<=1){toast('每個評等至少要保留一句評語');break}l.splice(+el.dataset.i,1);persist();devRender(true);break}
    case 'tcreset':if(!confirm(`確定把「${THEMES[el.dataset.t].name}」的稱號和評語恢復成預設？`))break;if(S.themeText)delete S.themeText[el.dataset.t];persist();devRender(true);toast('已恢復預設');break;
    case 'themeuse':S.sumTheme=el.dataset.t;persist();devRender(true);toast(`已套用「${THEMES[el.dataset.t].name}」`);break;
    case 'themeprev':{const mk=lastFinishedMonth();if(!mk){toast('還沒有已結束、而且有紀錄的月份可以預覽');break}openSummary(mk,el.dataset.t);break}
    case 'catx':{if(!sumState)break;const k=el.dataset.k;sumState.open.has(k)?sumState.open.delete(k):sumState.open.add(k);rerenderSummary();break}
    case 'catmore':if(sumState){sumState.all.add(el.dataset.k);rerenderSummary()}break;
    case 'bell':openNotice();break;
    case 'nclear':{const n=notice();if(n.v===APP_VERSION)setNotice(Object.assign(n,{cleared:true}));clearMigNote();if(rptNewsCount()){rptMarkSeen();renderIfSettings()}closeSheet();updateBell();break}
    case 'reloadapp':location.reload();break;
    // 回報問題（js/report.js）
    case 'rptnew':openRptForm();break;
    case 'rpttype':rptSetType(el.dataset.t);break;
    case 'rptpick':document.getElementById('rptFile').click();break;
    case 'rptimgdel':rptDelImg(el.dataset.i);break;
    case 'rptsend':rptSend();break;
    case 'rptview':openRptView(id);break;
    case 'rptgomine':gotoMyReports();break;
    case 'rptgodev':closeSheet();openDev('reports');break;
    case 'rptfilter':Rpt.filter=el.dataset.v;devRender(true);break;
    case 'rptdev':rptOpenDev(id);break;
    case 'rptsave':rptSave(id);break;
    case 'rptdel':rptDelete(id);break;
    case 'summary':openSummary(listMonth);break;
    case 'sumclose':closeSummary();break;
    case 'cover':{coverOpen=!coverOpen;const s=el.closest('.settle');s.classList.toggle('open',coverOpen);el.setAttribute('aria-expanded',coverOpen);break}
    case 'settle':{settleOpen=!settleOpen;const s=el.closest('.settle');s.classList.toggle('open',settleOpen);el.setAttribute('aria-expanded',settleOpen);break}
    case 'hideinc':{setHideInc(!hideInc);refreshResults();const b=document.querySelector('[data-action="hideinc"]');if(b)b.focus({preventScroll:true});break} // v49：只重繪結果區，焦點留在眼睛按鈕
    case 'qclear':{listQuery='';const i=document.getElementById('lq');if(i){i.value='';i.focus()}document.getElementById('sbox').classList.add('empty');refreshResults();break}
    case 'qall':listAllMonths=!listAllMonths;el.setAttribute('aria-pressed',listAllMonths);refreshResults();break;
    case 'emopick':openEmoji(id,el.dataset.jid);break;
    case 'emoset':applyEmoji(el.dataset.e);break;
    case 'emoinherit':inheritEmoji();break;
    case 'emocustom':{const v=lastEmoji(document.getElementById('emocustom').value);if(!v){toast('請輸入一個 emoji');break}applyEmoji(v);break}
    case 'undo':{const f=undoFn;undoFn=null;document.getElementById('toast').classList.remove('show','act');if(f)f();break}
    case 'delstx':delShared(el.dataset.jid,id,true);break;
    case 'newjar':createJar();break;
    case 'invite':inviteTo(el.dataset.jid);break;
    case 'uninvite':cancelInvite(id);break;
    case 'accept':acceptInvite(id);break;
    case 'decline':declineInvite(id);break;
    case 'leavejar':leaveJar(el.dataset.jid);break;
    case 'deljar':deleteJar(el.dataset.jid);break;
    case 'rmmember':removeMember(el.dataset.jid,id);break;
    case 'verify':sendVerify();break;
    case 'verified':checkVerified();break;
    case 'jaddc':{const j=Cloud.jars[el.dataset.jid];if(!j)break;j.categories=(j.categories||[]).concat([{id:uid(),emoji:'🏷️',name:'新分類'}]);saveJarMeta(el.dataset.jid,['categories']);render();break}
    case 'jdelc':{const j=Cloud.jars[el.dataset.jid];if(!j)break;j.categories=(j.categories||[]).filter(c=>c.id!==id);saveJarMeta(el.dataset.jid,['categories']);render();break}
    case 'deltx':if(!confirm('確定刪除這筆紀錄？'))break;removeTxn(id);closeSheet();render();toast('已刪除');break; // a recurring record is added to recurringSkips (removeTxn)
    // v47 固定收支（js/recurring.js、js/entry.js）
    case 'recnew':openRecNew();break;
    case 'recedit':openRecEdit(id);break;
    case 'recok':openRecConfirm(id,el.dataset.m);break;
    case 'recskip':{const r=recById(id);if(!confirm(`略過${recMonthName(el.dataset.m)}的「${r?recTitle(r).t:'固定收支'}」？這個月不會再記帳。`))break;recSkip(id,el.dataset.m);render();updateBell();toast('已略過這個月');break}
    case 'recpause':recPause(id);break;
    case 'recresume':recResume(id);break;
    case 'recdel':recDelete(id);break;
    case 'recgo':closeSheet();tab=el.dataset.t==='list'?'list':'home';if(tab==='list'){listBucket='all';listMonth=curMonth();listCat=null;resetPie()}render();window.scrollTo(0,0);break;
    case 'mshift':goMonth(+el.dataset.d);break; // v51: same rule and animation as swiping
    case 'mnow':goMonthTo(curMonth());break;
    case 'tolist':listBucket='all';tab='list';render();window.scrollTo(0,0);break;
    case 'pie':{const k=el.dataset.key;if(listBucket==='all'){listBucket=k;listCat=null;resetPie()}
      else if(!listCatRoot&&!isSJ(listBucket)&&catSubs(k).length){resetPie();listCatRoot=k;listCat=null} // v50: open a main category into its sub-categories
      else listCat=listCat===k?null:k;render();break}
    case 'pieback':resetPie();listCat=null;render();break;
    case 'jump':listBucket=el.dataset.bucket;listCat=null;resetPie();tab='list';render();window.scrollTo(0,0);break;
    case 'lb':listBucket=el.dataset.b;listCat=null;resetPie();render();break;
    // v48 明細的日曆：選日曆時清除搜尋（搜尋中一律顯示列表）
    case 'lview':setListMode(el.dataset.v);if(listMode==='cal'&&listQuery)listQuery='';listCat=null;resetPie();render();break;
    case 'calday':pickCalDay(el.dataset.d);break;
    case 'addb':S.buckets.push({id:'b_'+uid(),name:'新罐子',pct:0,amt:0,kind:'spend',carry:false,color:PALETTE[S.buckets.length%PALETTE.length]});persist();render();break; // v43: a new jar is a spending jar that resets every month
    case 'delb':{
      const used=S.txns.some(t=>t.bucketId===id||(t.type==='income'&&t.mode==='one'&&t.target===id)||t.from===id||t.to===id)||S.categories.some(c=>c.bucketId===id)||Object.values(S.jarPlan||{}).some(jp=>(jp.hist||[]).some(x=>x.src===id&&+x.amt>0));
      if(S.buckets.length<=1){toast('至少要保留一個罐子');break}
      if((S.recurring||[]).some(r=>(r.type==='income'&&r.mode==='one'&&r.target===id)||r.from===id||r.to===id)){toast('有固定收支在用這個罐子，先到「固定收支」修改或刪除');break} // v47
      if(used){toast('這個罐子有紀錄或分類在用，先把分類改到別的罐子');break}
      {const own=jarsList().find(j=>{const e=jarEff((S.jarPlan||{})[j.id],curMonth());return e&&e.src===id});if(own){toast(`「${own.name}」屬於這個罐子，先把它改到別的罐子`);break}}
      S.buckets=S.buckets.filter(b=>b.id!==id);
      for(const b of S.buckets)if(b.coverBy===id)b.coverBy=null;
      for(const jp of Object.values(S.jarPlan||{}))for(const x of (jp.hist||[]))if(x.coverBy===id)x.coverBy=null;
      if(S.excessTo===id)S.excessTo=fallbackPin().id;
      if(S.sweepTo===id)S.sweepTo=fallbackPin().id;
      for(const p of [excessBucket(),sweepBucket()])if(p&&!isSave(p)){p.kind='save';p.carry=true} // no savings jar left: the fallback becomes one
      persist();render();break}
    case 'addc':S.categories.push({id:uid(),emoji:'🏷️',name:'新分類',bucketId:bucketById(el.dataset.b)?el.dataset.b:S.buckets[0].id});persist();render();break;
    case 'delc':{const c=catById(id);if(!c)break; // v50: a main category with sub-categories asks what happens to them
      if(catSubs(id).length){openCatDelete(id);break}
      deleteCat(id);persist();render();break}
    case 'delcx':deleteCat(id,el.dataset.m);closeSheet();persist();render();toast(el.dataset.m==='promote'?'已刪除，子分類改為獨立的主分類':'已刪除分類與子分類');break;
    case 'addsc':{const c=addSubCat(id);if(!c)break; // v50: open the main category's sub-categories and focus the new one
      const k='p:'+id,o=new Set(catOpenKeys());if(!o.has(k)){o.add(k);try{localStorage.setItem(CAT_OPEN_KEY,JSON.stringify([...o]))}catch(_){}}
      persist();render();const n=document.querySelector(`[data-edit=cname][data-id="${c.id}"]`);if(n){n.focus();n.select()}break}
    case 'export':exportData();break;
    case 'csv':exportCSV();break;
    case 'import':document.getElementById('importFile').click();break;
    case 'reset':if(confirm(cloudOn()?'確定清除所有紀錄與設定？雲端帳本也會一起清空，無法復原。':'確定清除所有紀錄與設定？這個動作無法復原。')){replaceAll(defaults());toast('已清除')}break;
    case 'auth':authDo(el.dataset.k);break;
    case 'signout':signOutCloud();break;
  }
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='lq'){listQuery=t.value;document.getElementById('sbox').classList.toggle('empty',!t.value);refreshResults();return}
  if(t.dataset.edit==='colorpick'){previewColor(t.value);return}
  if(t.id==='emocustom'){const v=lastEmoji(t.value);if(t.value!==v)t.value=v;return}
  if(t.dataset.edit==='gc'){const u=ensureThemeText(t.dataset.t);u.comments[t.dataset.g][+t.dataset.i]=t.value;persist();return}
  if(t.dataset.edit==='tt'){const u=ensureThemeText(t.dataset.t);u.titles[t.dataset.g]=t.value;persist();return}
  if(draft){
    if(t.id==='amt'){t.value=t.value.replace(/[^0-9]/g,'');draft.amount=t.value;updateHint();return}
    if(t.id==='note'){draft.note=t.value;return}
    if(t.id==='fxRate'){fxSetRate(t.value);return}
    if(t.id==='fxTwd'){fxSetTwd(t.value);return}
    if(t.id==='recDay'){draft.rd.day=t.value;draft.rd.dayTouched=true;updateHint();return} // v47
  }
  const ed=t.dataset.edit;if(!ed||ed==='bcarry'||ed==='bkind'||ed==='bgoal')return; // bgoal applies on change, not while typing
  if(ed==='jname'||ed==='jcemoji'||ed==='jcname'){
    const j=Cloud.jars[t.dataset.jid];if(!j)return;
    if(ed==='jname'){j.name=t.value;saveJarMeta(t.dataset.jid,['name'])}
    else{const c=(j.categories||[]).find(x=>x.id===t.dataset.id);if(!c)return;c[ed==='jcemoji'?'emoji':'name']=t.value;saveJarMeta(t.dataset.jid,['categories'])}
    return;
  }
  if(ed==='jamt'){setJarPlan(t.dataset.jid,'amt',Math.max(0,parseInt(t.value)||0));persist();return}
  if(ed==='bname')bucketById(t.dataset.id).name=t.value;
  if(ed==='bamt'){bucketById(t.dataset.id).amt=Math.max(0,parseInt(t.value)||0);const ps=document.querySelector('#plansum b');if(ps)ps.textContent=money(planSum())}
  if(ed==='cemoji')catById(t.dataset.id).emoji=t.value;
  if(ed==='cname')catById(t.dataset.id).name=t.value;
  persist();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='importFile'&&t.files[0]){importData(t.files[0]);t.value='';return}
  if(t.id==='rptFile'){if(t.files&&t.files.length)rptAddFiles(t.files);t.value='';return}
  if(t.dataset.edit==='curadd'){addCurrency(t.value);return}
  if(t.id==='mpick'){goMonthTo(monthClamp(t.value||curMonth()));return} // v51: 總覽與明細共用；不超過可切換的最遠月份
  if(t.dataset.edit==='bcarry'){const b=bucketById(t.dataset.id);if(b&&!isSave(b)){b.carry=t.checked;persist()}render();return} // spending jars only
  if(t.dataset.edit==='bgoal'){ // v44: empty or 0 = no goal; a new goal is judged afresh (render() → checkGoals())
    const b=bucketById(t.dataset.id);if(!b)return;
    const v=Math.max(0,parseInt(t.value)||0)||null;
    if(v!==(+b.goal>0?+b.goal:null)){b.goal=v;b.goalReachedAt=null;persist()}
    render();return}
  if(t.dataset.edit==='bkind'){ // v43: savings jars always carry; a jar becoming a spending jar starts as 月底歸零
    const b=bucketById(t.dataset.id);if(!b)return;
    if(t.value==='spend'&&isPinned(b)){
      const ex=excessBucket().id===b.id,sw=sweepBucket().id===b.id;
      toast(`「${b.name}」是${ex&&sw?'「收入超過計畫的錢」和「月底的剩餘或不足」':ex?'「收入超過計畫的錢」':'「月底的剩餘或不足」'}放入的罐子，請先在「分配與結算」改到其他儲蓄型罐子`);
      render();return}
    if(t.value==='save'){b.kind='save';b.carry=true}else{b.kind='spend';b.carry=false}
    persist();render();return}
  if(draft){
    if(t.id==='date'){ // v46: a new foreign record follows the date's rate; an existing one keeps its saved rate (重新取得匯率 to change)
      draft.date=t.value;
      if(dCur(draft)&&!draft.editId&&!draft.editShared&&!(draft.fx&&draft.fx.manual)){fxLoad(draft);syncAmount()}
      if(draft.rd&&!draft.rd.dayTouched&&t.value){draft.rd.day=+t.value.slice(8);const e=document.getElementById('recDay');if(e)e.value=draft.rd.day} // v47: 每月幾號 follows the date until changed by hand
      updateHint();return}
    // v47 固定收支
    if(t.id==='recOn'){draft.recOn=t.checked;sheetRender();return}
    if(t.id==='recHow'){draft.rd.how=t.value;updateHint();return}
    if(t.id==='recStart'){draft.rd.startMonth=t.value;updateHint();return}
    if(t.id==='recEnd'){draft.rd.endMonth=t.value;updateHint();return}
    if(t.id==='mode'){draft.mode=t.value;document.getElementById('tgtWrap').classList.toggle('hidden',t.value!=='one');updateHint();return}
    if(t.id==='tgt'){draft.target=t.value;updateHint();return}
    if(t.id==='from'){draft.from=t.value;updateHint();return}
    if(t.id==='to'){draft.to=t.value;updateHint();return}
  }
  if(t.dataset.edit==='cbucket'){ // moves to the end of its new jar's group
    const c=catById(t.dataset.id),b=bucketById(t.value);if(!c||!b)return;
    if(!setCatBucket(c.id,b.id))return; // v50: its sub-categories move with it
    persist();render();toast(`「${c.name}」${catSubs(c.id).length?'和它的子分類':''}已移到「${b.name}」`);return}
  if(t.dataset.edit==='gr'){
    const r=gradeRules(),k=t.dataset.k;let v=Math.max(0,parseInt(t.value)||0);
    if(k==='bMaxOver')r.bMaxOver=Math.min(20,v);
    else{v=Math.min(100,v)/100;r[k]=v;
      if(k==='aRate'&&r.aRate>r.sRate){r.aRate=r.sRate;toast('A 的門檻不能高於 S，已調整為相同')}
      if(k==='sRate'&&r.aRate>r.sRate){r.aRate=r.sRate;toast('A 的門檻已一併調低，不能高於 S')}}
    S.gradeRules=r;persist();devRender(true);return}
  if(t.dataset.edit==='colorpick'){previewColor(t.value);return} // iPhone fires change mid-adjustment: only preview, the buttons apply / save
  if(t.dataset.edit==='sumsort'){try{localStorage.setItem(SORT_KEY,t.value)}catch(_){}rerenderSummary();return}
  if(t.dataset.edit==='motion'){try{localStorage.setItem(MOTION_KEY,t.value)}catch(_){}applyMotion();stopPieSpin();toast('已更新動態效果');return}
  if(t.dataset.edit==='bcover'){const b=bucketById(t.dataset.id);if(b){b.coverBy=t.value&&t.value!==b.id?t.value:null;persist();render()}return}
  if(t.dataset.edit==='excessTo'||t.dataset.edit==='sweepTo'){
    const b=bucketById(t.value);if(!b)return;S[t.dataset.edit]=b.id;
    if(!isSave(b)){b.kind='save';b.carry=true} // pinned jars are savings jars (the menu only lists savings jars)
    persist();render();return}
  if(t.dataset.edit==='jsrc'){setJarPlan(t.dataset.jid,'src',t.value);persist();render();return}
  if(['bname','bamt','jamt','jname'].includes(t.dataset.edit))render();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(document.getElementById('dev')){closeDev();return}if(document.getElementById('summary')){closeSummary();return}closeSheet()}if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('[role=button][data-action]')){e.preventDefault();e.target.click();return}if(e.key==='Enter'&&e.target.id==='lq'){e.preventDefault();e.target.blur();return}if(e.key==='Enter'&&e.target.id==='emocustom'){e.preventDefault();const v=lastEmoji(e.target.value);if(v)applyEmoji(v);else toast('請輸入一個 emoji');return}if(e.key==='Enter'&&(e.target.id==='pw'||e.target.id==='em')){authDo('login');return}if(e.key==='Enter'&&draft&&e.target.tagName==='INPUT'){if(draft.ok&&!hasOp(draft.expr||''))saveDraft();return}
  // physical keyboard on the calculator
  if(draft&&document.getElementById('kp')&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){
    const map={'+':'+','-':'−','*':'×','x':'×','/':'÷','.':'.','Backspace':'del','Enter':'go','=':'go','Delete':'AC'};
    const k=/^\d$/.test(e.key)?e.key:map[e.key];
    if(k){e.preventDefault();pressKey(k)}
  }});
// hide the calculator while typing a note or picking a date; bring it back afterwards
document.addEventListener('focusin',e=>{if(e.target.closest&&e.target.closest('#sheetBody')&&/INPUT|SELECT/.test(e.target.tagName)&&document.getElementById('kp'))document.getElementById('sheet').classList.add('kp-hide')});
document.addEventListener('focusout',e=>{if(!(e.target.closest&&e.target.closest('#sheetBody')))return;setTimeout(()=>{const a=document.activeElement;if(!(a&&a.closest&&a.closest('#sheetBody')&&/INPUT|SELECT/.test(a.tagName)))document.getElementById('sheet').classList.remove('kp-hide')},60)});
const obs=new MutationObserver(()=>{if(draft&&document.getElementById('hint')&&!document.getElementById('hint').dataset.init){document.getElementById('hint').dataset.init=1;updateHint()}});
obs.observe(document.getElementById('sheetBody'),{childList:true});

init();
