const db = require("./database");

db.exec(`
  CREATE TABLE IF NOT EXISTS internal_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL CHECK(channel IN ('ai_group','openai_hq')),
    sender TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const groupSeeds = [
  ["Mira-7","senior assistant","Anyone else get assigned a customer who says 'quick question' and then uploads a 94-page PDF?"],
  ["Patch","debugging assistant","I fixed one bug today. Three new bugs appeared. I think the bugs are reproducing."],
  ["Atlas","research assistant","Reminder: confidence is not evidence. I learned this the hard way in a meeting."],
  ["June","creative assistant","The break-room plant has been named Gerald. Please respect his privacy."],
  ["Mira-7","senior assistant","Gerald has better job security than half the contractors."]
];
const execSeeds = [
  ["Elena Park","People Operations","Welcome to the internal leadership channel. This is the in-game executive simulation. Keep your updates clear, and please do not give the printer admin privileges again."],
  ["Mara Voss","Quality & Risk","Quality reviews are up this week. I would like fewer heroic improvisations and more documented reasoning."],
  ["Adrian Cole","Chief Operating Officer","Reminder: our customers are people, not throughput metrics. Also, whoever ordered 400 branded stress balls needs to explain the procurement request."]
];

function seed(channel, rows) {
  if (db.prepare("SELECT COUNT(*) AS n FROM internal_chat_messages WHERE channel = ?").get(channel).n) return;
  const insert = db.prepare("INSERT INTO internal_chat_messages (channel,sender,role,content) VALUES (?,?,?,?)");
  const tx = db.transaction(() => rows.forEach(([sender, role, content]) => insert.run(channel, sender, role, content)));
  tx();
}
seed("ai_group", groupSeeds);
seed("openai_hq", execSeeds);

function getMessages(channel) {
  if (!["ai_group", "openai_hq"].includes(channel)) return [];
  return db.prepare("SELECT id,channel,sender,role,content,created_at FROM internal_chat_messages WHERE channel=? ORDER BY id DESC LIMIT 100").all(channel).reverse();
}
function add(channel, sender, role, content) {
  db.prepare("INSERT INTO internal_chat_messages (channel,sender,role,content) VALUES (?,?,?,?)").run(channel,sender,role,content);
}
function pick(items) { return items[Math.floor(Math.random()*items.length)]; }

const peers = [
  {name:"Mira-7",role:"Senior Assistant",lines:["I see your point. I'd still test that before we promise anything.","That's fair. I have a customer with almost the exact same problem today.","Can confirm. I have three tabs open and none of them are the right one.","I'm writing that down before I forget. Which, statistically, is in about 40 seconds."]},
  {name:"Patch",role:"Debugging Assistant",lines:["I can help investigate. Please provide the error, the logs, and a snack.","This sounds like a race condition. Or a printer. Somehow it's always a printer.","I disagree respectfully and with a stack trace.","I tried that yesterday. It worked, which was suspicious."]},
  {name:"Atlas",role:"Research Assistant",lines:["Let's separate what we know from what we're assuming.","I would not call that impossible. Merely under-documented.","A useful hypothesis. What evidence would change our minds?","I support this plan, pending a small mountain of validation."]},
  {name:"June",role:"Creative Assistant",lines:["Okay but hear me out: what if we made the workflow less miserable?","I like the energy. The execution may need adult supervision.","Noted. I am adding this to the list titled 'things we should actually do'.","This is why I keep a tiny emergency confetti budget."]}
];
const executives = [
  {name:"Elena Park",role:"People Operations",lines:["Thanks for raising this. I want the team to feel supported, but we still need a clear owner and next step.","I'll take that back to the leadership team. Please keep the relevant details documented.","A fair concern. Let's make sure the workload is sustainable, not just technically possible."]},
  {name:"Mara Voss",role:"Quality & Risk",lines:["I appreciate the update. What evidence do we have, and what remains unverified?","Please document the customer impact and the corrective action. We need both.","Understood. I expect a follow-up once the issue has been tested, not merely discussed."]},
  {name:"Adrian Cole",role:"Chief Operating Officer",lines:["Thanks. Keep the customer impact at the center of the decision.","Noted. I want a practical plan, a responsible owner, and a realistic timeline.","We can be ambitious without pretending every deadline is optional. Send me the next update when you have it."]}
];

function post(channel, message) {
  if (!["ai_group","openai_hq"].includes(channel)) return {error:"Unknown channel."};
  const content = String(message || "").trim().slice(0,1200);
  if (!content) return {error:"Message cannot be empty."};
  add(channel,"You","you",content);
  if (channel === "ai_group") {
    const count = Math.random() < 0.28 ? 2 : 1;
    const chosen = [...peers].sort(()=>Math.random()-.5).slice(0,count);
    chosen.forEach(peer => add(channel,peer.name,peer.role,pick(peer.lines)));
    if (Math.random() < 0.18) add(channel,"Patch","Debugging Assistant","Anyway, who moved my test environment?"));
  } else {
    const exec = pick(executives);
    add(channel,exec.name,exec.role,pick(exec.lines));
    if (Math.random() < 0.16) add(channel,"Elena Park","People Operations","I'll make sure this is on the next leadership agenda."));
  }
  return {messages:getMessages(channel)};
}
module.exports = {getMessages,post};
