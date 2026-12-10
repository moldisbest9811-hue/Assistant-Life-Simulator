const $ = (id) => document.getElementById(id);
let activeConversation = null;
let gameState = null;
let toastTimer;

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function money(value) { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value || 0); }
function showView(view) {
  ["chat", "upgrades", "career", "management", "company", "world"].forEach(name => $(name + "View").classList.toggle("hidden", name !== view));
  document.querySelectorAll(".primary-nav .nav-item").forEach(el => el.classList.toggle("active", el.dataset.view === view));
  $("viewTitle").innerHTML = (view === "chat" ? (activeConversation?.user_name || "New chat") : view === "upgrades" ? "Model upgrades" : view === "management" ? "Management inbox" : view === "company" ? "Company headquarters" : view === "world" ? "Living world" : "Career overview") + ' <span class="chevron">⌄</span>';
}
async function refreshState() {
  gameState = await api("/api/state");
  $("balance").textContent = money(gameState.balance);
  $("reputation").textContent = "★ " + Math.round(gameState.reputation);
  $("modelLabel").textContent = gameState.model_name;
  $("modelHint").innerHTML = "◉ <span>" + escapeHTML(gameState.model_name) + "</span>";
  renderUpgrades(); renderCareer();
}
async function refreshHistory() {
  const items = await api("/api/conversations");
  $("history").innerHTML = items.length ? items.map(item => `<button class="history-item ${activeConversation?.id === item.id ? "active" : ""}" data-id="${item.id}" title="${escapeHTML(item.user_name)}">${escapeHTML(item.user_name)}</button>`).join("") : '<div class="muted small">Your conversations will appear here.</div>';
  $("history").querySelectorAll("[data-id]").forEach(button => button.addEventListener("click", () => { loadConversation(button.dataset.id); $("sidebar").classList.remove("mobile-open"); }));
}
function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c])); }
function renderMessages(messages) {
  $("messages").innerHTML = messages.map((m, index) => {
    const role = m.role === "assistant" ? "assistant" : "user";
    const actions = role === "user" ? '<div class="message-actions"><button class="message-action" title="Copy message" data-copy="' + index + '">▢</button><button class="message-action" title="Good response">♧</button><button class="message-action" title="More options">···</button></div>' : "";
    return `<div class="message ${role}"><div class="bubble">${escapeHTML(m.content)}</div>${actions}</div>`;
  }).join("");
  $("messages").querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", () => {
    const message = messages[Number(button.dataset.copy)];
    navigator.clipboard?.writeText(message.content).then(() => toast("Message copied."));
  }));
  $("messages").scrollTop = $("messages").scrollHeight;
}
function renderAttachments(items) {
  const area = $("attachmentList");
  if (!area) return;
  area.innerHTML = items.length ? items.map(file => {
    const size = file.size_bytes < 1024 * 1024 ? Math.max(1, Math.round(file.size_bytes / 1024)) + " KB" : (file.size_bytes / (1024 * 1024)).toFixed(1) + " MB";
    return `<a class="attachment-chip" href="/api/attachments/${encodeURIComponent(file.id)}/download" title="Download ${escapeHTML(file.original_name)}">📎 ${escapeHTML(file.original_name)} <small>${size}</small></a>`;
  }).join("") : "";
}
async function uploadAttachment(file) {
  if (!activeConversation || activeConversation.status !== "open") return;
  if (file.size > 8 * 1024 * 1024) { toast("Files must be smaller than 8 MB."); return; }
  const conversationId = activeConversation.id;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      await api("/api/conversations/" + conversationId + "/attachments", {
        method: "POST",
        body: JSON.stringify({ name: file.name, mimeType: file.type, data: reader.result })
      });
      if (activeConversation?.id === conversationId) {
        const updated = await api("/api/conversations/" + conversationId);
        renderConversation(updated);
        toast("File uploaded to this conversation.");
      }
    } catch (error) { toast(error.message); }
  };
  reader.onerror = () => toast("Couldn't read that file.");
  reader.readAsDataURL(file);
}
function renderConversation(conversation) {
  activeConversation = conversation;
  $("welcome").classList.add("hidden"); $("conversation").classList.remove("hidden");
  const profile = conversation.profile || {};
  $("viewTitle").innerHTML = escapeHTML(conversation.user_name) + ' <span class="chevron">⌄</span>';
  $("modelHint").innerHTML = "◉ <span>" + escapeHTML(gameState?.model_name || "Assistant") + "</span>";
  renderMessages(conversation.messages);
  renderAttachments(conversation.attachments || []);
  $("messageInput").disabled = conversation.status !== "open";
  $("composer").querySelector('button[type="submit"]').disabled = conversation.status !== "open";
  $("messageInput").placeholder = conversation.status === "open" ? "Message your user..." : "This conversation has ended";
}
async function loadConversation(id) { try { renderConversation(await api("/api/conversations/" + id)); showView("chat"); await refreshHistory(); } catch (e) { toast(e.message); } }
async function newConversation() {
  const start = $("startButton");
  const newChat = $("newChat");
  const oldLabel = start.textContent;
  start.disabled = true;
  newChat.disabled = true;
  start.textContent = "Finding someone...";
  toast("Finding a new person to talk to…");
  try {
    const conversation = await api("/api/users/new", { method: "POST", body: "{}" });
    renderConversation(conversation);
    showView("chat");
    await refreshState();
    await refreshHistory();
  } catch (e) {
    console.error("Could not create conversation:", e);
    toast("Couldn't create a conversation: " + e.message);
  } finally {
    start.disabled = false;
    start.textContent = oldLabel;
    newChat.disabled = false;
  }
}
function renderUpgrades() {
  $("upgradeGrid").innerHTML = gameState.upgradeCatalog.map(item => {
    const owned = gameState.upgrades.includes(item.id);
    const locked = gameState.model_level < item.requirement;
    return `<article class="upgrade-card"><span class="eyebrow">CAPABILITY</span><h3>${escapeHTML(item.name)}</h3><p>${escapeHTML(item.description)}</p><div class="upgrade-price">${money(item.price)}</div><button data-buy="${item.id}" ${owned || locked || gameState.balance < item.price ? "disabled" : ""}>${owned ? "Owned" : locked ? "Requires model level " + item.requirement : gameState.balance < item.price ? "Not enough credits" : "Purchase upgrade"}</button></article>`;
  }).join("");
  $("upgradeGrid").querySelectorAll("[data-buy]").forEach(button => button.addEventListener("click", async () => {
    try { await api("/api/upgrades/" + button.dataset.buy + "/buy", { method: "POST", body: "{}" }); await refreshState(); toast("Upgrade acquired."); }
    catch (e) { toast(e.message); }
  }));
}
async function refreshCompany() {
 const c=await api("/api/company");
 const root=$("companyDashboard");
 const card=(title,items,kind)=>'<section class="company-card"><h2>'+title+'</h2>'+items.map(x=>'<article class="company-item"><strong>'+escapeHTML(x.title)+'</strong><p>'+escapeHTML(x.body)+'</p><small>'+escapeHTML(x.meta||"")+'</small>'+(x.action?'<button data-company-action="'+x.action+'" data-id="'+x.id+'">'+escapeHTML(x.button||"Open")+'</button>':"")+'</article>').join("")+'</section>';
 const finance=card("Financial overview",[{title:money(c.finance.balance)+" available",body:"Operating costs: "+money(c.finance.operatingCosts)+" · Enterprise revenue: "+money(c.finance.contractRevenue),meta:"Company reputation "+Math.round(c.finance.companyReputation)+"/100"}]);
 const projects=card("Research & development",c.projects.map(p=>({id:p.id,title:p.name,body:p.description,meta:"Cost "+money(p.cost)+" · "+p.research_points+" research points · "+p.status,action:p.status==="available"?"project-start":p.status==="in_progress"?"project-complete":null,button:p.status==="available"?"Fund project":"Complete project"})),"");
 const contracts=card("Enterprise contracts",c.contracts.map(p=>({id:p.id,title:p.client+" · "+p.tier,body:p.description,meta:"Reward "+money(p.reward)+" · model level "+p.requirement+" · "+p.status,action:p.status==="available"?"contract-accept":p.status==="active"?"contract-deliver":null,button:p.status==="available"?"Accept contract":"Deliver contract"})));
 const staff=card("Employee directory",c.staff.map(p=>({id:p.id,title:p.name+" · "+p.role,body:p.specialty,meta:"Salary reserve "+money(p.salary*2)+" · morale "+p.morale+"/100 · "+(p.hired?"On team":"Available"),action:p.hired?null:"staff-hire",button:"Hire specialist"})));
 const incidents=card("Incident command",c.incidents.map(p=>({id:p.id,title:p.title+" · "+p.severity,body:p.description,meta:p.department+" · "+p.status,action:p.status==="open"?"incident-resolve":null,button:"Resolve incident"})));
 const events=card("Company news & market",c.events.map(p=>({title:p.headline,body:p.body,meta:p.category+" · "+p.created_at})));
 const market=card("Competitor intelligence",c.market.map(p=>({title:p.name+" · "+p.specialty,body:p.last_move,meta:"Market share "+p.market_share+"% · reputation "+p.reputation})));
 root.innerHTML=finance+projects+contracts+staff+incidents+events+market+'<section class="company-card"><h2>Operations controls</h2><button data-company-action="incident-new">Generate incident</button> <button data-company-action="market-update">Refresh market intelligence</button> <button data-company-action="team-checkin">Hold team check-in</button></section>';
 root.querySelectorAll("[data-company-action]").forEach(b=>b.addEventListener("click",async()=>{
  const act=b.dataset.companyAction,id=encodeURIComponent(b.dataset.id||"");
  const routes={"project-start":"/api/company/projects/"+id+"/start","project-complete":"/api/company/projects/"+id+"/complete","contract-accept":"/api/company/contracts/"+id+"/accept","contract-deliver":"/api/company/contracts/"+id+"/deliver","staff-hire":"/api/company/staff/"+id+"/hire","incident-resolve":"/api/company/incidents/"+id+"/resolve","incident-new":"/api/company/incidents/random","market-update":"/api/company/market/update","team-checkin":"/api/company/team-checkin"};
  try{await api(routes[act],{method:"POST",body:"{}"});await refreshCompany();await refreshState();await refreshInbox();toast("Company systems updated.");}catch(e){toast(e.message);}
 }));
}
function renderCareer() {
  const s = gameState.stats, career = gameState.career || {};
  const stats = [
    ["Credits", money(gameState.balance)], ["Reputation", Math.round(gameState.reputation) + "/100"],
    ["Trust", Math.round(gameState.trust) + "/100"], ["Conversations", gameState.total_conversations],
    ["Messages", gameState.total_messages], ["Average review", s.average_rating ? Number(s.average_rating).toFixed(1) + " / 5" : "—"],
    ["Employee rank", career.rank || "Probationary Assistant"], ["Quality score", Math.round(career.quality_score || 50) + "/100"],
    ["Warnings", career.warnings || 0], ["Completed shifts", career.total_shifts || 0],
    ["Lifetime earnings", money(career.total_earnings)], ["Operating costs", money(gameState.operating_costs)]
  ];
  $("careerStats").innerHTML = stats.map(([label, value]) => `<div class="stat-card"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`).join("");
  const active = gameState.activeShift;
  $("shiftStatus").textContent = active ? `Active: ${active.shift_type} shift · started ${new Date(active.started_at + "Z").toLocaleString()}` : "No active shift. Start one to earn a salary and performance bonus.";
  document.querySelectorAll("[data-shift]").forEach(button => button.disabled = Boolean(active));
  $("endShift").disabled = !active;
}
async function refreshInbox() {
  const items = await api("/api/management");
  $("inboxList").innerHTML = items.length ? items.map(m => `<article class="inbox-card ${escapeHTML(m.tone)} ${m.read ? "" : "unread"}"><div class="inbox-meta"><strong>${escapeHTML(m.sender)}</strong><span>${escapeHTML(m.department)}</span><time>${new Date(m.created_at + "Z").toLocaleString()}</time></div><h3>${escapeHTML(m.subject)}</h3><p>${escapeHTML(m.body)}</p>${m.read ? "" : `<button data-read="${m.id}">Mark as read</button>`}</article>`).join("") : '<p class="muted">No management messages yet. Complete a shift or request an update.</p>';
  $("inboxList").querySelectorAll("[data-read]").forEach(button => button.addEventListener("click", async () => {
    await api("/api/management/" + button.dataset.read + "/read", { method: "POST", body: "{}" });
    await refreshInbox();
  }));
}
async function sendMessage(event) {
  event.preventDefault();
  if (!activeConversation || activeConversation.status !== "open") return;
  const conversationId = activeConversation.id;
  const input = $("messageInput"); const content = input.value.trim(); if (!content) return;
  input.value = ""; input.style.height = "auto";
  const button = $("composer").querySelector('button[type="submit"]');
  const originalDisabled = button.disabled;
  button.disabled = true;
  input.disabled = true;
  const typing = document.createElement("div");
  typing.className = "message user typing-message";
  typing.innerHTML = '<div class="typing-bubble" aria-label="User is typing"><i></i><i></i><i></i></div>';
  $("messages").appendChild(typing);
  $("messages").scrollTop = $("messages").scrollHeight;
  try {
    const result = await api("/api/conversations/" + conversationId + "/messages", { method: "POST", body: JSON.stringify({ content }) });
    if (activeConversation?.id === conversationId) {
      typing.remove();
      renderConversation(result.conversation);
      if (result.shouldEnd) await finishConversation(result.endReason || "The user has ended the conversation.");
    }
    await refreshState(); await refreshHistory();
  } catch (e) {
    typing.remove();
    toast(e.message);
    if (activeConversation?.id === conversationId) input.value = content;
  } finally {
    if (activeConversation?.id === conversationId) {
      button.disabled = activeConversation.status !== "open";
      input.disabled = activeConversation.status !== "open";
      input.focus();
    } else {
      button.disabled = originalDisabled;
    }
  }
}
async function finishConversation(reason) {
  const rating = Math.max(1, Math.min(5, Math.round(3 + (gameState.reputation - 50) / 30)));
  const review = reason || "Thanks for the conversation.";
  const result = await api("/api/conversations/" + activeConversation.id + "/close", { method: "POST", body: JSON.stringify({ rating, review }) });
  toast(`Conversation ended · ${rating}/5 · Earned ${money(result.reward - result.refund)}`);
  renderConversation(await api("/api/conversations/" + activeConversation.id));
}

