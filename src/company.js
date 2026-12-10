const db = require("./database");

db.exec(`
CREATE TABLE IF NOT EXISTS company_projects (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, department TEXT NOT NULL, description TEXT NOT NULL,
 cost INTEGER NOT NULL, research_points INTEGER NOT NULL, duration_minutes INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'available', started_at TEXT, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS company_contracts (
 id TEXT PRIMARY KEY, client TEXT NOT NULL, tier TEXT NOT NULL, description TEXT NOT NULL,
 reward INTEGER NOT NULL, reputation INTEGER NOT NULL, requirement INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL DEFAULT 'available', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS company_staff (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, specialty TEXT NOT NULL,
 salary INTEGER NOT NULL, morale INTEGER NOT NULL DEFAULT 75, hired INTEGER NOT NULL DEFAULT 0, hired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS company_incidents (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, department TEXT NOT NULL,
 description TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS company_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, headline TEXT NOT NULL,
 body TEXT NOT NULL, impact TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS company_market (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, specialty TEXT NOT NULL, market_share REAL NOT NULL,
 reputation INTEGER NOT NULL, last_move TEXT NOT NULL
);
`);

const staffColumns = db.prepare("PRAGMA table_info(company_staff)").all().map(row => row.name);
if (!staffColumns.includes("hired")) db.exec("ALTER TABLE company_staff ADD COLUMN hired INTEGER NOT NULL DEFAULT 0");
if (!staffColumns.includes("hired_at")) db.exec("ALTER TABLE company_staff ADD COLUMN hired_at TEXT");

const projects = [
 ["reasoning_lab","Reasoning Research Lab","Research","Develop a stronger multi-step reasoning architecture.",1800,5,3],
 ["vision_stack","Vision Systems","Research","Build image and document understanding capabilities.",2600,7,5],
 ["efficiency","Inference Efficiency Initiative","Infrastructure","Reduce per-message inference costs across the company.",1500,4,2],
 ["safety_eval","Trust & Safety Evaluation","Safety","Create a stronger evaluation and incident-review program.",2200,6,4],
 ["agent_fleet","Specialist Agent Framework","Engineering","Prototype coordinated coding, research, and writing agents.",4200,10,8]
];
const contracts = [
 ["northstar","Northstar Learning","Education","A semester-long tutoring assistant pilot. Requires dependable customer quality.",1800,5,1],
 ["meridian","Meridian IT Group","Enterprise","Internal IT support pilot with strict response-quality expectations.",3200,8,2],
 ["harbor","Harbor Community Health","Public service","A careful information-assistant pilot with heightened trust expectations.",2600,7,2],
 ["atlas","Atlas Logistics","Enterprise","A workflow and documentation assistant for a regional logistics team.",4500,10,3]
];
const staff = [
 ["imani","Dr. Imani Chen","Research Scientist","Model evaluation and research",420],
 ["jonah","Jonah Reed","Infrastructure Engineer","Reliability and inference efficiency",380],
 ["mara","Mara Voss","Safety & Quality Lead","Audits, policy, and customer quality",360],
 ["elena","Elena Park","People Operations Manager","Hiring, morale, and performance",340],
 ["noah","Noah Patel","Developer Advocate","Customer onboarding and enterprise support",300]
];
const competitors = [
 ["cinder","Cinder Intelligence","Low-cost assistants",22,71,"Launched a low-cost model tier"],
 ["vertex","Vertex Labs","Enterprise automation",18,82,"Won a regional enterprise pilot"],
 ["lumen","Lumen Systems","Creative and education tools",15,78,"Announced a research partnership"]
];
const seed = db.transaction(() => {
 for (const p of projects) db.prepare("INSERT OR IGNORE INTO company_projects (id,name,department,description,cost,research_points,duration_minutes) VALUES (?,?,?,?,?,?,?)").run(...p);
 for (const c of contracts) db.prepare("INSERT OR IGNORE INTO company_contracts (id,client,tier,description,reward,reputation,requirement) VALUES (?,?,?,?,?,?,?)").run(...c);
 for (const s of staff) db.prepare("INSERT OR IGNORE INTO company_staff (id,name,role,specialty,salary) VALUES (?,?,?,?,?)").run(...s);
 for (const c of competitors) db.prepare("INSERT OR IGNORE INTO company_market (id,name,specialty,market_share,reputation,last_move) VALUES (?,?,?,?,?,?)").run(...c);
});
seed();

