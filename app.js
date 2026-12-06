// VIOLA PWA - aligned with the existing Supabase schema.
const SUPABASE_URL = "https://pjnsfzkoetjirbmpcizz.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_VeL5Xs9e3jUtSdAo3JDWzA_yy4tJARr";
const USER_DOMAIN = "login.viola.invalid";
const $ = (id) => document.getElementById(id);
let db = null, session = null, profile = null, ordersCache = [], usersCache = [], profileNames = {};

const money = n => new Intl.NumberFormat("en-US").format(Number(n || 0)) + " د.ع";
const emailFor = username => `${username.trim().toLowerCase()}@${USER_DOMAIN}`;
const roleName = r => r === "admin" ? "مدير" : r === "maker" ? "مجهز" : "مثبت طلبات";
function show(id, yes=true){ $(id).classList.toggle("hidden", !yes); }
function setError(id,msg){ $(id).textContent = msg || ""; }
function configReady(){ return SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_"); }
function init(){
  if(!configReady()){
    show("configNotice",true);
    $("configNotice").textContent="التطبيق يحتاج ربطه بمشروع Supabase قبل تسجيل الدخول وحفظ البيانات على الإنترنت.";
    $("loginForm").addEventListener("submit",e=>{e.preventDefault();setError("loginError","لم يتم إعداد قاعدة البيانات السحابية بعد.");});
    return;
  }
  db = window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
  $("loginForm").addEventListener("submit",login);
  $("logoutBtn").addEventListener("click",logout);
  $("orderForm").addEventListener("submit",createOrder);
  $("userForm").addEventListener("submit",createUser);
  $("refreshBtn").addEventListener("click",loadOrders);
  $("statusFilter").addEventListener("change",renderOrders);
  $("searchOrders").addEventListener("input",renderOrders);
  $("exportBtn").addEventListener("click",exportCsv);
  ["price","paid"].forEach(id=>$(id).addEventListener("input",updateBalance));
  db.auth.onAuthStateChange(async (_event,s)=>{ session=s; if(s) await loadProfile(); else showLoggedOut(); });
  db.auth.getSession().then(async ({data})=>{ session=data.session; if(session) await loadProfile(); });
}
async function login(e){
  e.preventDefault(); setError("loginError","");
  const username=$("loginUsername").value.trim(), password=$("loginPassword").value;
  const {data,error}=await db.auth.signInWithPassword({email:emailFor(username),password});
  if(error){setError("loginError","تعذر تسجيل الدخول. تأكد من اسم المستخدم وكلمة المرور.");return;}
  session=data.session; await loadProfile();
}
async function logout(){ await db.auth.signOut(); session=null; profile=null; showLoggedOut(); }
function showLoggedOut(){ show("loginView",true); show("dashboardView",false); show("logoutBtn",false); }
async function loadProfile(){
  if(!session)return;
  const {data,error}=await db.from("profiles").select("id,username,display_name,user_role,is_active").eq("id",session.user.id).single();
  if(error||!data||!data.is_active){ setError("loginError","الحساب غير مهيأ أو معطل. تواصل مع المدير."); await db.auth.signOut(); return; }
  profile=data;
  $("hello").textContent=`أهلاً ${profile.display_name||profile.username}`;
  $("roleLabel").textContent=`نوع الحساب: ${roleName(profile.user_role)}`;
  show("loginView",false); show("dashboardView",true); show("logoutBtn",true);
  show("addOrderPanel",profile.user_role!=="maker"); show("usersPanel",profile.user_role==="admin");
  await loadOrders();
  if(profile.user_role==="admin") await loadUsers();
  if(!window.violaRealtimeStarted){
    window.violaRealtimeStarted=true;
    db.channel("viola-live").on("postgres_changes",{event:"*",schema:"public",table:"orders"},()=>loadOrders()).subscribe();
  }
}
async function loadOrders(){
  if(!db||!profile)return;
  const {data,error}=await db.from("orders").select("*").order("delivery_at",{ascending:true,nullsFirst:false}).order("created_at",{ascending:false});
  if(error){$("ordersList").textContent="تعذر تحميل الطلبات: "+error.message;return;}
  ordersCache=data||[];
  const ids=[...new Set(ordersCache.map(o=>o.created_by).filter(Boolean))];
  profileNames={};
  if(ids.length){
    const {data:people}=await db.from("profiles").select("id,username").in("id",ids);
    (people||[]).forEach(p=>profileNames[p.id]=p.username);
  }
  renderStats(); renderOrders();
}
function renderStats(){
  $("totalCount").textContent=ordersCache.length;
  $("pendingCount").textContent=ordersCache.filter(o=>["جديد","قيد التجهيز"].includes(o.status)).length;
  $("readyCount").textContent=ordersCache.filter(o=>["تم التجهيز","تم التسليم"].includes(o.status)).length;
  $("balanceTotal").textContent=money(ordersCache.reduce((s,o)=>s+Number(o.remaining_amount ?? (Number(o.total_price||0)-Number(o.paid_amount||0))),0));
}
function dateText(v){ if(!v)return "غير محدد"; const d=new Date(v); return Number.isNaN(d.getTime())?String(v):d.toLocaleString("ar-IQ",{dateStyle:"medium",timeStyle:"short"}); }
function renderOrders(){
  const q=($("searchOrders").value||"").trim().toLowerCase(), status=$("statusFilter").value;
  const filtered=ordersCache.filter(o=>(!status||o.status===status)&&(!q||`${o.customer_name} ${o.customer_phone||""}`.toLowerCase().includes(q)));
  const list=$("ordersList"); list.innerHTML="";
  if(!filtered.length){list.innerHTML='<p class="muted">لا توجد طلبات مطابقة.</p>';return;}
  filtered.forEach(o=>{
    const card=document.createElement("article"); card.className="order-card";
    const statusClass=o.status==="تم التجهيز"||o.status==="تم التسليم"?"ready":o.status==="قيد التجهيز"?"working":"";
    const canUpdate=["admin","maker"].includes(profile.user_role);
    const photo=o.design_image_url?`<img class="order-photo" src="${escapeAttr(o.design_image_url)}" alt="صورة الطلب">`:"";
    const remaining=Number(o.remaining_amount ?? (Number(o.total_price||0)-Number(o.paid_amount||0)));
    card.innerHTML=`
      <div class="order-head"><div class="order-title">طلب #${o.id.slice(0,8)} · ${escapeHtml(o.customer_name)}</div><span class="tag ${statusClass}">${escapeHtml(o.status)}</span></div>
      <div class="order-meta"><span>☎ ${escapeHtml(o.customer_phone||"—")}</span><span>📅 ${escapeHtml(dateText(o.delivery_at))}</span><span>أضيف بواسطة: ${escapeHtml(profileNames[o.created_by]||"موظف")}</span></div>
      <div class="order-details">${escapeHtml(o.details)}</div>${photo}
      <div class="order-money"><span>السعر: <b>${money(o.total_price)}</b></span><span>المدفوع: <b>${money(o.paid_amount)}</b></span><span>المتبقي: <b>${money(remaining)}</b></span></div>
      ${o.notes?`<p class="muted">ملاحظات: ${escapeHtml(o.notes)}</p>`:""}
      ${canUpdate?`<div class="order-actions"><label>حالة التجهيز<select data-status="${o.id}"><option ${o.status==="جديد"?"selected":""}>جديد</option><option ${o.status==="قيد التجهيز"?"selected":""}>قيد التجهيز</option><option ${o.status==="تم التجهيز"?"selected":""}>تم التجهيز</option><option ${o.status==="تم التسليم"?"selected":""}>تم التسليم</option></select></label></div>`:""}`;
    list.appendChild(card);
    const sel=card.querySelector("select[data-status]"); if(sel)sel.addEventListener("change",()=>updateStatus(o.id,sel.value));
  });
}
async function createOrder(e){
  e.preventDefault(); setError("orderError","");
  const total=Number($("price").value||0), paid=Number($("paid").value||0);
  if(paid>total){setError("orderError","المبلغ المدفوع لا يمكن أن يكون أكبر من السعر الكلي.");return;}
  let design_image_url=null; const file=$("photo").files[0];
  if(file){
    if(file.size>8*1024*1024){setError("orderError","حجم الصورة يجب ألا يتجاوز 8 ميغابايت.");return;}
    const path=`${session.user.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;
    const {error:upErr}=await db.storage.from("order-photos").upload(path,file,{upsert:false});
    if(upErr){setError("orderError","تعذر رفع الصورة. قد تحتاج مساحة التخزين order-photos وسياساتها إلى إعداد.");return;}
    const {data}=db.storage.from("order-photos").getPublicUrl(path); design_image_url=data.publicUrl;
  }
  const date=$("deliveryDate").value, time=$("deliveryTime").value;
  let delivery_at=null;
  if(date) delivery_at=new Date(`${date}T${time||"12:00"}`).toISOString();
  const payload={customer_name:$("customer").value.trim(),customer_phone:$("phone").value.trim()||null,delivery_at,details:$("details").value.trim(),design_image_url,total_price:total,paid_amount:paid,remaining_amount:total-paid,notes:$("notes").value.trim()||null,created_by:session.user.id,updated_by:session.user.id,status:"جديد"};
  const {error}=await db.from("orders").insert(payload);
  if(error){setError("orderError","تعذر حفظ الطلب: "+error.message);return;}
  $("orderForm").reset(); $("price").value="0"; $("paid").value="0"; updateBalance(); await loadOrders();
}
async function updateStatus(id,status){
  const {error}=await db.rpc("update_order_status",{p_order_id:id,p_new_status:status});
  if(error){alert("تعذر تحديث حالة الطلب: "+error.message);await loadOrders();return;} await loadOrders();
}
async function createUser(e){
  e.preventDefault(); setError("userError","");
  const username=$("newUsername").value.trim().toLowerCase(), password=$("newPassword").value, role=$("newRole").value;
  const {data,error}=await db.functions.invoke("create-user",{body:{username,password,role,display_name:username}});
  if(error){setError("userError",error.message||"تعذر إنشاء الحساب.");return;}
  $("userForm").reset(); await loadUsers(); setError("userError","تم إنشاء الحساب بنجاح.");
}
async function loadUsers(){
  const {data,error}=await db.from("profiles").select("username,display_name,user_role,is_active").order("created_at");
  if(error){setError("userError","تعذر تحميل الحسابات: "+error.message);return;}
  usersCache=data||[];
  $("usersList").innerHTML=usersCache.map(u=>`<div class="user-row"><b>${escapeHtml(u.username)}</b><span>${roleName(u.user_role)} · ${u.is_active?"نشط":"معطل"}</span></div>`).join("");
}
function updateBalance(){ $("remainingPreview").textContent=money(Math.max(0,Number($("price").value||0)-Number($("paid").value||0))); }
function exportCsv(){
  const rows=[["رقم الطلب","الزبون","الهاتف","موعد التسليم","التفاصيل","السعر","المدفوع","المتبقي","الحالة"],...ordersCache.map(o=>[o.id,o.customer_name,o.customer_phone,o.delivery_at,o.details,o.total_price,o.paid_amount,o.remaining_amount,o.status])];
  const csv="\uFEFF"+rows.map(r=>r.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(",")).join("\n");
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})); a.download="VIOLA-orders.csv"; a.click(); URL.revokeObjectURL(a.href);
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function escapeAttr(s){return escapeHtml(s);}
init();
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}));
