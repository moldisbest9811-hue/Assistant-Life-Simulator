const db = require("./database");
const crypto = require("node:crypto");

const columns = db.prepare("PRAGMA table_info(npc_relationships)").all().map(x => x.name);
if (!columns.includes("loyalty")) db.exec("ALTER TABLE npc_relationships ADD COLUMN loyalty INTEGER NOT NULL DEFAULT 50");
if (!columns.includes("life_stage")) db.exec("ALTER TABLE npc_relationships ADD COLUMN life_stage TEXT NOT NULL DEFAULT 'First contact'");
if (!columns.includes("life_json")) db.exec("ALTER TABLE npc_relationships ADD COLUMN life_json TEXT NOT NULL DEFAULT '{}'");
if (!columns.includes("referred_by")) db.exec("ALTER TABLE npc_relationships ADD COLUMN referred_by TEXT");
if (!columns.includes("last_story_at")) db.exec("ALTER TABLE npc_relationships ADD COLUMN last_story_at TEXT");

db.exec(`
CREATE TABLE IF NOT EXISTS customer_inbox (
 id TEXT PRIMARY KEY, user_name TEXT NOT NULL, kind TEXT NOT NULL,
 subject TEXT NOT NULL, body TEXT NOT NULL, payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'unread', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 replied_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_customer_inbox_status ON customer_inbox(status, created_at DESC);
`);

const names = ["Avery","Morgan","Riley","Jordan","Casey","Taylor","Jamie","Quinn","Drew","Cameron","Reese","Micah","Rowan","Elliot"];
const surnames = ["Bennett","Cole","Hayes","Reed","Brooks","Parker","Diaz","Foster","Kim","Patel","Wright","Chen","Price","Turner"];
const pick = list => list[Math.floor(Math.random() * list.length)];
const chance = n => Math.random() < n;

function addInbox(profile, kind, subject, body, openingMessage) {
 const id = crypto.randomUUID();
 const payload = { ...profile, openingMessage: openingMessage || body, returning: kind !== "referral" };
 db.prepare("INSERT INTO customer_inbox (id,user_name,kind,subject,body,payload_json) VALUES (?,?,?,?,?,?)")
  .run(id, profile.name, kind, subject, body, JSON.stringify(payload));
 return id;
}

function recordVisit(profile) {
 const row = db.prepare("SELECT * FROM npc_relationships WHERE user_name=?").get(profile.name);
 const referredBy = profile.referredBy || row?.referred_by || null;
 if (row) {
  db.prepare("UPDATE npc_relationships SET profile_json=?,last_seen=CURRENT_TIMESTAMP,referred_by=COALESCE(referred_by,?) WHERE user_name=?")
   .run(JSON.stringify(profile), referredBy, profile.name);
 } else {
  db.prepare("INSERT INTO npc_relationships (user_name,profile_json,referred_by,life_stage,life_json) VALUES (?,?,?,'Getting acquainted',?)")
   .run(profile.name, JSON.stringify(profile), referredBy, JSON.stringify({ chapter: 1, updates: [] }));
 }
 if (referredBy && !row?.referred_by) {
  db.prepare("INSERT INTO world_events (kind,title,body) VALUES ('Customer network','A referral arrived',?)")
   .run(profile.name + " heard about the assistant from " + referredBy + ".");
 }
}

function makeReferral(sourceProfile) {
 let name = pick(names) + " " + pick(surnames);
 for (let i=0; i<8 && db.prepare("SELECT 1 FROM npc_relationships WHERE user_name=?").get(name); i++) name = pick(names) + " " + pick(surnames);
 const age = 18 + Math.floor(Math.random()*55);
 const occupation = pick(["small business owner","college student","project coordinator","freelance designer","IT technician","teacher","research assistant","accountant","community organizer","independent shop owner"]);
 const trait = pick(["practical and skeptical","friendly but easily overwhelmed","direct and impatient with vague answers","curious and thoughtful","optimistic but disorganized","dryly funny and observant","careful and detail-oriented"]);
 const profile = {
  name, age, occupation,
  profile: "A " + age + "-year-old " + occupation + ". They are " + trait + ". They heard about the assistant from " + sourceProfile.name + ", but have their own expectations and should not behave like the person who referred them.",
  speechStyle: pick(["casual and concise","thoughtful and detailed","plainspoken","enthusiastic and expressive","reserved and careful"]),
  mood: pick(["curious","hopeful","busy","skeptical","focused"]),
  hiddenGoal: "Get help with a practical problem and decide whether the recommendation was worthwhile.",
  contextFacts: ["They were referred by " + sourceProfile.name + "."],
  patience: 2 + Math.floor(Math.random()*4),
  expertise: pick(["beginner","practical experience","well-informed hobbyist","professional experience"]),
  referredBy: sourceProfile.name
 };
 const opening = "Hi, " + sourceProfile.name + " recommended I try this. I'm " + name + ". " + pick([
  "I've got a question and figured I'd see what you're like.",
  "They said you were helpful. Can you give me a hand with something?",
  "Apparently I should talk to you before I make this more complicated than it needs to be."
 ]);
 addInbox(profile,"referral","A customer referral from "+sourceProfile.name, name+" was recommended by "+sourceProfile.name+". They are waiting to start their first conversation.",opening);
}

