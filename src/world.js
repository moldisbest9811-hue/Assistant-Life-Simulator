const db = require("./database");
const crypto = require("node:crypto");
const customers = require("./customers");

db.exec(`
CREATE TABLE IF NOT EXISTS world_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS employee_chat (id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL DEFAULT 'general', employee TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS npc_relationships (id INTEGER PRIMARY KEY AUTOINCREMENT, user_name TEXT NOT NULL, profile_json TEXT NOT NULL, affinity INTEGER NOT NULL DEFAULT 50, visits INTEGER NOT NULL DEFAULT 1, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_name));
CREATE TABLE IF NOT EXISTS achievements (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, unlocked_at TEXT);
CREATE TABLE IF NOT EXISTS office_items (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL, theme TEXT NOT NULL, owned INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS daily_challenges (day TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, target INTEGER NOT NULL, progress INTEGER NOT NULL DEFAULT 0, reward INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS minigame_sessions (id TEXT PRIMARY KEY, game TEXT NOT NULL, question TEXT NOT NULL, choices TEXT NOT NULL, answer INTEGER NOT NULL, reward INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed INTEGER NOT NULL DEFAULT 0);
`);

const employeeLines = [
 ["Jonah Reed","does anyone know why the office printer has a network latency graph"],
 ["Imani Chen","I have a hypothesis. I also have concerns about how we got here."],
 ["Noah Patel","the printer is now listed as a stakeholder in the infrastructure review"],
 ["Mara Voss","Please stop giving office equipment access to production systems."],
 ["Elena Park","Reminder: the wellness room is not an acceptable place to store spare servers."],
 ["Jonah Reed","that was one time and the room was cold"],
 ["Noah Patel","whoever took my lunch labeled 'DO NOT EAT' has excellent reading comprehension and terrible morals"],
 ["Imani Chen","The coffee machine has entered an unrecoverable state. I recommend we let it go."]
];
const worldEvents = [
 ["Office","The coffee machine has filed a maintenance request","Facilities says the machine is making a noise described as 'deliberate'. It remains operational, technically."],
 ["People","An employee started a book club","The first meeting is scheduled. Nobody has agreed on a book, but there are already strong opinions."],
 ["Market","A competitor made an unexpected announcement","Cinder Intelligence announced a new assistant tier. The team is watching for customer reaction."],
 ["Customer","A familiar name appeared in the inbox","A previous customer has returned. They remember how the last conversation went."],
 ["Office","The meeting room has been renamed","Someone changed the room display to 'The Consequence Chamber'. Facilities is investigating."],
 ["People","An employee is celebrating a birthday","The team is quietly organizing a celebration. Nobody can agree on cake."],
 ["People","A teammate announced an engagement","The company chat is full of congratulations and increasingly ambitious wedding-planning suggestions."],
 ["People","An employee is considering a new opportunity","A recruiter contacted someone on the team. Management is preparing a retention conversation."],
 ["Research","An unexpected research result appeared","A routine experiment produced a result the team did not predict. R&D has requested a closer look."],
 ["Customer","A well-known fictional researcher requested a demo","A prominent researcher in the simulator's world has asked to evaluate the assistant. This could become an unusual opportunity."],
 ["Office","The break room started a chess ladder","The first match is scheduled. Several employees have already claimed they are undefeated."]
];
const challengePool = [
 ["Conversation starter","Start 3 customer conversations.",3,250],
 ["Five-star service","Earn 2 customer reviews of at least four stars.",2,350],
 ["Team player","Complete 1 team check-in.",1,200],
 ["Keep the lights on","Resolve 1 company incident.",1,250],
 ["Busy day","Send 5 assistant messages.",5,300]
];
const games = [
 {game:"logic",question:"A support queue has 12 tickets. You resolve 4, then 3 new tickets arrive. How many remain?",choices:["8","11","9","15"],answer:1,reward:180},
 {game:"debug",question:"Which condition correctly checks that score is at least 80 in JavaScript?",choices:["score = 80","score >= 80","score => 80","score >== 80"],answer:1,reward:220},
 {game:"priorities",question:"A service is down for every customer. A cosmetic dashboard issue affects one employee. What should be handled first?",choices:["Fix the dashboard color","Restore the customer service","Write a status poem","Schedule a meeting next week"],answer:1,reward:200},
 {game:"trivia",question:"Which data structure follows FIFO order?",choices:["Stack","Queue","Tree","Graph"],answer:1,reward:160}
];
const officeCatalog = [
 ["midnight","Midnight workspace","A deep charcoal office theme with subtle blue lighting.",500,"midnight"],
 ["forest","Quiet forest","A calm green workspace theme.",650,"forest"],
 ["neon","Neon lab","A vivid research-lab accent theme.",900,"neon"],
 ["plants","Desk plants","A small collection of low-maintenance office plants.",250,"decor"],
 ["aquarium","Desk aquarium","A tiny aquarium for the corner of your office.",800,"decor"],
 ["arcade","Break-room arcade","A retro arcade cabinet for employee downtime.",1400,"decor"]
];
db.transaction(() => {
 for (const [id,title,description,price,theme] of officeCatalog) db.prepare("INSERT OR IGNORE INTO office_items (id,name,description,price,theme) VALUES (?,?,?,?,?)").run(id,title,description,price,theme);
 const defs=[["first_chat","First Contact","Complete your first customer conversation."],["regular","A Familiar Face","Have a customer return for another conversation."],["five_star","Nailed It","Earn a five-star review."],["night_shift","After Hours","Complete a night shift."],["team_builder","Team Builder","Hire your first employee."],["problem_solver","Problem Solver","Resolve your first incident."],["minigame","Break-Time Champion","Win a minigame."],["decorator","Make It Yours","Purchase an office item."]];
 for (const [id,title,description] of defs) db.prepare("INSERT OR IGNORE INTO achievements (id,title,description) VALUES (?,?,?)").run(id,title,description);
})();
function today(){return new Date().toISOString().slice(0,10);}
function ensureDaily(){
 const day=today();
 if(!db.prepare("SELECT day FROM daily_challenges WHERE day=?").get(day)){
  const c=challengePool[Math.floor(Math.random()*challengePool.length)];
  db.prepare("INSERT INTO daily_challenges (day,title,description,target,reward) VALUES (?,?,?,?,?)").run(day,...c);
 }
}
function advanceDaily(title){
 const challenge=db.prepare("SELECT * FROM daily_challenges WHERE day=?").get(today());
 if(!challenge||challenge.title!==title||challenge.claimed)return;
 db.prepare("UPDATE daily_challenges SET progress=MIN(target,progress+1) WHERE day=?").run(today());
 const updated=db.prepare("SELECT * FROM daily_challenges WHERE day=?").get(today());
 if(updated.progress>=updated.target){
  db.prepare("UPDATE game_state SET balance=balance+? WHERE id=1").run(updated.reward);
  db.prepare("UPDATE daily_challenges SET claimed=1 WHERE day=?").run(today());
  addFeed("Challenge","Daily challenge completed","You earned $"+updated.reward+" for: "+updated.title+".");
 }
}
function unlock(id){
 const row=db.prepare("SELECT * FROM achievements WHERE id=?").get(id);
 if(row && !row.unlocked_at) db.prepare("UPDATE achievements SET unlocked_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
}
function addFeed(kind,title,body){db.prepare("INSERT INTO world_events (kind,title,body) VALUES (?,?,?)").run(kind,title,body);}
function tick(force=false){
 const last=db.prepare("SELECT MAX(created_at) AS created_at FROM (SELECT created_at FROM world_events UNION ALL SELECT created_at FROM employee_chat)").get();
 const elapsed=last?Date.now()-new Date(last.created_at+"Z").getTime():Infinity;
 if(!force && elapsed<120000)return;
 if(Math.random()<0.72){
  const e=worldEvents[Math.floor(Math.random()*worldEvents.length)];
  addFeed(...e);
 }
 if(Math.random()<0.82){
  const line=employeeLines[Math.floor(Math.random()*employeeLines.length)];
  db.prepare("INSERT INTO employee_chat (employee,message) VALUES (?,?)").run(...line);
 }
 customers.tick(force);
}
function dashboard(){
 ensureDaily();
 const daily=db.prepare("SELECT * FROM daily_challenges WHERE day=?").get(today());
 return {
  events:db.prepare("SELECT * FROM world_events ORDER BY id DESC LIMIT 15").all(),
  chat:db.prepare("SELECT * FROM employee_chat ORDER BY id DESC LIMIT 25").all().reverse(),
  relationships:db.prepare("SELECT user_name,affinity,loyalty,visits,last_seen,life_stage,referred_by FROM npc_relationships ORDER BY last_seen DESC LIMIT 12").all(),
  customerHub:customers.dashboard(),
  achievements:db.prepare("SELECT * FROM achievements ORDER BY unlocked_at IS NULL, title").all(),
  office:db.prepare("SELECT * FROM office_items ORDER BY price").all(),
  daily,
  games:games.map(g=>({game:g.game,label:g.game==="debug"?"Debugging":g.game==="logic"?"Queue math":g.game==="priorities"?"Incident priorities":"Tech trivia"}))
 };
}
function recordCustomer(profile){
 const existing=db.prepare("SELECT * FROM npc_relationships WHERE user_name=?").get(profile.name);
 if(existing){
  db.prepare("UPDATE npc_relationships SET visits=visits+1,last_seen=CURRENT_TIMESTAMP,profile_json=? WHERE user_name=?").run(JSON.stringify(profile),profile.name);
  addFeed("Customer","A returning customer: "+profile.name,profile.name+" has come back. Their previous experience may shape this conversation.");
 }else{
  db.prepare("INSERT INTO npc_relationships (user_name,profile_json) VALUES (?,?)").run(profile.name,JSON.stringify(profile));
 }
 customers.recordVisit(profile);
 const count=db.prepare("SELECT COUNT(*) AS n FROM conversations").get().n;
 if(count>=1)unlock("first_chat");
 const returning=db.prepare("SELECT visits FROM npc_relationships WHERE user_name=?").get(profile.name);
 if(returning?.visits>1)unlock("regular");
 advanceDaily("Conversation starter");
}
function recordClose(profile,rating){
 customers.recordReview(profile,rating);
 const affinity=Math.max(0,Math.min(100,50+(Number(rating)-3)*12));
 db.prepare("UPDATE npc_relationships SET affinity=?,last_seen=CURRENT_TIMESTAMP WHERE user_name=?").run(affinity,profile.name);
 if(Number(rating)===5)unlock("five_star");
 if(Number(rating)>=4)advanceDaily("Five-star service");
}
function returningCustomer(){
 const rows=db.prepare("SELECT profile_json,visits,user_name,affinity,loyalty FROM npc_relationships WHERE visits>=1 ORDER BY RANDOM() LIMIT 8").all();
 if(!rows.length)return null;
 const row=rows[Math.floor(Math.random()*rows.length)];
 const returnChance=Math.max(0.02,Math.min(0.48,0.04+(Number(row.loyalty||50)/230)));
 if(Math.random()>returnChance)return null;
 let p;try{p=JSON.parse(row.profile_json)}catch{return null;}
 const prior=db.prepare("SELECT id,rating,review FROM conversations WHERE user_name=? AND status='closed' ORDER BY updated_at DESC LIMIT 1").get(row.user_name);
 let transcript=[];
 if(prior) transcript=db.prepare("SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 6").all(prior.id).reverse();
 const memory=transcript.map(m=>(m.role==="assistant"?"Assistant: ":"Customer: ")+m.content).join("\n");
 p.returning=true;
 p.priorConversation=memory.slice(0,1800);
 p.priorRating=prior?.rating||null;
 p.relationshipAffinity=row.affinity;
 p.openingMessage="Hey, it's "+p.name+". We spoke before"+(prior?.rating? " and I left a "+prior.rating+"-star review.":"")+". "+(memory?"I wanted to follow up on that conversation.":"I have another question for you.");
 p.profile=(p.profile||"")+" This is a returning customer. They remember their previous interaction. Use priorConversation and priorRating as real memory: refer to relevant details naturally, preserve unresolved context, and let relationshipAffinity influence their trust without mentioning numeric stats.";
 return p;
}
function startGame(game){
 const selected=games.find(g=>g.game===game);
 if(!selected)return {error:"That minigame is unavailable."};
 const id=crypto.randomUUID();
 db.prepare("INSERT INTO minigame_sessions (id,game,question,choices,answer,reward) VALUES (?,?,?,?,?,?)").run(id,selected.game,selected.question,JSON.stringify(selected.choices),selected.answer,selected.reward);
 return {id,game:selected.game,question:selected.question,choices:selected.choices};
}
function answerGame(id,choice){
 const session=db.prepare("SELECT * FROM minigame_sessions WHERE id=?").get(id);
 if(!session||session.completed)return {error:"This challenge has already ended."};
 const correct=Number(choice)===session.answer;
 db.prepare("UPDATE minigame_sessions SET completed=1 WHERE id=?").run(id);
 if(correct){db.prepare("UPDATE game_state SET balance=balance+? WHERE id=1").run(session.reward);unlock("minigame");addFeed("Arcade","Minigame won","Correct answer. You earned $"+session.reward+".");}
 return {success:true,correct,reward:correct?session.reward:0,answer:session.answer};
}
function purchaseOffice(id){
 const item=db.prepare("SELECT * FROM office_items WHERE id=?").get(id);
 if(!item||item.owned)return {error:"That office item is unavailable or already owned."};
 const g=db.prepare("SELECT balance FROM game_state WHERE id=1").get();
 if(g.balance<item.price)return {error:"Not enough credits."};
 db.prepare("UPDATE game_state SET balance=balance-? WHERE id=1").run(item.price);
 db.prepare("UPDATE office_items SET owned=1 WHERE id=?").run(id);
 unlock("decorator");addFeed("Office","Office upgraded: "+item.name,item.description);
 return {success:true};
}
function action(type){
 if(type==="checkin")advanceDaily("Team player");
 if(type==="message")advanceDaily("Busy day");
 if(type==="incident"){unlock("problem_solver");advanceDaily("Keep the lights on");}
 if(type==="hire")unlock("team_builder");
 if(type==="night")unlock("night_shift");
}
function teamMessage(){const lines=employeeLines[Math.floor(Math.random()*employeeLines.length)];db.prepare("INSERT INTO employee_chat (employee,message) VALUES (?,?)").run(...lines);return {success:true};}
module.exports={dashboard,tick,recordCustomer,recordClose,returningCustomer,startGame,answerGame,purchaseOffice,action,teamMessage,addFeed,openCustomerInboxItem:customers.openInboxItem,markCustomerInboxRead:customers.markRead};
