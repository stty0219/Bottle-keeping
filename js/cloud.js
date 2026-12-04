// Firebase 登入後的雲端同步：帳本、紀錄、寫入流程
/* ---------- cloud (Firebase) ---------- */
const Cloud={ready:false,user:null,fs:null,auth:null,ref:null,unsubs:[],metaTimer:null,err:'',busy:false,
  ledgerLoaded:false,txnsLoaded:false,txnsFresh:false,authKnown:false,jars:{},jarTxns:{},jarLoaded:{},jarUnsubs:{},jarsUnsub:null,inviteUnsubs:[],invites:[],sent:[],jarTimers:{},jarsLoaded:false,jarsFresh:false};
function cloudConfigured(){return !!(window.FIREBASE_CONFIG&&window.FIREBASE_CONFIG.apiKey&&window.firebase)}
function cloudOn(){return !!(Cloud.user&&Cloud.ref)}
function syncStatus(){
  if(!cloudConfigured()||!Cloud.user){setSync('僅存於此裝置');return}
  if(!Cloud.ref){setSync('連線中…');return}
  if(!navigator.onLine){setSync('離線中，連線後自動同步');return}
  setSync('同步中…');
  Cloud.fs.waitForPendingWrites().then(()=>{if(cloudOn())setSync(navigator.onLine?'已同步':'離線中，連線後自動同步')}).catch(()=>{});
}
window.addEventListener('online',syncStatus);window.addEventListener('offline',syncStatus);

function cloudInit(){
  if(!cloudConfigured())return;
  try{
    firebase.initializeApp(window.FIREBASE_CONFIG);
    Cloud.auth=firebase.auth();Cloud.fs=firebase.firestore();
    Cloud.fs.enablePersistence({synchronizeTabs:true}).catch(()=>{});
    Cloud.ready=true;
    Cloud.auth.onAuthStateChanged(u=>{
      Cloud.user=u||null;Cloud.authKnown=true; // v44: savings goal checks wait until the sign-in state is known
      if(u){cloudConnect().catch(e=>{Cloud.err='雲端連線失敗：'+(e.message||e.code);renderIfSettings();syncStatus()});startReports()}
      else{cloudStop();stopReports();syncStatus();renderIfSettings();recurringCheck()} // v47: signed out = this device only, recurring entries are made at once
    });
  }catch(e){Cloud.err='Firebase 設定有誤：'+e.message}
}
function cloudStop(){
  Cloud.unsubs.forEach(f=>{try{f()}catch(e){}});Cloud.unsubs=[];Cloud.ref=null;Cloud.ledgerLoaded=false;Cloud.txnsLoaded=false;Cloud.txnsFresh=false;
  stopJars();
}

async function writeTxns(ref,txns){
  for(let i=0;i<txns.length;i+=400){
    const b=Cloud.fs.batch();
    txns.slice(i,i+400).forEach(t=>{const {id,...rest}=t;b.set(ref.collection('txns').doc(id),clean(rest))});
    await b.commit();
  }
}
async function deleteAllTxns(ref){
  const qs=await ref.collection('txns').get();
  for(let i=0;i<qs.docs.length;i+=400){const b=Cloud.fs.batch();qs.docs.slice(i,i+400).forEach(d=>b.delete(d.ref));await b.commit()}
}