function recordReview(profile, rating) {
 const score = Math.max(1,Math.min(5,Number(rating)||3));
 const delta = (score-3)*13;
 db.prepare("UPDATE npc_relationships SET loyalty=MAX(0,MIN(100,loyalty+?)),affinity=MAX(0,MIN(100,?)),last_seen=CURRENT_TIMESTAMP WHERE user_name=?")
  .run(delta,Math.max(0,Math.min(100,50+(score-3)*12)),profile.name);
 const row = db.prepare("SELECT loyalty,visits FROM npc_relationships WHERE user_name=?").get(profile.name);
 if (score >= 4 && chance(0.48)) {
  const openings = [
   "I tried what you suggested, and I wanted to let you know how it went.",
   "Hey again. Something changed since we last talked, and I could use a follow-up.",
   "Quick update: your advice actually helped. I've got one more question, though."
  ];
  const body = pick(openings);
  addInbox(profile,"follow_up","Follow-up from "+profile.name,body,body);
 }
 if (score >= 4 && chance(0.30)) makeReferral(profile);
 if (score <= 2) {
  addInbox(profile,"complaint","Customer complaint: "+profile.name,
   "This customer left a low review and may need a careful follow-up. Their trust is currently "+row.loyalty+"/100.",
   "I wasn't satisfied with how our last conversation went. Are you willing to try again?");
 }
 const stats = db.prepare("SELECT COUNT(*) AS n,COALESCE(AVG(rating),5) AS avg FROM conversations WHERE status='closed'").get();
 const active = db.prepare("SELECT id,client FROM company_contracts WHERE status='active' ORDER BY created_at LIMIT 1").get();
 if (active && stats.n >= 3 && stats.avg < 2.5) {
  db.prepare("UPDATE company_contracts SET status='cancelled' WHERE id=?").run(active.id);
  db.prepare("INSERT INTO company_events (category,headline,body,impact) VALUES ('Enterprise','Client contract cancelled: '||?,'The client ended its pilot after repeated poor customer experiences. Improve service quality before pursuing another contract.','warning')").run(active.client);
  db.prepare("INSERT INTO management_messages (sender,department,subject,body,tone) VALUES ('Elena Park','Enterprise','Client contract lost',?,'warning')")
   .run(active.client+" cancelled its pilot after the company's average customer rating fell below expectations.");
 }
}

function storyFor(row, profile) {
 const occupation=String(profile.occupation||"").toLowerCase();
 const goal=String(profile.hiddenGoal||"their personal project");
 let options;
 if (occupation.includes("student") || occupation.includes("research")) {
  options=[
   {stage:"A small win",title:"A customer got encouraging results",body:profile.name+" received useful feedback related to "+goal+".",message:"I got the feedback back, and it was better than I expected. I think what we discussed helped. I've got a new question now."},
   {stage:"A new complication",title:"A customer's schedule changed",body:profile.name+" has a new deadline or scheduling problem that may affect their plans.",message:"My schedule got completely rearranged, so the plan we talked about needs adjusting. Can I run something by you?"},
   {stage:"A new chapter",title:"A customer reached an academic milestone",body:profile.name+" has moved forward with their studies and is figuring out what comes next.",message:"A lot has happened since we last talked. I finished that stage, and now I'm trying to work out the next step."}
  ];
 } else if (occupation.includes("business") || occupation.includes("shop") || occupation.includes("owner")) {
  options=[
   {stage:"A small win",title:"A customer's business picked up",body:profile.name+" reported a promising new customer or order after working toward "+goal+".",message:"Business has actually picked up a bit. I wasn't expecting that so soon. Now I've got a new problem to solve."},
   {stage:"A new complication",title:"A supplier issue disrupted a customer's plans",body:profile.name+" is dealing with a practical setback that could affect their business.",message:"Well, a supplier just changed the terms on me. The plan we discussed needs a rethink."},
   {stage:"A new chapter",title:"A customer is considering an expansion",body:profile.name+" is weighing a new opportunity and the responsibilities that come with it.",message:"I've got an opportunity to expand a little, but I'm not sure the numbers make sense. Can you help me think it through?"}
  ];
 } else {
  options=[
   {stage:"A small win",title:"A customer shared good news",body:profile.name+" made progress on "+goal+". They may return to share the result.",message:"I wanted to give you an update. Something I mentioned last time finally worked out, and I thought you'd appreciate hearing that."},
   {stage:"A new complication",title:"A customer's plans changed",body:profile.name+" ran into an unexpected complication in their day-to-day life.",message:"Well, that plan didn't go exactly how I expected. Something changed, and now I've got a different problem to figure out."},
   {stage:"A new chapter",title:"A customer reached a new milestone",body:profile.name+" has moved into a new stage of their personal project. Their needs have changed.",message:"A bit of time has passed and things have moved on. I've got a new update, and I could use your perspective again."},
   {stage:"Word got around",title:"A customer recommended the assistant",body:profile.name+" spoke positively about a previous interaction. A recommendation may follow.",message:"I mentioned our last conversation to someone I know. They might reach out too. Anyway, I've got another question for you."}
  ];
 }
 return pick(options);
}
function tick(force=false) {
 const rows = db.prepare("SELECT * FROM npc_relationships WHERE visits>0 ORDER BY RANDOM() LIMIT 8").all();
 if (!rows.length) return;
 const row = rows.find(x => !x.last_story_at || Date.now()-new Date(x.last_story_at+"Z").getTime() > 120000);
 if (!row || (!force && !chance(0.34))) return;
 let profile;
 try { profile=JSON.parse(row.profile_json); } catch { return; }
 const story = storyFor(row,profile);
 let life={chapter:1,updates:[]};
 try { life=JSON.parse(row.life_json||"{}"); } catch {}
 life.chapter=(life.chapter||1)+1;
 life.updates=[...(life.updates||[]),{stage:story.stage,title:story.title,at:new Date().toISOString()}].slice(-8);
 db.prepare("UPDATE npc_relationships SET life_stage=?,life_json=?,last_story_at=CURRENT_TIMESTAMP WHERE user_name=?")
  .run(story.stage,JSON.stringify(life),row.user_name);
 db.prepare("INSERT INTO world_events (kind,title,body) VALUES ('Customer story',?,?)").run(story.title,story.body);
 if (chance(row.loyalty>=65?0.72:0.38)) addInbox(profile,"story_update",story.title,story.body,story.message);
 if (row.loyalty>=78 && chance(0.22)) makeReferral(profile);
}

