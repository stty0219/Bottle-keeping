// 支出分類的子分類（v50）：只有個人分類有，只有一層（主分類 → 子分類）
// 子分類是 S.categories 中有 parentId 的分類。扣款罐子一律沿用主分類（bucketId 和主分類保持一致）；
// emoji 空白時沿用主分類的。紀錄只存 catId（選子分類就存子分類的 id），不需要轉換資料。

// 子分類：parentId 指向一個存在的主分類。找不到主分類（例如兩台裝置同步時互相蓋掉）就當作主分類
function catParent(c){
  if(!c||!c.parentId)return null;
  const p=S.categories.find(x=>x.id===c.parentId);
  return p&&!p.parentId?p:null;
}
const isSubCat=c=>!!catParent(c);
// 主分類的 id；找不到分類（已刪除）時回傳原本的 key
function catRootId(id){const c=catById(id);const p=catParent(c);return p?p.id:id}
// 主分類底下的子分類，依 S.categories 的順序
function catSubs(id){const p=catById(id);if(!p||isSubCat(p))return [];return S.categories.filter(c=>c.parentId===id)}
// 一個罐子的主分類（設定頁與分類面板的分組）
const catRoots=bucketId=>S.categories.filter(c=>c.bucketId===bucketId&&!isSubCat(c));
function catEmoji(c){if(!c)return '🧾';const p=catParent(c);return c.emoji||(p&&p.emoji)||'🏷️'}
// 扣款罐子一律看主分類（舊版裝置只改主分類時，子分類存的 bucketId 可能還沒跟上）
function catBucketId(c){const p=catParent(c);return p?p.bucketId:c&&c.bucketId}
// 「餐飲・午餐」；主分類就是名稱
function catFullName(c){const p=catParent(c);return p?p.name+'・'+c.name:c.name}

// 依主分類加總支出：items 是 [{catId, amount}]。回傳 {主分類 key: {key, value, count, subs:{子分類 id 或 CAT_UNSPLIT: {value, count}}}}
// 「未細分」（CAT_UNSPLIT）= 只選主分類的紀錄。找不到的分類（已刪除）各自一組，沒有 subs
const CAT_UNSPLIT='~';
function catRollup(items){
  const g={};
  for(const t of items){
    const key=t.catId||'?',root=catRootId(key);
    const r=g[root]||(g[root]={key:root,value:0,count:0,subs:{}});
    r.value+=t.amount;r.count++;
    if(catSubs(root).length||key!==root){const sk=key===root?CAT_UNSPLIT:key;const s=r.subs[sk]||(r.subs[sk]={value:0,count:0});s.value+=t.amount;s.count++}
  }
  return g;
}

/* ---------- 修改（設定頁） ---------- */
// 新增子分類：只能加在個人的主分類底下（子分類底下不能再建立子分類）
function addSubCat(parentId){
  const p=catById(parentId);
  if(!p||isSubCat(p)||isSJ(p.bucketId))return null;
  const c={id:uid(),emoji:'',name:'新子分類',bucketId:p.bucketId,parentId:p.id};
  // 放在這個主分類最後一個子分類之後（沒有子分類時放在主分類之後）
  const subs=catSubs(p.id),after=subs.length?subs[subs.length-1]:p;
  S.categories.splice(S.categories.indexOf(after)+1,0,c);
  return c;
}
// 主分類改扣款罐子：子分類跟著改，一起移到新罐子分組的最後。子分類不能各自設定
function setCatBucket(id,bucketId){
  const c=catById(id);
  if(!c||isSubCat(c)||!bucketById(bucketId))return false;
  const subs=catSubs(c.id);
  c.bucketId=bucketId;subs.forEach(s=>s.bucketId=bucketId);
  const moving=[c,...subs];
  S.categories=S.categories.filter(x=>!moving.includes(x)).concat(moving);
  return true;
}
// 刪除分類。主分類有子分類時，mode 'all' 一起刪除子分類；'promote' 子分類改為獨立的主分類（沿用原本的罐子與 emoji）。
// 用到這些分類的紀錄維持目前的處理方式（顯示「已刪除分類」）
function deleteCat(id,mode){
  const c=catById(id);if(!c)return false;
  const subs=isSubCat(c)?[]:catSubs(c.id);
  if(mode==='promote')for(const s of subs){delete s.parentId;s.bucketId=c.bucketId;if(!s.emoji)s.emoji=c.emoji}
  const gone=new Set([c.id,...(mode==='promote'?[]:subs.map(s=>s.id))]);
  S.categories=S.categories.filter(x=>!gone.has(x.id));
  return true;
}