function renderCommsMessages(target, messages) {
  target.innerHTML = messages.map(m => '<article class="comms-message '+(m.role==="you"?"comms-self":"")+'"><div class="comms-message-meta"><strong>'+escapeHTML(m.sender)+'</strong><span>'+escapeHTML(m.role==="you"?"YOU":m.role)+'</span></div><p>'+escapeHTML(m.content)+'</p></article>').join("");
  target.scrollTop = target.scrollHeight;
}
async function refreshComms(channel) {
  const data = await api("/api/comms/"+channel);
  renderCommsMessages($(channel==="ai_group"?"aiGroupMessages":"hqMessages"),data.messages);
}
async function sendComms(channel,event) {
  event.preventDefault();
  const input=$(channel==="ai_group"?"aiGroupInput":"hqInput");
  const button=input.parentElement.querySelector("button");
  const content=input.value.trim();
  if(!content)return;
  input.disabled=true;button.disabled=true;
  try {
    const data=await api("/api/comms/"+channel,{method:"POST",body:JSON.stringify({content})});
    renderCommsMessages($(channel==="ai_group"?"aiGroupMessages":"hqMessages"),data.messages);
    input.value="";
  } catch(error) { toast(error.message); }
  finally { input.disabled=false;button.disabled=false;input.focus(); }
}
$("commsToggle").addEventListener("click",async()=>{
  const body=$("commsDockBody"),open=body.classList.contains("hidden");
  body.classList.toggle("hidden",!open);
  $("commsDock").classList.toggle("expanded",open);
  $("commsToggle").textContent=open?"− Minimize":"＋ Open channels";
  $("commsToggle").setAttribute("aria-expanded",String(open));
  if(open) try { await Promise.all([refreshComms("ai_group"),refreshComms("openai_hq")]); } catch(e) { toast("Internal channels are temporarily unavailable."); }
});
$("aiGroupForm").addEventListener("submit",event=>sendComms("ai_group",event));
$("hqForm").addEventListener("submit",event=>sendComms("openai_hq",event));