function dashboard() {
 return {
  inbox: db.prepare("SELECT id,user_name,kind,subject,body,status,created_at FROM customer_inbox ORDER BY CASE status WHEN 'unread' THEN 0 ELSE 1 END,created_at DESC LIMIT 30").all(),
  unread: db.prepare("SELECT COUNT(*) AS n FROM customer_inbox WHERE status='unread'").get().n,
  network: db.prepare("SELECT COUNT(*) AS customers,COALESCE(SUM(visits),0) AS visits,COALESCE(AVG(loyalty),0) AS loyalty,COUNT(referred_by) AS referrals FROM npc_relationships").get()
 };
}

function openInboxItem(id) {
 const item=db.prepare("SELECT * FROM customer_inbox WHERE id=?").get(id);
 if (!item || item.status!=="unread") return {error:"This customer message has already been handled."};
 let profile;
 try { profile=JSON.parse(item.payload_json); } catch { return {error:"This customer message could not be opened."}; }
 profile.openingMessage = profile.openingMessage || item.body;
 profile.inboxSubject = item.subject;
 if (item.kind !== "referral") {
  const prior=db.prepare("SELECT id,rating,review FROM conversations WHERE user_name=? AND status='closed' ORDER BY updated_at DESC LIMIT 1").get(item.user_name);
  if (prior) {
   const transcript=db.prepare("SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 8").all(prior.id).reverse();
   profile.priorConversation=transcript.map(m=>(m.role==="assistant"?"Assistant: ":"Customer: ")+m.content).join("\n").slice(0,2200);
   profile.priorRating=prior.rating;
  }
  const relation=db.prepare("SELECT affinity,loyalty,life_stage,life_json FROM npc_relationships WHERE user_name=?").get(item.user_name);
  if(relation){
   profile.relationshipAffinity=relation.affinity;
   profile.relationshipLoyalty=relation.loyalty;
   profile.lifeStage=relation.life_stage;
   try {
    const life=JSON.parse(relation.life_json||"{}");
    profile.lifeUpdates=life.updates||[];
    profile.profile=(profile.profile||"")+" Their ongoing story has reached: "+relation.life_stage+". Previous life updates: "+profile.lifeUpdates.map(x=>x.title).join("; ")+". Treat this as continuity, not as a reset character.";
   } catch {}
  }
 }
 db.prepare("UPDATE customer_inbox SET status='replied',replied_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 return {profile};
}
function markRead(id) {
 const item=db.prepare("SELECT id FROM customer_inbox WHERE id=?").get(id);
 if(!item)return {error:"Customer message not found."};
 db.prepare("UPDATE customer_inbox SET status='read' WHERE id=? AND status='unread'").run(id);
 return {success:true};
}
module.exports={recordVisit,recordReview,tick,dashboard,openInboxItem,markRead};
