// Supabase Edge Function: manager-only account creation.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", {headers:cors});
  const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
  try {
    const authHeader=req.headers.get("Authorization"); if(!authHeader)return json({error:"Unauthorized"},401);
    const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});
    const {data:userData,error:userErr}=await caller.auth.getUser();
    if(userErr||!userData.user)return json({error:"Unauthorized"},401);
    const adminDb=createClient(url,service);
    const {data:actor,error:actorErr}=await adminDb.from("profiles").select("user_role,is_active").eq("id",userData.user.id).single();
    if(actorErr||!actor||actor.user_role!=="admin"||!actor.is_active)return json({error:"مدير النظام فقط يستطيع إنشاء الحسابات"},403);
    const {username,password,role,display_name}=await req.json();
    const clean=String(username||"").trim().toLowerCase();
    if(!/^[a-z0-9_]{3,24}$/.test(clean))return json({error:"اسم المستخدم يجب أن يكون 3-24 حرفاً إنجليزياً أو رقماً أو _"},400);
    if(String(password||"").length<8)return json({error:"كلمة المرور يجب أن تكون 8 أحرف على الأقل"},400);
    if(!["order_taker","maker"].includes(role))return json({error:"نوع الحساب غير صالح"},400);
    const email=`${clean}@login.viola.invalid`;
    const {data:created,error:createErr}=await adminDb.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:clean}});
    if(createErr||!created.user)return json({error:createErr?.message||"تعذر إنشاء المستخدم"},400);
    const {error:profileErr}=await adminDb.from("profiles").insert({id:created.user.id,username:clean,display_name:String(display_name||clean),user_role:role,is_active:true});
    if(profileErr){await adminDb.auth.admin.deleteUser(created.user.id);return json({error:profileErr.message},400);}
    return json({success:true,username:clean,role});
  } catch(_e){return json({error:"حدث خطأ غير متوقع"},500);}
});