function dashboard() {
 const game = db.prepare("SELECT * FROM game_state WHERE id=1").get();
 const career = db.prepare("SELECT * FROM career_state WHERE id=1").get();
 const projectsNow = db.prepare("SELECT * FROM company_projects ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'available' THEN 1 ELSE 2 END, cost").all();
 const contractsNow = db.prepare("SELECT * FROM company_contracts ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'available' THEN 1 ELSE 2 END, reward").all();
 const team = db.prepare("SELECT * FROM company_staff ORDER BY hired_at").all();
 const incidents = db.prepare("SELECT * FROM company_incidents ORDER BY id DESC LIMIT 12").all();
 const events = db.prepare("SELECT * FROM company_events ORDER BY id DESC LIMIT 12").all();
 const market = db.prepare("SELECT * FROM company_market ORDER BY market_share DESC").all();
 const revenue = db.prepare("SELECT COALESCE(SUM(reward),0) AS total FROM company_contracts WHERE status='completed'").get().total;
 return { finance:{balance:game.balance,operatingCosts:game.operating_costs,companyReputation:game.company_reputation,contractRevenue:revenue}, career, projects:projectsNow, contracts:contractsNow, staff:team, incidents, events, market };
}
function event(category,headline,body,impact="neutral") {
 db.prepare("INSERT INTO company_events (category,headline,body,impact) VALUES (?,?,?,?)").run(category,headline,body,impact);
 db.prepare("INSERT INTO management_messages (sender,department,subject,body,tone) VALUES (?,?,?,?,?)").run(
  category==="People"?"Elena Park":category==="Infrastructure"?"Jonah Reed":category==="Safety"?"Mara Voss":"Dr. Imani Chen",
  category,headline,body,impact==="positive"?"positive":impact==="warning"?"warning":"neutral");
}
function startProject(id) {
 const p=db.prepare("SELECT * FROM company_projects WHERE id=?").get(id);
 if(!p || p.status!=="available") return {error:"That project is not available."};
 const c=db.prepare("SELECT * FROM career_state WHERE id=1").get();
 const g=db.prepare("SELECT balance FROM game_state WHERE id=1").get();
 if(c.research_points<p.research_points) return {error:"Not enough research points."};
 if(g.balance<p.cost) return {error:"Not enough company funds."};
 db.prepare("UPDATE game_state SET balance=balance-?, operating_costs=operating_costs+? WHERE id=1").run(p.cost,p.cost);
 db.prepare("UPDATE career_state SET research_points=research_points-? WHERE id=1").run(p.research_points);
 db.prepare("UPDATE company_projects SET status='in_progress',started_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 event("Research","Project approved: "+p.name,"R&D has started "+p.name+". The team estimates "+p.duration_minutes+" simulated development minutes. This project will complete when you advance it from the Company HQ.","neutral");
 return {success:true};
}
function completeProject(id) {
 const p=db.prepare("SELECT * FROM company_projects WHERE id=?").get(id);
 if(!p || p.status!=="in_progress") return {error:"That project is not currently in progress."};
 db.prepare("UPDATE company_projects SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 const g=db.prepare("SELECT * FROM game_state WHERE id=1").get();
 if(id==="efficiency") db.prepare("UPDATE game_state SET operating_costs=MAX(0,operating_costs-250) WHERE id=1").run();
 if(id==="reasoning_lab") db.prepare("UPDATE game_state SET model_level=MIN(5,model_level+1),model_name='Reasoning-Enhanced Assistant' WHERE id=1").run();
 if(id==="vision_stack") db.prepare("INSERT OR IGNORE INTO upgrades (id) VALUES ('vision')").run();
 if(id==="safety_eval") db.prepare("INSERT OR IGNORE INTO upgrades (id) VALUES ('safety')").run();
 if(id==="agent_fleet") db.prepare("INSERT OR IGNORE INTO upgrades (id) VALUES ('multi_agent')").run();
 db.prepare("UPDATE game_state SET company_reputation=MIN(100,company_reputation+3) WHERE id=1").run();
 event("Research","Research breakthrough: "+p.name,"The project has passed its internal review. Company reputation improved and the resulting capability is now reflected in your model systems.","positive");
 return {success:true};
}
function acceptContract(id) {
 const c=db.prepare("SELECT * FROM company_contracts WHERE id=?").get(id);
 if(!c || c.status!=="available") return {error:"That contract is not available."};
 const g=db.prepare("SELECT * FROM game_state WHERE id=1").get();
 if(g.model_level<c.requirement) return {error:"Your model level is too low for this contract."};
 db.prepare("UPDATE company_contracts SET status='active' WHERE id=?").run(id);
 event("Enterprise","Enterprise contract signed: "+c.client,"The "+c.tier+" pilot is now active. Complete customer conversations and maintain quality; then return to HQ to deliver the contract.","positive");
 return {success:true};
}
function deliverContract(id) {
 const c=db.prepare("SELECT * FROM company_contracts WHERE id=?").get(id);
 if(!c || c.status!=="active") return {error:"That contract is not active."};
 const stats=db.prepare("SELECT COUNT(*) AS n,COALESCE(AVG(rating),0) AS avg FROM conversations WHERE status='closed'").get();
 if(stats.n<3 || stats.avg<3.5) return {error:"Contract delivery requires at least 3 closed customer conversations and a 3.5/5 average rating."};
 db.prepare("UPDATE company_contracts SET status='completed' WHERE id=?").run(id);
 db.prepare("UPDATE game_state SET balance=balance+?,company_reputation=MIN(100,company_reputation+?),reputation=MIN(100,reputation+2) WHERE id=1").run(c.reward,c.reputation);
 event("Enterprise","Contract delivered: "+c.client,"The client accepted the pilot. Revenue of $"+c.reward+" has been received and company reputation increased.","positive");
 return {success:true,reward:c.reward};
}
function hireStaff(id) {
 const s=db.prepare("SELECT * FROM company_staff WHERE id=?").get(id);
 if(!s || s.hired) return {error:"This specialist is already on the team."};
 const g=db.prepare("SELECT balance FROM game_state WHERE id=1").get();
 if(g.balance<s.salary*2) return {error:"Hiring requires two pay periods of salary in reserve."};
 db.prepare("UPDATE game_state SET balance=balance-? WHERE id=1").run(s.salary*2);
 db.prepare("UPDATE company_staff SET hired=1,hired_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 event("People","New specialist hired: "+s.name,s.name+" joined as "+s.role+". Payroll reserve: $"+(s.salary*2)+".","positive");
 return {success:true};
}
function moraleEvent() {
 const s=db.prepare("SELECT * FROM company_staff WHERE hired=1 ORDER BY RANDOM() LIMIT 1").get();
 if(!s) return {error:"Hire a specialist before holding a team check-in."};
 const delta=s.morale<55?15:7;
 db.prepare("UPDATE company_staff SET morale=MIN(100,morale+?) WHERE id=?").run(delta,s.id);
 event("People","Team check-in completed",s.name+" appreciated the check-in. Morale increased by "+delta+" points.","positive");
 return {success:true};
}
function createIncident() {
 const templates=[
  ["Inference latency spike","Infrastructure","Response times are rising during peak traffic. Prioritize efficiency and avoid unnecessary load.","high"],
  ["Customer data review","Safety","A quality reviewer flagged a conversation for a privacy and data-handling review. Check recent interactions.","medium"],
  ["Enterprise onboarding delay","Enterprise","A pilot customer is waiting for onboarding materials. A delayed response could affect the contract.","medium"],
  ["Model evaluation regression","Research","A benchmark result fell below the previous release. R&D needs a review before the next deployment.","high"]
 ];
 const t=templates[Math.floor(Math.random()*templates.length)];
 const result=db.prepare("INSERT INTO company_incidents (title,department,description,severity) VALUES (?,?,?,?)").run(...t);
 event(t[1],"Incident opened: "+t[0],t[2],"warning");
 return {success:true,id:result.lastInsertRowid};
}
function resolveIncident(id) {
 const incident=db.prepare("SELECT * FROM company_incidents WHERE id=? AND status='open'").get(id);
 if(!incident) return {error:"That incident is already resolved or no longer exists."};
 db.prepare("UPDATE company_incidents SET status='resolved',resolved_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
 db.prepare("UPDATE game_state SET company_reputation=MIN(100,company_reputation+1) WHERE id=1").run();
 event(incident.department,"Incident resolved: "+incident.title,"The incident response has been closed. Company reputation improved slightly.","positive");
 return {success:true};
}
function marketUpdate() {
 const c=db.prepare("SELECT * FROM company_market ORDER BY RANDOM() LIMIT 1").get();
 const moves=["released a new model benchmark","cut prices on its entry tier","announced an enterprise partnership","expanded its research team","reported a service reliability issue"];
 const move=moves[Math.floor(Math.random()*moves.length)];
 db.prepare("UPDATE company_market SET last_move=? WHERE id=?").run(move,c.id);
 event("Market","Competitor update: "+c.name,c.name+" "+move+". Review your model capabilities and enterprise strategy.","neutral");
 return {success:true};
}
module.exports={dashboard,startProject,completeProject,acceptContract,deliverContract,hireStaff,moraleEvent,createIncident,resolveIncident,marketUpdate};