$("startButton").addEventListener("click", newConversation);
$("newChat").addEventListener("click", newConversation);
$("composer").addEventListener("submit", sendMessage);
$("messageInput").addEventListener("input", e => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px"; });
document.querySelectorAll(".primary-nav .nav-item").forEach(button => button.addEventListener("click", () => { showView(button.dataset.view); if (button.dataset.view === "management") refreshInbox(); if (button.dataset.view === "company") refreshCompany(); if (button.dataset.view === "world") window.refreshWorld?.(); }));
$("collapseSidebar").addEventListener("click", () => $("sidebar").classList.toggle("collapsed"));
$("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("mobile-open"));
$("searchButton").addEventListener("click", () => { const term = prompt("Search your conversations:"); if (!term) return; const match = [...$("history").querySelectorAll(".history-item")].find(item => item.textContent.toLowerCase().includes(term.toLowerCase())); if (match) match.click(); else toast("No matching conversation found."); });
$("attachButton").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", event => { const file = event.target.files?.[0]; if (file) uploadAttachment(file); event.target.value = ""; });
document.querySelectorAll("[data-shift]").forEach(button => button.addEventListener("click", async () => {
  try { await api("/api/shifts/start", {method:"POST",body:JSON.stringify({type:button.dataset.shift})}); await refreshState(); await refreshInbox(); toast(button.dataset.shift + " shift started."); }
  catch (e) { toast(e.message); }
}));
$("endShift").addEventListener("click", async () => {
  try { const result = await api("/api/shifts/end", {method:"POST",body:"{}"}); await refreshState(); await refreshInbox(); toast(`Shift complete · Salary ${money(result.salary)} · Bonus ${money(result.bonus)}`); }
  catch (e) { toast(e.message); }
});
$("refreshInbox").addEventListener("click", refreshInbox);
$("simulateEvent").addEventListener("click", async () => { try { await api("/api/management/simulate-event", {method:"POST",body:"{}"}); await refreshInbox(); toast("Management sent an update."); } catch(e) { toast(e.message); } });
$("topMenu").addEventListener("click", () => { showView("management"); refreshInbox(); });
$("resetGameButton").addEventListener("click", async () => {
  const confirmation = prompt("This permanently resets ALL game progress: credits, conversations, career, upgrades, company projects, contracts, employees, relationships, achievements, office purchases, events and challenges. Your API key and game code will NOT be changed.\n\nType RESET to continue:");
  if (confirmation !== "RESET") return;
  const button = $("resetGameButton");
  button.disabled = true;
  try {
    await api("/api/reset", { method: "POST", body: JSON.stringify({ confirmation }) });
    activeConversation = null;
    $("conversation").classList.add("hidden");
    $("welcome").classList.remove("hidden");
    $("messageInput").value = "";
    showView("chat");
    await refreshState();
    await refreshHistory();
    toast("Fresh save created. Your game progress has been reset.");
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
  }
});

window.addEventListener("error", event => {
  console.error("Interface error:", event.error || event.message);
  toast("Interface error. Open the browser console for details.");
});
window.addEventListener("unhandledrejection", event => {
  console.error("Background request failed:", event.reason);
  toast("A request failed. Check that the game server is running.");
});
(async function init() {
  try {
    await api("/api/health");
    await refreshState();
    await refreshHistory();
  } catch (e) {
    console.error("Game startup failed:", e);
    toast("Can't reach the game server. Start it with npm start.");
  }
})();