window.refreshWorld = async function refreshWorld() {
 const w = await api("/api/world");
 const card = (title, body) => '<section class="company-card"><h2>'+title+'</h2>'+body+'</section>';
 const feed = w.events.map(e => '<article class="company-item"><strong>'+escapeHTML(e.title)+'</strong><p>'+escapeHTML(e.body)+'</p><small>'+escapeHTML(e.kind)+' · '+new Date(e.created_at+"Z").toLocaleString()+'</small></article>').join("") || '<p class="muted">The company is quiet. Suspiciously quiet.</p>';
 const chat = w.chat.map(m => '<article class="employee-post"><strong>'+escapeHTML(m.employee)+'</strong><p>'+escapeHTML(m.message)+'</p></article>').join("");
 const people = w.relationships.map(p => '<article class="company-item"><strong>'+escapeHTML(p.user_name)+'</strong><p>'+p.visits+' visit(s) · trust '+p.affinity+'/100 · loyalty '+(p.loyalty ?? p.affinity)+'/100</p><small>'+escapeHTML(p.life_stage || "Getting acquainted")+(p.referred_by?' · Referred by '+escapeHTML(p.referred_by):'')+' · Last seen '+new Date(p.last_seen+"Z").toLocaleString()+'</small></article>').join("") || '<p class="muted">No customer relationships yet.</p>';
 const hub = w.customerHub || { inbox: [], unread: 0, network: {customers:0,visits:0,loyalty:0,referrals:0} };
 const inbox = hub.inbox.map(m => '<article class="company-item customer-inbox-item"><div class="customer-inbox-meta"><strong>'+escapeHTML(m.subject)+'</strong><span class="customer-status '+escapeHTML(m.status)+'">'+escapeHTML(m.status)+'</span></div><p>'+escapeHTML(m.body)+'</p><small>'+escapeHTML(m.user_name)+' · '+escapeHTML(m.kind.replaceAll("_"," "))+' · '+new Date(m.created_at+"Z").toLocaleString()+'</small>'+(m.status==="unread"?'<div class="customer-inbox-actions"><button data-customer-reply="'+m.id+'">Reply</button><button class="secondary-action" data-customer-read="'+m.id+'">Mark read</button></div>':'')+'</article>').join("") || '<p class="muted">No customer messages yet. Keep helping people and they may come back with updates.</p>';
 const network = '<div class="customer-network-stats"><div><strong>'+hub.network.customers+'</strong><span>People</span></div><div><strong>'+hub.network.visits+'</strong><span>Visits</span></div><div><strong>'+hub.network.referrals+'</strong><span>Referrals</span></div><div><strong>'+Math.round(hub.network.loyalty||0)+'/100</strong><span>Avg. loyalty</span></div></div>';
 const achievements = w.achievements.map(a => '<article class="company-item '+(a.unlocked_at?'achievement-earned':'')+'"><strong>'+(a.unlocked_at?'✦ ':'◇ ')+escapeHTML(a.title)+'</strong><p>'+escapeHTML(a.description)+'</p><small>'+(a.unlocked_at?'Unlocked '+new Date(a.unlocked_at+"Z").toLocaleDateString():'Locked')+'</small></article>').join("");
 const office = w.office.map(o => '<article class="company-item"><strong>'+escapeHTML(o.name)+'</strong><p>'+escapeHTML(o.description)+'</p><small>'+money(o.price)+' · '+(o.owned?'Owned':'Available')+'</small>'+(o.owned?'':'<button data-office-buy="'+o.id+'">Purchase</button>')+'</article>').join("");
 const games = w.games.map(g => '<button data-minigame="'+g.game+'">Play '+escapeHTML(g.label)+'</button>').join(" ");
 const d = w.daily;
 const activeTheme = w.office.find(item=>item.owned && item.theme!=="decor");
 if(activeTheme) document.body.dataset.officeTheme=activeTheme.theme;
 $("worldDashboard").innerHTML =
  card("Daily challenge",'<article class="company-item"><strong>'+escapeHTML(d.title)+'</strong><p>'+escapeHTML(d.description)+'</p><small>Progress '+d.progress+'/'+d.target+' · Reward '+money(d.reward)+' · '+(d.claimed?'Completed':'In progress')+'</small></article>')+
  card("Company news",feed)+
  card("#general · employee chat",chat+'<button id="worldChatRefresh">Check team chat</button>')+
  card("Customer inbox · "+hub.unread+" unread",inbox)+
  card("Customer network",network)+
  card("Customer relationships & ongoing lives",people)+
  card("Achievements",achievements)+
  card("Office & customization",office)+
  card("Break room arcade",'<p class="muted">Take a quick challenge. Correct answers earn credits.</p>'+games)+
  '<section class="company-card"><h2>World controls</h2><button id="worldRefresh">Advance world</button></section>';
 $("worldDashboard").querySelectorAll("[data-minigame]").forEach(b => b.addEventListener("click",async()=>{
  try {
   const g=await api("/api/world/minigames/"+b.dataset.minigame+"/start",{method:"POST",body:"{}"});
   const answer=prompt(g.question+"\n\n"+g.choices.map((c,i)=>(i+1)+". "+c).join("\n")+"\n\nEnter the number of your answer:");
   if(answer===null)return;
   const result=await api("/api/world/minigames/"+g.id+"/answer",{method:"POST",body:JSON.stringify({choice:Number(answer)-1})});
   toast(result.correct?"Correct! Earned "+money(result.reward):"Not quite. Better luck next time.");
   await window.refreshWorld(); await refreshState();
  } catch(e){toast(e.message);}
 }));
 $("worldDashboard").querySelectorAll("[data-customer-reply]").forEach(b => b.addEventListener("click",async()=>{
  b.disabled=true;
  try {
   const conversation=await api("/api/customer-inbox/"+encodeURIComponent(b.dataset.customerReply)+"/reply",{method:"POST",body:"{}"});
   renderConversation(conversation);
   showView("chat");
   await refreshState(); await refreshHistory(); await window.refreshWorld();
   toast("Customer conversation opened.");
  } catch(e){b.disabled=false;toast(e.message);}
 }));
 $("worldDashboard").querySelectorAll("[data-customer-read]").forEach(b => b.addEventListener("click",async()=>{
  try{await api("/api/customer-inbox/"+encodeURIComponent(b.dataset.customerRead)+"/read",{method:"POST",body:"{}"});await window.refreshWorld();}catch(e){toast(e.message);}
 }));
 $("worldDashboard").querySelectorAll("[data-office-buy]").forEach(b => b.addEventListener("click",async()=>{
  try{await api("/api/world/office/"+b.dataset.officeBuy+"/buy",{method:"POST",body:"{}"});await window.refreshWorld();await refreshState();toast("Office upgraded.");}catch(e){toast(e.message);}
 }));
 $("worldRefresh").addEventListener("click",async()=>{await api("/api/world/events",{method:"POST",body:"{}"});await window.refreshWorld();toast("The world moved forward.");});
 $("worldChatRefresh").addEventListener("click",async()=>{await api("/api/world/chat",{method:"POST",body:"{}"});await window.refreshWorld();});
};