async function cloudConnect(){
  const u=Cloud.user;Cloud.err='';syncStatus();
  const col=Cloud.fs.collection('ledgers');
  let lid=null;
  if(S.ledgerId&&S.ledgerOwner===u.uid){lid=S.ledgerId}
  else{
    const q=await col.where('members','array-contains',u.uid).get();
    if(q.empty){
      const ref=col.doc();
      await ref.set({name:'我的帳本',owner:u.uid,members:[u.uid],buckets:clean(S.buckets),categories:clean(S.categories),allocMode:S.allocMode||'amount',excessTo:S.excessTo||null,sweepTo:S.sweepTo||null,remainderId:S.sweepTo||null,jarPlan:clean(S.jarPlan||{}),gradeRules:S.gradeRules||null,shelfOrder:S.shelfOrder||null,sumTheme:S.sumTheme||null,themeText:S.themeText?clean(S.themeText):null,myColors:clean(myColors()),kindV43:!!S.kindV43,kindNote:!!S.kindNote,currencies:clean(ledgerCurrencies()),recurring:clean(S.recurring||[]),recurringSkips:clean(S.recurringSkips||[]),calColor:S.calColor||null,
        createdAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      await writeTxns(ref,S.txns);
      lid=ref.id;toast('已把這台裝置的資料上傳到雲端');
    }else{
      lid=q.docs[0].id;
      if(S.txns.length>0&&S.ledgerId!==lid){
        const ok=confirm(`這個帳號在雲端已經有帳本了。\n\n要改用雲端帳本嗎？這台裝置上的 ${S.txns.length} 筆紀錄會先下載成備份檔。\n\n按「取消」會登出，保留這台裝置的資料。`);
        if(!ok){await Cloud.auth.signOut();return}
        exportData();
      }
    }
  }
  S.ledgerId=lid;S.ledgerOwner=u.uid;saveLocal();
  subscribe(col.doc(lid));
}

function subscribe(ref){
  cloudStop();Cloud.ref=ref;
  const fail=e=>{ // ledger gone or no access: forget it and look again
    cloudStop();
    if(e&&e.code==='permission-denied'){S.ledgerId=null;saveLocal();cloudConnect().catch(()=>{})}
    else{Cloud.err='同步中斷：'+(e.message||e.code);renderIfSettings();syncStatus()}
  };
  Cloud.unsubs.push(ref.onSnapshot(snap=>{
    if(!snap.exists){fail({code:'permission-denied'});return}
    if(snap.metadata.hasPendingWrites)return;
    const d=snap.data();
    S.buckets=d.buckets||[];S.categories=d.categories||[];S.allocMode=d.allocMode||'pct';S.remainderId=d.remainderId||null;S.excessTo=d.excessTo||null;S.sweepTo=d.sweepTo||null;S.jarPlan=d.jarPlan||{};S.gradeRules=d.gradeRules||null;S.gradeComments=d.gradeComments||null;S.sumTheme=d.sumTheme||null;S.shelfOrder=d.shelfOrder||null;S.themeText=d.themeText||null;S.ledgerName=d.name||'我的帳本';S.myColors=d.myColors;S.jarOwnerV36=!!d.jarOwnerV36;S.jarOwnerNote=d.jarOwnerNote||null;S.kindV43=!!d.kindV43;S.kindNote=!!d.kindNote;S.currencies=Array.isArray(d.currencies)?d.currencies:undefined;S.recurring=Array.isArray(d.recurring)?d.recurring:[];S.recurringSkips=Array.isArray(d.recurringSkips)?d.recurringSkips:[];S.calColor=d.calColor||null;
    const mig=migrateAlloc()|migrateCover()|migrateKind()|migrateJarPlan()|migrateJarOwner()|migrateTheme()|migrateColors()|migrateSharedCats()|migrateCurrencies();saveLocal();safeRender();updateBell();if(mig)persist();
    if(!Cloud.ledgerLoaded){Cloud.ledgerLoaded=true;startJars()}
    scheduleMirror();recurringCheck();
  },fail));
  // v47: metadata changes too, so we know when the records come from the server (not the offline cache) before making recurring entries
  Cloud.unsubs.push(ref.collection('txns').onSnapshot({includeMetadataChanges:true},qs=>{
    const metaOnly=Cloud.txnsLoaded&&!qs.docChanges().length;
    Cloud.txnsFresh=!qs.metadata.fromCache;
    if(!metaOnly){S.txns=qs.docs.map(d=>Object.assign({},d.data(),{id:d.id}));Cloud.txnsLoaded=true;saveLocal();safeRender();syncStatus();scheduleMirror()}
    recurringCheck();
  },fail));
  renderIfSettings();syncStatus();
}

/* re-render without stealing focus from a field being edited */
let renderQueued=false;
function safeRender(){
  const a=document.activeElement;
  if(a&&a.closest&&a.closest('#view')&&/INPUT|SELECT/.test(a.tagName)){renderQueued=true;return}
  render();
}
document.addEventListener('focusout',()=>{if(renderQueued){setTimeout(()=>{const a=document.activeElement;if(!(a&&a.closest&&a.closest('#view')&&/INPUT|SELECT/.test(a.tagName))){renderQueued=false;render()}},0)}});
function renderIfSettings(){if(tab==='settings')safeRender()}

/* ---------- write paths ---------- */
function persist(){ // buckets & categories
  saveLocal();
  if(!cloudOn())return;
  clearTimeout(Cloud.metaTimer);
  Cloud.metaTimer=setTimeout(()=>{
    Cloud.ref.update({buckets:clean(S.buckets),categories:clean(S.categories),allocMode:S.allocMode||'amount',excessTo:S.excessTo||null,sweepTo:S.sweepTo||null,remainderId:S.sweepTo||null,jarPlan:clean(S.jarPlan||{}),shelfOrder:S.shelfOrder||null,gradeRules:S.gradeRules?clean(S.gradeRules):null,sumTheme:S.sumTheme||null,themeText:S.themeText?clean(S.themeText):null,myColors:clean(myColors()),jarOwnerV36:!!S.jarOwnerV36,jarOwnerNote:S.jarOwnerNote?clean(S.jarOwnerNote):null,kindV43:!!S.kindV43,kindNote:!!S.kindNote,currencies:clean(ledgerCurrencies()),recurring:clean(S.recurring||[]),calColor:S.calColor||null,gradeComments:null,updatedAt:firebase.firestore.FieldValue.serverTimestamp()})
      .catch(e=>{Cloud.err='設定沒有存到雲端：'+(e.message||e.code);renderIfSettings()});
    syncStatus();scheduleMirror();
  },600);
}
// v47: recurringSkips is only written with arrayUnion / arrayRemove (never the whole list), so two devices can't overwrite each other's
const recKeyOf=t=>t&&t.recurringId&&t.recurringMonth?recSkipKey(t.recurringId,t.recurringMonth):null;
function putTxn(t){
  const i=S.txns.findIndex(x=>x.id===t.id);if(i>=0)S.txns[i]=t;else S.txns.push(t);
  const k=recKeyOf(t),unskip=!!k&&(S.recurringSkips||[]).includes(k); // a recurring record put back (undo): no longer skipped
  if(unskip)S.recurringSkips=S.recurringSkips.filter(x=>x!==k);
  saveLocal();
  if(cloudOn()){const {id,...rest}=t,b=Cloud.fs.batch();b.set(Cloud.ref.collection('txns').doc(id),clean(rest));
    if(unskip)b.update(Cloud.ref,{recurringSkips:firebase.firestore.FieldValue.arrayRemove(k)});
    b.commit().catch(e=>toast('雲端儲存失敗：'+(e.code||'')));syncStatus();scheduleMirror()}
}
function removeTxn(id){
  const k=recKeyOf(S.txns.find(x=>x.id===id)); // v47: a deleted recurring record isn't made again
  S.txns=S.txns.filter(t=>t.id!==id);
  if(k&&!(S.recurringSkips||[]).includes(k))S.recurringSkips=(S.recurringSkips||[]).concat([k]);
  saveLocal();
  if(cloudOn()){const b=Cloud.fs.batch();b.delete(Cloud.ref.collection('txns').doc(id)); // one batch: the record and its skip go together
    if(k)b.update(Cloud.ref,{recurringSkips:firebase.firestore.FieldValue.arrayUnion(k)});
    b.commit().catch(()=>{});syncStatus();scheduleMirror()}
}
async function replaceAll(data){ // import / reset
  const keep={ledgerId:S.ledgerId,ledgerOwner:S.ledgerOwner,ledgerName:S.ledgerName};
  S=Object.assign(data,keep);migrate();migrateAlloc();migrateCover();migrateKind();migrateJarPlan();migrateJarOwner();migrateColors();migrateCurrencies();migrateRecurring();saveLocal();render();
  if(cloudOn()){
    setSync('同步中…');
    try{await deleteAllTxns(Cloud.ref);await writeTxns(Cloud.ref,S.txns);await Cloud.ref.update({recurringSkips:clean(S.recurringSkips)});persist()}
    catch(e){toast('雲端更新失敗：'+(e.code||''))}
    syncStatus();
  }
}
