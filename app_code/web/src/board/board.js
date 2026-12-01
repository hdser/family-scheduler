// The family board (from board/index.src.html), run by the app for one household.
// `claude` answers the board's runtime questions (see ../runtime/shim.js); `HOUSE` is the
// household: its name, people ({id, kind: "kid"|"adult", name, initial, order, slot}) and settings.
// Styles: board.css, expanded per person by board-css.js.

export function startBoard(claude, HOUSE) {
"use strict";
/* the select arrow is built at runtime as a blob: URL; claude.ai refuses to share pages that carry encoded data: URLs */
try{var SA='<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#889" stroke-width="2.5" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>';document.documentElement.style.setProperty("--sel-arrow",'url("'+URL.createObjectURL(new Blob([SA],{type:"image/svg+xml"}))+'")')}catch(e){}
/* ---------- constants ---------- */
/* ---------- the household (people, settings) ---------- */
var PEOPLE_ALL=(HOUSE.people||[]).slice().sort(function(a,b){return (a.order||0)-(b.order||0)});
var KIDL=PEOPLE_ALL.filter(function(p){return p.kind==="kid"}).map(function(p,i){return Object.assign({},p,{slot:p.slot||i+1,initial:p.initial||String(p.name||"?").charAt(0).toUpperCase()})});
var ADL=PEOPLE_ALL.filter(function(p){return p.kind==="adult"}).map(function(p,i){return Object.assign({},p,{slot:p.slot||i+1})});
var KID_IDS=KIDL.map(function(k){return k.id}),ADULT_IDS=ADL.map(function(a){return a.id});
var KIDBY={};KIDL.forEach(function(k){KIDBY[k.id]=k});
var FIRSTKID=KID_IDS[0]||"both",FIRSTP=KID_IDS[0]||ADULT_IDS[0]||"";
var LEAGUE=HOUSE.league||{},LEAGUE_RE=LEAGUE.teamMatch?new RegExp(LEAGUE.teamMatch,"i"):/$^/;
var EXAMPLE_PARTY=(HOUSE.examples&&HOUSE.examples.party)||"Maja's birthday party";
/* "now" in the household's time zone. Board times are the household's wall clock, read as
   the phone's local time (parseLocal), so "now" must be the household's wall clock too,
   even when the phone is set to another zone. */
var HTZ=HOUSE.timezone||"Europe/Stockholm",HFMT=null;
try{HFMT=new Intl.DateTimeFormat("en-CA",{timeZone:HTZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"})}catch(e){HFMT=null}
function NOW(){var d=new Date();if(!HFMT)return d;var p={};HFMT.formatToParts(d).forEach(function(x){p[x.type]=x.value});return new Date(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second,d.getMilliseconds())}
function isKid(p){return KID_IDS.indexOf(p)>=0}
function isAdult(p){return ADULT_IDS.indexOf(p)>=0}
function laneHeads(){return KIDL.map(function(k){return '<span class="ln'+k.slot+'">'+esc(k.name)+'</span>'}).join("")}
function kidNamesLine(){var n=KIDL.map(function(k){return k.name});return n.length>1?n.slice(0,-1).join(", ")+" & "+n[n.length-1]:(n[0]||HOUSE.name||"")}
/* what Claude is told about the family when reading a message, unless the household wrote its own */
function defaultFillContext(){
  var kids=KIDL.map(function(k){
    var cl=S.clubs.filter(function(c){return (c.kids||[]).indexOf(k.id)>=0}).map(function(c){return [c.sport,c.name&&("at "+c.name+(c.team?" "+c.team:""))].filter(Boolean).join(" ")});
    return k.name+(cl.length?" ("+cl.join(", ")+")":"");
  });
  return kids.length?"The kids: "+kids.join(", ").replace(/, ([^,]*)$/," and $1")+".":"";
}
var KIDS={};KIDL.forEach(function(k){KIDS[k.id]={name:k.name}});KIDS.both={name:"Both"};
var KINDS={match:"Match",tournament:"Tournament",training:"Training",team:"Team activity",meet:"Swim meet",camp:"Camp",fan:"Fan event",social:"Party / social",change:"Schedule change",other:"Other"};
var DUR={match:90,tournament:300,training:90,team:120,meet:150,fan:150,social:120,change:90,other:90};
var ICON={
  overview:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  agenda:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
  week:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/></svg>',
  todos:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/></svg>',
  clubs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z"/></svg>',
  plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  warn:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
  dl:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  left:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
  info:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  chev:'<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="m6 9 6 6 6-6"/></svg>',
  clip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21 11-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>',
  file:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  spark:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
  edit:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/></svg>',
  sun:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>',
  auto:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor"/></svg>',
  school:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-5 9 5-9 5-9-5Z"/><path d="M7 11.5V16c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5"/></svg>',
  search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  right:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  user:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>'
};
var VIEWS=[["overview","Today"],["cal","Sports & events"],["timetable","School & work"],["todos","To-dos"]];
var NAV_ICON={overview:"agenda",cal:"calendar",week:"week",calendar:"calendar",timetable:"school",todos:"todos",clubs:"clubs"};
var UI_VIEWS=["overview","cal","timetable","todos","clubs","agenda"];
function isPhone(){try{return window.matchMedia("(max-width:860px)").matches}catch(e){return false}}

/* ---------- state ---------- */
var S={events:[],todos:[],routine:[],clubs:[],timetable:[],breaks:[],sync:null,loaded:{},db:null,dbState:"loading",canWrite:true,downloads:null,sample:null,sampleImg:null,assets:null};
var FORWARD=HOUSE.forwardAddress||"";
var PEND=[];
var UI={feedDays:7,view:"overview",kid:"all",month:null,selDay:null,weekStart:null,club:"all",kind:"all",showPast:false,showHidden:false,ttPerson:FIRSTP,layers:false,calView:null,cancelAsk:null,showOptional:true,todoFilter:"open",tent:"all",theme:"auto"};
try{var saved=JSON.parse(localStorage.getItem("teamsheet-ui")||"{}");if(saved.kid)UI.kid=saved.kid;if(saved.tent)UI.tent=saved.tent;if(saved.theme)UI.theme=saved.theme;if(saved.ttPerson)UI.ttPerson=saved.ttPerson;if(saved.layers)UI.layers=true;if(saved.calView)UI.calView=saved.calView;}catch(e){}
function saveUI(){try{localStorage.setItem("teamsheet-ui",JSON.stringify({kid:UI.kid,tent:UI.tent,theme:UI.theme,ttPerson:UI.ttPerson,layers:UI.layers,calView:UI.calView}))}catch(e){}}
function applyTheme(){var r=document.documentElement;if(UI.theme==="light"||UI.theme==="dark")r.setAttribute("data-mode",UI.theme);else r.removeAttribute("data-mode")}
applyTheme();
/* the account and settings button (appearance, household, people, invitations); the app opens the sheet */
function acctAvatar(){var a=HOUSE.account||{};return '<span class="acct-av" aria-hidden="true">'+(a.initial?esc(a.initial):ICON.user)+'</span>'}
function acctBtn(){return HOUSE.onAccount?'<button class="acct theme-m" data-act="account" aria-label="Account and settings">'+acctAvatar()+'</button>':''}
function themeSeg(extra){
  return '<div class="seg theme'+(extra?' '+extra:'')+'" role="group" aria-label="Appearance">'+[["auto","Match device","auto"],["light","Light","sun"],["dark","Dark","moon"]].map(function(o){
    return '<button data-theme-set="'+o[0]+'" aria-pressed="'+(UI.theme===o[0])+'" aria-label="'+o[1]+'" title="'+o[1]+'">'+ICON[o[2]]+'</button>';
  }).join("")+'</div>';
}
var hash=(location.hash||"").replace("#","");
if(hash==="week"){UI.view="cal";UI.calView="week"}else if(hash==="calendar"){UI.view="cal";UI.calView="month"}else if(UI_VIEWS.indexOf(hash)>=0) UI.view=hash; else UI.view=isPhone()?"overview":"cal";
if(!UI.calView)UI.calView=isPhone()?"day":"week";

/* ---------- utils ---------- */
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function parseLocal(s){if(!s)return null;var m=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);if(!m)return null;return new Date(+m[1],+m[2]-1,+m[3],m[4]?+m[4]:0,m[5]?+m[5]:0)}
function hasTime(s){return /T\d{2}:\d{2}/.test(s||"")}
function sod(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate())}
function addDays(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n,d.getHours(),d.getMinutes())}
function ymd(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function isoDow(d){return (d.getDay()+6)%7+1}
function monday(d){return addDays(sod(d),1-isoDow(d))}
function isoWeek(d){var t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));var day=t.getUTCDay()||7;t.setUTCDate(t.getUTCDate()+4-day);var y=new Date(Date.UTC(t.getUTCFullYear(),0,1));return Math.ceil(((t-y)/864e5+1)/7)}
function hm(d){return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")}
var fDay=new Intl.DateTimeFormat("en-GB",{weekday:"short",day:"numeric",month:"short"});
var fLong=new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long"});
var fMonth=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric"});
var fW=new Intl.DateTimeFormat("en-GB",{weekday:"short"});
var fM=new Intl.DateTimeFormat("en-GB",{month:"short"});
function sameDay(a,b){return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate()}
function rel(d){var now=NOW();var days=Math.round((sod(d)-sod(now))/864e5);if(days===0)return "today";if(days===1)return "tomorrow";if(days===-1)return "yesterday";if(days>1&&days<7)return "in "+days+" days";if(days<0)return Math.abs(days)+" days ago";return fDay.format(d)}
function agoText(iso){var d=new Date(iso);if(isNaN(d))return "";var m=Math.round((Date.now()-d)/6e4);if(m<1)return "just now";if(m<60)return m+" min ago";var h=Math.round(m/60);if(h<24)return h+" h ago";return Math.round(h/24)+" d ago"}
function kidChip(k){var K=KIDS[k]||KIDS.both;return '<span class="kid k-'+esc(k in KIDS?k:"both")+'">'+esc(K.name)+'</span>'}
function clubName(id){var c=S.clubs.find(function(c){return c.id===id});return c?(c.short||c.name):(id||"")}
function matchKid(k){return UI.kid==="all"||k===UI.kid||k==="both"}

/* ---------- derived data ---------- */
function norm(e){
  var st=parseLocal(e.start); if(!st) return null;
  var timed=hasTime(e.start), en=parseLocal(e.end);
  if(en){ if(!hasTime(e.end)) en=addDays(sod(en),1); }
  else if(timed) en=new Date(st.getTime()+((e.durationMin||DUR[e.kind]||90)*6e4));
  else en=addDays(sod(st),1);
  var o=Object.assign({},e); o._s=st; o._e=en; o._timed=timed; return o;
}
/* events a parent removed from the board (hidden:true) are left out everywhere unless asked for */
function allEvents(incl){return S.events.filter(function(e){return incl||!e.hidden}).map(norm).filter(Boolean).sort(function(a,b){return a._s-b._s})}
function visibleEvents(incl){return allEvents(incl).filter(function(e){return matchKid(e.kid)})}
function computeClashes(evs){
  var list=evs.filter(function(e){return committed(e)&&e.status!=="cancelled"&&e.kid!=="both"&&e._timed&&e.kind!=="change"});
  var pairs=[],ids={};
  for(var i=0;i<list.length;i++)for(var j=i+1;j<list.length;j++){
    var a=list[i],b=list[j];
    if(a.kid===b.kid&&a._s<b._e&&b._s<a._e){pairs.push([a,b]);ids[a.id]=1;ids[b.id]=1}
  }
  return {pairs:pairs,ids:ids};
}
/* an event counts as a commitment when it isn't optional, or when you've said you're going; "not going" always drops it */
function committed(e){return e.status!=="tentative"&&e.attend!=="not"&&(!e.optional||e.attend==="going")}
/* possible (unconfirmed) match days: filtered by the handball select */
function tentFilter(e){if(e.status!=="tentative")return true;if(UI.tent==="none")return false;return UI.tent==="all"||e.team===UI.tent}
function tentSelect(){
  var teams=[];S.events.forEach(function(e){if(e.status==="tentative"&&e.team&&teams.indexOf(e.team)<0)teams.push(e.team)});
  if(!teams.length)return "";teams.sort();
  return '<select id="f-tent" aria-label="Possible handball matches"><option value="all"'+(UI.tent==="all"?' selected':'')+'>Possible matches: all</option>'+teams.map(function(t){return '<option value="'+esc(t)+'"'+(UI.tent===t?' selected':'')+'>Possible: '+esc(t)+' only</option>'}).join("")+'<option value="none"'+(UI.tent==="none"?' selected':'')+'>Hide possible matches</option></select>';
}
var ATTEND={going:"Going",maybe:"Maybe",not:"Not going"};
function attendMark(a){return a==='going'?'✓ ':a==='maybe'?'? ':''}
function attendTag(e){return e.attend?'<span class="tag '+(e.attend==="going"?"go":e.attend==="maybe"?"maybe":"")+'">'+ATTEND[e.attend]+'</span>':''}
function occursOn(e,day){var ds=sod(day),de=addDays(ds,1);return e._s<de&&e._e>ds}
function routineFor(day){
  var dow=isoDow(day);
  var marks=allEvents().filter(function(e){return (e.cancelsRoutine||e.overrideRoutine)&&sameDay(e._s,day)});
  var all=S.routine.filter(function(r){return r.day===dow}).map(function(r){
    var o=Object.assign({},r);
    o._s=r.start?parseLocal(ymd(day)+"T"+r.start):null;
    o._e=r.end?parseLocal(ymd(day)+"T"+r.end):(o._s?new Date(o._s.getTime()+90*6e4):null);
    var c=marks.find(function(e){return e.cancelsRoutine===r.id});
    o._cancelled=!!c; o._cancelNote=c?c.title:""; o._cancelId=c?c.id:null; o._why=c?(c.cancelReason||""):"";
    var ov=marks.find(function(e){return e.overrideRoutine===r.id});
    o._overrideId=ov?ov.id:null;
    return o;
  });
  /* sessions of the same kid that overlap in time, whatever is cancelled: these get a default preference */
  all.forEach(function(a){a._partners=all.filter(function(b){return a!==b&&a.kid===b.kid&&a.kid!=="both"&&a._s&&b._s&&a._s<b._e&&b._s<a._e})});
  /* default preference: a session with yieldsTo is skipped when the other one is on, unless switched for that day */
  all.forEach(function(o){
    if(o._cancelled)return;
    var sw=all.find(function(x){return x.yieldsTo===o.id&&x._overrideId&&!x._cancelled});
    if(sw){o._cancelled=true;o._skipped=true;o._switchedBy=sw.id;o._switchId=sw._overrideId;o._why="Going to "+(sw.label||"the other session")+" instead";return}
    if(o.yieldsTo&&!o._overrideId){var w=all.find(function(x){return x.id===o.yieldsTo});if(w&&!w._cancelled){o._cancelled=true;o._skipped=true;o._yielded=w.id;o._why=(w.label||"The other session")+" takes priority"}}
  });
  var out=all.filter(function(r){return matchKid(r.kid)});
  out.forEach(function(a){out.forEach(function(b){if(a!==b&&a.kid===b.kid&&a.kid!=="both"&&a._s&&b._s&&!a._cancelled&&!b._cancelled&&a._s<b._e&&b._s<a._e)a._overlap=true})});
  return out.sort(function(a,b){return (a._s?a._s.getTime():9e15)-(b._s?b._s.getTime():9e15)});
}
function openTodos(){return S.todos.filter(function(t){return !t.done&&matchKid(t.kid||"both")})}
function todoDue(t){return parseLocal(t.due)}

/* ---------- rendering ---------- */
var main=document.getElementById("main");
function renderNav(){
  var hot=openTodos().filter(function(t){return t.priority==="high"}).length;
  var html=VIEWS.map(function(v){
    var cur=UI.view===v[0]?' aria-current="page"':"";
    var cnt=(v[0]==="todos"&&hot)?'<span class="count">'+hot+'</span>':"";
    var lab=v[1];if(v[0]==="cal")lab='<span class="lg">Sports &amp; events</span><span class="sm">Sports</span>';else if(v[0]==="timetable")lab='<span class="lg">School &amp; work</span><span class="sm">School/work</span>';else lab=esc(lab);
    return '<button data-nav="'+v[0]+'"'+cur+'>'+ICON[NAV_ICON[v[0]]]+'<span>'+lab+'</span>'+cnt+'</button>';
  }).join("");
  document.getElementById("nav").innerHTML=html;
  document.getElementById("tabbar").innerHTML=html;
  var foot='';
  if(S.sync&&S.sync.lastRun){
    var stale=(Date.now()-new Date(S.sync.lastRun))>36*3600e3;
    foot+='<span class="sync'+(stale?' stale':'')+'"><i></i>Synced from Gmail '+esc(agoText(S.sync.lastRun))+'</span>';
    if(S.sync.schedule) foot+='<span>'+esc(S.sync.schedule)+'</span>';
  }
  foot+='<button class="btn acct-row" data-act="account">'+acctAvatar()+'<span>Settings</span></button>';
  if(S.canWrite) foot+='<button class="btn primary" data-act="add">'+ICON.plus+'Add event</button>';
  document.getElementById("railFoot").innerHTML=foot;
  document.getElementById("fabRoot").innerHTML=S.canWrite?(UI.view==="timetable"?'<button class="fab" data-act="tt-add" aria-label="Add slots">':'<button class="fab" data-act="add" aria-label="Add event">')+ICON.plus+'</button>':'';
}
function kidSeg(){
  var opts=[["all","Everyone",""]].concat(KIDL.map(function(k){return [k.id,k.name,"var(--k"+k.slot+")"]}));
  return '<div class="seg kids" role="group" aria-label="Show">'+opts.map(function(o){
    return '<button data-kid="'+o[0]+'" aria-pressed="'+(UI.kid===o[0])+'">'+(o[2]?'<i class="dot" style="background:'+o[2]+'"></i>':'')+o[1]+'</button>';
  }).join("")+'</div>';
}
function topbar(title,sub,noKids){
  return '<div class="topbar"><div class="head"><div class="left"><h1>'+esc(title)+'</h1><div class="sub">'+sub+'</div></div>'+acctBtn()+'</div>'+(noKids?'':'<div class="right">'+kidSeg()+'</div>')+'</div>';
}
function evRow(e,clashIds,opts){
  opts=opts||{};
  var now=NOW();
  var cls="ev"+(e.optional&&e.attend!=="going"?" optional":"")+(e.status==="tentative"?" tentative":"")+(e.attend==="not"?" notgoing":"")+(clashIds&&clashIds[e.id]?" clash":"")+(e.status==="cancelled"?" cancelled":"")+(e._e<now?" past":"");
  var multi=!sameDay(e._s,addDays(e._e,e._timed?0:-1));
  var time=e.status==="cancelled"?'<span class="tag cancel">Cancelled</span>':(e._timed?hm(e._s):(multi?fDay.format(e._s).split(" ").slice(1).join(" ")+"–"+fDay.format(addDays(e._e,-1)).split(" ").slice(1).join(" "):"All day"));
  var meta=[];
  if(e.meet&&e._timed&&e.meet!==hm(e._s)) meta.push("Meet "+esc(e.meet));
  if(e.place) meta.push(esc(e.place));
  if(e.club) meta.push(esc(clubName(e.club)));
  if(e.status==="cancelled"&&e.cancelReason) meta.push('<span class="why">'+esc(e.cancelReason)+'</span>');
  var tags="";
  if(e.hidden) tags+='<span class="tag">Removed</span>';
  if(clashIds&&clashIds[e.id]) tags+='<span class="tag warn">Clash</span>';
  tags+=attendTag(e);
  if(e.status==="tentative") tags+='<span class="tag tent">Possible'+(e.team?' · '+esc(e.team):'')+'</span>';
  else if(e.team) tags+='<span class="tag">'+esc(e.team)+'</span>';
  if(e.optional&&!e.attend) tags+='<span class="tag">Optional</span>';
  if(e.attachments&&e.attachments.length) tags+='<span class="tag has-files" title="Has files">'+ICON.clip+e.attachments.length+'</span>';
  if(e.rsvpBy&&!e.attend&&parseLocal(e.rsvpBy)>now) tags+='<span class="tag">RSVP '+esc(rel(parseLocal(e.rsvpBy)))+'</span>';
  return '<button class="'+cls+'" data-open="'+esc(e.id)+'">'+
    '<div class="ev-date '+esc(e.kid)+'"><span class="w">'+fW.format(e._s)+'</span><span class="d">'+e._s.getDate()+'</span><span class="m">'+fM.format(e._s)+'</span></div>'+
    '<div class="ev-main"><div class="ev-t">'+crest(clubLogo(e.club),"md")+esc(e.title)+' '+kidChip(e.kid)+tags+'</div>'+vsLine(e)+'<div class="ev-meta"><span class="t-inline">'+(e.status==="cancelled"?'Cancelled':(e._timed?hm(e._s):(multi?'Multi-day':'All day')))+'</span>'+meta.map(function(m){return '<span>'+m+'</span>'}).join("")+'</div></div>'+
    '<div class="ev-time">'+time+'</div></button>';
}
function todoRow(t){
  var due=todoDue(t),now=NOW(),over=due&&due<now&&!t.done;
  var dueTxt=t.dueLabel||(due?(over?"was due "+fDay.format(due):"by "+fDay.format(due)+(hasTime(t.due)?" "+hm(due):"")):"");
  var links="";
  if(t.url) links+='<a href="'+esc(t.url)+'" target="_blank" rel="noopener">'+esc(t.linkLabel||"Open")+'</a>';
  if(t.email) links+='<span>'+esc(t.email)+'<button class="copy" data-copy="'+esc(t.email)+'">Copy</button></span>';
  if(t.eventId) links+='<button class="copy" style="padding:0" data-open="'+esc(t.eventId)+'">See event</button>';
  var tev=t.eventId&&!t.done?S.events.find(function(x){return x.id===t.eventId}):null;
  var said=tev&&tev.attend?'<span class="said '+(tev.attend==="going"?"go":tev.attend==="maybe"?"maybe":"no")+'">On the board: '+ATTEND[tev.attend]+(tev.rsvpUrl||/rsvp|reply|answer|svara|anmäl/i.test(t.title)?' · still answer the club':'')+'</span>':'';
  return '<div class="todo'+(t.priority==="high"&&!t.done?" high":"")+(t.done?" done":"")+'">'+
    '<input type="checkbox" id="td-'+esc(t.id)+'" data-todo="'+esc(t.id)+'"'+(t.done?" checked":"")+(S.canWrite?"":" disabled")+' aria-label="Mark done: '+esc(t.title)+'">'+
    '<div class="tt"><b><label for="td-'+esc(t.id)+'">'+esc(t.title)+'</label> '+(t.kid?kidChip(t.kid):"")+'</b>'+(t.detail?'<span>'+esc(t.detail)+'</span>':'')+said+(links?'<div class="links">'+links+'</div>':'')+'</div>'+
    '<div class="due'+(over?" over":"")+'">'+esc(dueTxt)+'</div></div>';
}
function emptyBoard(){
  if(S.dbState==="none") return '<div class="panel"><div class="panel-b"><b>The board data isn’t available in this view.</b><span class="note">Open the board on claude.ai while signed in to see events and to-dos.</span></div></div>';
  return '';
}

/* ---------- shared: one day's items (weekly sessions + dated events) ---------- */
/* adults at work while a kid has sports: 30 min margin for getting there and back */
function workAt(d){var out=[];ADULT_IDS.forEach(function(p){slotsFor(p,d).filter(function(s){return s.kind==="work"&&s.start&&s.end}).forEach(function(s){out.push({p:p,s:parseLocal(ymd(d)+"T"+s.start),e:parseLocal(ymd(d)+"T"+s.end)})})});return out}
/* "Sam at work 07:00–15:00" for a sheet (on a phone there is no hover to show it) */
function workLine(it,d){var ws=workOverlap(it,d);return ws.map(function(w){return esc(PEOPLE[w.p].name)+' at work <span class="mono">'+hm(w.s)+'–'+hm(w.e)+'</span>'}).join("<br>")}
function workOverlap(it,d){
  if(!it.timed||!it.s||it.cancelled||it.tentative||it.kid==="both")return [];
  if(it.ev&&!committed(it.ev))return [];
  var a=it.s.getTime()-30*6e4,b=(it.e||it.s).getTime()+30*6e4;
  return workAt(d).filter(function(w){return w.s.getTime()<b&&w.e.getTime()>a});
}
function workChip(ws){if(!ws||!ws.length)return "";var names=ws.map(function(w){return PEOPLE[w.p].name}).filter(function(n,i,a){return a.indexOf(n)===i});
  return '<span class="chip workc'+(names.length>1?' both':'')+'" title="'+esc(ws.map(function(w){return PEOPLE[w.p].name+' working '+hm(w.s)+'–'+hm(w.e)}).join(", "))+'">'+(names.length>1?(names.length<ADULT_IDS.length?esc(names.join(" & ")):ADULT_IDS.length===2?'Both':'All')+' working':esc(names[0])+' working')+'</span>'}
function itemsForDay(d){
  var ds=sod(d),de=addDays(ds,1),out=[],cl=computeClashes(allEvents());
  routineFor(d).forEach(function(r){
    out.push({type:"routine",rid:r.id,date:ymd(d),why:r._why,skipped:!!r._skipped,kid:r.kid,title:r.label,place:r.place,s:r._s,e:r._e,timed:!!r._s,cancelled:r._cancelled,clash:!!r._overlap,club:r.club,note:r.note});
  });
  visibleEvents().filter(tentFilter).forEach(function(e){
    if(!occursOn(e,d)||e.cancelsRoutine||e.overrideRoutine)return;
    var startsToday=sameDay(e._s,d),timed=e._timed&&startsToday;
    out.push({type:"event",ev:e,id:e.id,kid:e.kid,title:e.short||e.title,full:e.title,place:e.place,s:timed?e._s:null,e:timed?(e._e>de?de:e._e):null,timed:timed,
      cancelled:e.status==="cancelled",tentative:e.status==="tentative",optional:!!e.optional&&e.attend!=="going",clash:!!cl.ids[e.id],attend:e.attend,club:e.club});
  });
  out.sort(function(a,b){return (a.timed?a.s.getTime():0)-(b.timed?b.s.getTime():0)});
  out.forEach(function(it){it.work=workOverlap(it,d)});
  return out;
}
function placeShort(p){return String(p||"").split(",")[0]}
function rowTime(it){return it.timed?hm(it.s):(it.type==="routine"?"—":"All day")}

/* ---------- Up next (feed) ---------- */
function feedRow(it,now){
  var e=it.ev,cls="frow"+(it.timed&&it.e&&it.e<now?" past":"")+(it.cancelled?" cancelled":"")+(it.tentative?" tentative":"")+(it.attend==="not"?" notgoing":"");
  var meta=[];
  if(e&&e.meet&&it.timed&&e.meet!==hm(it.s)) meta.push("Meet "+esc(e.meet));
  if(it.place) meta.push(esc(it.place));
  if(it.timed&&it.e&&(it.type==="routine"||(e&&e.end))) meta.push("until "+hm(it.e));
  if(e&&e.team) meta.push(esc(e.team));
  else if(it.club) meta.push(esc(clubName(it.club)));
  var why=it.cancelled?(e?e.cancelReason:it.why):"";
  var who='<span class="who '+esc(it.kid)+'">'+esc(KIDS[it.kid]?KIDS[it.kid].name==="Both"?"Family":KIDS[it.kid].name:"")+'</span>';
  var title=crest(clubLogo(e?e.club:it.club),"md")+(e?'<button class="flink" data-open="'+esc(e.id)+'">'+esc(e.title)+'</button>':(it.rid?'<button class="flink" data-routine="'+esc(it.rid)+'" data-rdate="'+esc(it.date)+'">'+esc(it.title)+'</button>':'<b>'+esc(it.title)+'</b>'));
  var tags="";
  if(it.clash) tags+='<span class="chip warn">'+(it.type==="routine"?"Overlap":"Clash")+'</span>';
  if(e&&e.attachments&&e.attachments.length) tags+='<span class="tag has-files">'+ICON.clip+e.attachments.length+'</span>';
  tags+=workChip(it.work);
  var act="";
  if(it.cancelled) act=it.skipped?'<span class="chip no">Skipped</span>':'<span class="chip warn">Cancelled</span>';
  else if(it.tentative&&!(e&&e.attend)) act='<span class="chip tent">Possible'+(e.team?' · '+esc(e.team.replace(LEAGUE.teamPrefix||"","")):'')+'</span>';
  else if(e&&e.attend) act='<span class="chip '+(e.attend==="going"?"go":e.attend==="maybe"?"maybe":"no")+'">'+(e.attend==="going"?"✓ ":"")+ATTEND[e.attend]+'</span>';
  else if(e&&e.rsvpUrl&&e.rsvpBy&&parseLocal(e.rsvpBy)>now) act='<a class="chip btn-a" href="'+esc(e.rsvpUrl)+'" target="_blank" rel="noopener">Answer club</a>';
  else if(e&&e.optional) act='<span class="chip weekly">Optional</span>';
  else if(it.type==="routine") act='<span class="chip weekly">Weekly</span>';
  return '<div class="'+cls+'"><span class="t">'+rowTime(it)+'</span><div><div class="ft">'+title+who+tags+'</div>'+((meta.length||why)?'<div class="fmeta">'+meta.join(" · ")+(why?' <span class="why">'+esc(why)+'</span>':'')+'</div>':'')+(e?vsLine(e):'')+'</div><div class="fa">'+act+'</div></div>';
}
function nextItem(now){
  for(var i=0;i<14;i++){
    var d=addDays(sod(now),i);
    var it=itemsForDay(d).find(function(x){return x.timed&&x.s>now&&!x.cancelled&&!x.tentative&&!(x.ev&&!committed(x.ev))});
    if(it)return it;
  }
  return null;
}
function relIn(d,now){var m=Math.round((d-now)/6e4);if(m<60)return "in "+m+" min";var h=Math.floor(m/60),mm=m%60;if(h<24)return "in "+h+" h"+(mm?" "+mm+" min":"");return rel(d)}
function sideNeeds(){
  var td=openTodos().slice().sort(todoSort).slice(0,5),now=NOW();
  return '<section class="panel"><div class="panel-h"><h2>Needs action</h2><button class="more" data-nav="todos">All '+openTodos().length+'</button></div><div class="panel-b">'+(td.length?td.map(function(t){
    var due=todoDue(t),over=due&&due<now;
    return '<div class="mini-todo"><input type="checkbox" data-todo="'+esc(t.id)+'" id="mt-'+esc(t.id)+'"'+(S.canWrite?'':' disabled')+' aria-label="Mark done: '+esc(t.title)+'"><label for="mt-'+esc(t.id)+'"><b>'+esc(t.title)+'</b><span class="'+((over||t.priority==="high")?'over':'')+'">'+esc(t.kid&&KIDS[t.kid]?(t.kid==="both"?"Family":KIDS[t.kid].name)+' · ':'')+esc(t.dueLabel||(due?(over?"was due ":"by ")+fDay.format(due)+(hasTime(t.due)?" "+hm(due):""):""))+'</span></label></div>';
  }).join(""):'<p class="empty">All clear.</p>')+'</div></section>';
}
function sideWork(){
  if(!S.timetable.some(function(s){return s.kind==="work"}))return "";
  var now=NOW(),rows=[];
  for(var i=0;i<14;i++){var d=addDays(sod(now),i);itemsForDay(d).forEach(function(it){if(it.work&&it.work.length&&it.e>now)rows.push({d:d,it:it})})}
  return '<section class="panel"><div class="panel-h"><h2>Sports while at work</h2></div><div class="panel-b">'+(rows.length?rows.slice(0,8).map(function(r){var it=r.it;
    var open=it.ev?' data-open="'+esc(it.id)+'"':(it.rid?' data-routine="'+esc(it.rid)+'" data-rdate="'+esc(it.date)+'"':'');
    return '<div class="wrow"><span class="mono">'+esc(fDay.format(r.d))+'</span><div><button class="copy" style="padding:0;color:var(--ink);font-weight:600;font-size:.88rem"'+open+'>'+esc(it.ev?it.ev.title:it.title)+'</button> <span class="who '+esc(it.kid)+'">'+esc(KIDS[it.kid]?KIDS[it.kid].name:'')+'</span><div class="note">'+hm(it.s)+(it.e?'–'+hm(it.e):'')+' · '+it.work.map(function(w){return '<span style="color:'+PCOL[w.p]+';font-weight:600">'+esc(PEOPLE[w.p].name)+'</span> working '+hm(w.s)+'–'+hm(w.e)}).join(", ")+'</div></div></div>'}).join(""):'<p class="empty">No sports during work in the next two weeks.</p>')+'</div></section>';
}
function sideClashes(){
  var now=NOW(),cl=computeClashes(allEvents()).pairs.filter(function(p){return matchKid(p[0].kid)&&p[0]._e>now});
  var wed=S.routine.some(function(r){return false});
  if(!cl.length)return "";
  return '<section class="panel"><div class="panel-h"><h2>Clashes</h2></div><div class="panel-b">'+cl.map(function(p){return '<div style="font-size:.88rem;line-height:1.45"><b style="color:var(--warn)">'+esc(fDay.format(p[0]._s))+'</b> · '+esc(KIDS[p[0].kid].name)+': '+esc(p[0].short||p[0].title)+' ('+hm(p[0]._s)+') and '+esc(p[1].short||p[1].title)+' ('+hm(p[1]._s)+'). <button class="copy" style="padding:0" data-open="'+esc(p[0].id)+'">Review</button></div>'}).join("")+'</div></section>';
}
function sideLog(){
  if(!(S.sync&&S.sync.log&&S.sync.log.length))return "";
  return '<section class="panel"><div class="panel-h"><h2>Latest from the inbox</h2></div><div class="panel-b log">'+S.sync.log.slice(0,5).map(function(l){var d=new Date(l.at);return '<div><time>'+(isNaN(d)?'':esc(fDay.format(d)))+'</time><span>'+esc(l.text)+'</span></div>'}).join("")+'</div></section>';
}
/* ---------- club logos (logos.json, loaded once) ---------- */
var LOGOIDX=null,LOGOMEMO={};
var OWNCLUB={};
var CLUBSPORT={};(HOUSE.clubs||[]).forEach(function(c){OWNCLUB[c.id]=c.logoName||c.id;CLUBSPORT[c.id]=c.sport});
/* a team name that is the household's own club (so it isn't shown as the opponent) */
function ownMatch(e,t){return (HOUSE.clubs||[]).some(function(c){return c.match&&e.club===c.id&&new RegExp(c.match,"i").test(t)})}
function nrm(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim()}
var GENERIC=" hk hf if ik ifk bk bbk hbk hb vk vbk sk fk gif aif ia idrottsforening idrottsforeningen idrottsklubb idrottsklubben handboll handbollsklubb handbollsklubben handbollklubb handbollklubben handbollsforening handbollforening basket basketboll basketklubb basketklubben basketbollklubb volleyboll volleybollklubb volleybollsklubb simklubb simklubben klubb klubben forening foreningen ungdom club ";
var TAIL=/^(\d+|u|p|f|a|b|c|rod|bla|gul|vit|svart|gron|orange|ljusbla|morkbla|rosa|lila|gra|turkos|dam|herr|damer|herrar|p\d+|f\d+|u\d+)$/;
function coreName(s){return nrm(s).split(" ").filter(function(w){return w&&GENERIC.indexOf(" "+w+" ")<0&&!TAIL.test(w)}).join(" ")}
function buildLogoIdx(list){
  var exact={},cores={};
  list.forEach(function(x,i){x.i=i;(x[1]||[]).forEach(function(a){var n=nrm(a);if(n&&!exact[n])exact[n]=x;var c=coreName(a);if(c){cores[c]=cores[c]||[];if(cores[c].indexOf(x)<0)cores[c].push(x)}})});
  LOGOIDX={exact:exact,cores:cores};LOGOMEMO={};
}
/* best logo for a team or club name: exact name, then without team suffixes (2, Röd, U…), then by the distinctive part of the name */
function logoFor(name,sport){
  if(!LOGOIDX||!name)return null;
  var key=(sport||"")+"|"+name;if(key in LOGOMEMO)return LOGOMEMO[key];
  var n=nrm(name),hit=LOGOIDX.exact[n]||null;
  if(!hit){var w=n.split(" ");while(!hit&&w.length>1&&TAIL.test(w[w.length-1])){w.pop();hit=LOGOIDX.exact[w.join(" ")]||null}}
  var c=coreName(name),cand=c&&LOGOIDX.cores[c];
  if(!hit&&cand&&cand.length)hit=cand.find(function(x){return x[0]===sport})||cand[0];
  if(hit&&sport&&hit[0]!==sport&&cand){var better=cand.find(function(x){return x[0]===sport});if(better)hit=better}
  return LOGOMEMO[key]=hit;
}
function logoUrl(x){
  if(!x)return "";
  if(!x.u){try{var bin=atob(x[3]),arr=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);x.u=URL.createObjectURL(new Blob([arr],{type:x[2]||"image/webp"}))}catch(e){x.u=""}}
  return x.u;
}
function clubLogo(id){return id&&OWNCLUB[id]?logoFor(OWNCLUB[id],CLUBSPORT[id]):null}
function crest(x,cls,title){return x?'<img class="crest'+(cls?' '+cls:'')+'" src="'+logoUrl(x)+'" alt=""'+(title?' title="'+esc(title)+'"':'')+'>':''}
/* the club badge with a ring in the kid's colour, in place of the L / F circle; falls back to the circle */
function crestAv(kid,club,big){var x=clubLogo(club);if(!x)return avatar(kid);return '<span class="cav '+esc(kid||"both")+(big?' lg':'')+'" aria-hidden="true">'+crest(x)+'</span>'}
/* who the kid plays against: from the league games, or from a "Home – Away" title */
function opponents(e){
  if(!e)return [];
  var sp=CLUBSPORT[e.club]||"handball",own=clubLogo(e.club),out=[],seen={};
  function mine(t){return ownMatch(e,t)||(e.team&&nrm(t)===nrm(e.team))}
  function add(t){t=String(t||"").split(",")[0].trim();if(!t||mine(t))return;var x=logoFor(t,sp);if(x&&own&&x===own)return;var k=x?"i"+x.i:"n"+nrm(t);if(seen[k])return;seen[k]=1;out.push({name:t,x:x})}
  if(e.games&&e.games.length)e.games.forEach(function(g){add(g.home);add(g.away)});
  else if(/^(match|fan|tournament)$/.test(e.kind||"")){var t=String(e.title||"").split(" · ")[0],p=t.split(/\s+(?:–|-|vs\.?|mot)\s+/i);if(p.length===2){add(p[0]);add(p[1])}}
  return out;
}
function vsLine(e,cls){var o=opponents(e);if(!o.length)return "";return '<span class="vsl'+(cls?' '+cls:'')+'"><i>vs</i>'+o.map(function(t){return '<span>'+(t.x?crest(t.x,"sm"):'<em class="crest sm ini">'+esc(coreName(t.name).slice(0,2).toUpperCase()||"?")+'</em>')+esc(t.name)+'</span>'}).join("")+'</span>'}
/* ---------- Up next (option A: today first) ---------- */
function avatar(k,sm){var kp=KIDBY[k],c=kp?"k"+kp.slot:"b";return '<span class="av '+c+(sm?' sm':'')+'" aria-hidden="true">'+(kp?esc(kp.initial):'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.6c2.3.1 3.9 1.5 4.5 4.4"/></svg>')+'</span>'}
function kidName(k){return KIDS[k]?(k==="both"?"Family":KIDS[k].name):""}
function busHome(k,d){var b=slotsFor(k,d).filter(function(s){return slotType(s)==="bus"&&/home/i.test(s.label||"")})[0];return b?b.start:null}
function usualBus(k,d){var ws=monday(d),c={};for(var i=0;i<5;i++){var t=busHome(k,addDays(ws,i));if(t)c[t]=(c[t]||0)+1}var best=null,n=0;Object.keys(c).forEach(function(t){if(c[t]>n){n=c[t];best=t}});return best}
function packPills(d){
  var out=[];
  KID_IDS.forEach(function(k){
    if(!matchKid(k)||inBreak(k,d))return;
    slotsFor(k,d).forEach(function(s){if(s.note&&slotType(s)==="lesson")out.push('<span class="upill amb">'+esc(kidName(k))+' · '+esc(String(s.label||"").replace(/\s*\([^)]*\)\s*$/,""))+': '+esc(s.note.replace(/\s*·\s*/g,", "))+'</span>')});
    var b=busHome(k,d),u=usualBus(k,d);if(b&&u&&b!==u)out.push('<span class="upill">'+esc(kidName(k))+' on the '+esc(b)+' bus</span>');
  });
  return out;
}
function upRow(it,now){
  var e=it.ev,open=e?' data-open="'+esc(e.id)+'"':(it.rid?' data-routine="'+esc(it.rid)+'" data-rdate="'+esc(it.date)+'"':'');
  var meta=[];
  if(e&&e.meet&&it.timed&&e.meet!==hm(it.s))meta.push("Meet "+esc(e.meet));
  if(it.place)meta.push(esc(placeShort(it.place)));
  if(it.timed&&it.e&&(it.type==="routine"||(e&&e.end)))meta.push("until "+hm(it.e));
  if(it.cancelled&&(e?e.cancelReason:it.why))meta.push(esc(e?e.cancelReason:it.why));
  var tag="";
  if(it.cancelled)tag=it.skipped?'<span class="upill">Skipped</span>':'<span class="upill red">Cancelled</span>';
  else if(it.work&&it.work.length){var names=it.work.map(function(w){return PEOPLE[w.p].name}).filter(function(n,i,a){return a.indexOf(n)===i});tag='<span class="upill '+(names.length>1?'red':'pink')+'">'+(names.length>1?'Both at work':esc(names[0])+' at work')+'</span>'}
  else if(it.tentative&&!(e&&e.attend))tag='<span class="upill out">Possible'+(e&&e.team?' · '+esc(e.team.replace(LEAGUE.teamPrefix||"","")):'')+'</span>';
  else if(e&&e.attend)tag='<span class="upill '+(e.attend==="going"?'ok':'')+'">'+(e.attend==="going"?'✓ Going':ATTEND[e.attend])+'</span>';
  else if(e&&e.rsvpUrl&&e.rsvpBy&&parseLocal(e.rsvpBy)>now)tag='<a class="upill acc" href="'+esc(e.rsvpUrl)+'" target="_blank" rel="noopener">Answer club</a>';
  else if(e&&e.optional)tag='<span class="upill">Optional</span>';
  else if(it.type==="routine")tag='<span class="upill">Weekly</span>';
  var cls="uprow"+(it.cancelled||(e&&e.attend==="not")?" skip":"")+(it.type==="routine"&&!it.cancelled?" quiet":"")+(it.timed&&it.e&&it.e<now?" past":"");
  return '<div class="'+cls+'"><span class="tm">'+(it.timed?hm(it.s):'All day')+'</span>'+avatar(it.kid)+'<button class="uplink"'+open+'><b>'+crest(clubLogo(e?e.club:it.club),"md")+esc(e?e.title:it.title)+'</b>'+(meta.length?'<small>'+meta.join(" · ")+'</small>':'')+(e?vsLine(e):'')+'</button>'+tag+'</div>';
}
function upHero(now){
  var nx=nextItem(now);
  if(!nx)return '<div class="ucard uhero"><div class="eyb">Coming up</div><div class="what" style="margin-top:8px"><b>Nothing in the next two weeks</b></div></div>';
  var d=sod(nx.s),e=nx.ev,isToday=sameDay(nx.s,now),isTom=sameDay(nx.s,addDays(now,1));
  var eyb=(isToday?"Today":isTom?"Tomorrow":new Intl.DateTimeFormat("en-GB",{weekday:"long"}).format(nx.s))+" · "+fDay.format(nx.s);
  var mins=Math.round((nx.s-now)/6e4),cd=mins<60?"in "+mins+" min":mins<180?"in "+Math.floor(mins/60)+" h "+(mins%60)+" min":mins<48*60?"in "+Math.round(mins/60)+" h":"in "+Math.round(mins/1440)+" days";
  var meta=[];if(nx.place)meta.push(esc(placeShort(nx.place)));
  routineFor(d).forEach(function(r){if(r._yielded&&r.kid===nx.kid)meta.push(esc(r.label)+" skipped")});
  if(e&&e.meet&&e.meet!==hm(nx.s))meta.push("meet "+esc(e.meet));
  var pills=isToday?packPills(d):[];
  if(nx.work&&nx.work.length)nx.work.forEach(function(w){pills.push('<span class="upill pink">'+esc(PEOPLE[w.p].name)+' at work until '+hm(w.e)+'</span>')});
  if(e&&e.rsvpUrl&&!e.attend&&e.rsvpBy&&parseLocal(e.rsvpBy)>now)pills.push('<a class="upill acc" href="'+esc(e.rsvpUrl)+'" target="_blank" rel="noopener">Answer club</a>');
  var open=e?' data-open="'+esc(e.id)+'"':(nx.rid?' data-routine="'+esc(nx.rid)+'" data-rdate="'+esc(nx.date)+'"':'');
  return '<div class="ucard uhero k-'+esc(nx.kid)+'"><div class="uhead"><span class="eyb">Next up · '+esc(eyb)+'</span><span class="cd">'+esc(cd)+'</span></div>'+
    '<div class="when"><b>'+hm(nx.s)+'</b>'+(nx.e?'<span>until '+hm(nx.e)+'</span>':'')+'</div>'+
    '<button class="what uplink"'+open+'>'+avatar(nx.kid)+'<span><b>'+crest(clubLogo(e?e.club:nx.club),"lg")+esc(e?e.title:nx.title)+'</b>'+(meta.length?'<small>'+meta.join(" · ")+'</small>':'')+(e?vsLine(e):'')+'</span></button>'+
    (pills.length?'<div class="upills">'+pills.join("")+'</div>':'')+'</div>';
}
function upTodos(now){
  var td=openTodos().slice().sort(todoSort);if(!td.length)return "";
  return '<div class="utodos"><div class="uhead"><span class="eyb">To do · '+td.length+'</span><button class="synclink" data-nav="todos">See all</button></div><div class="uscroll" role="list">'+td.slice(0,6).map(function(t){
    var due=todoDue(t),over=due&&due<now,soon=due&&(due-now)<3*864e5;
    var dl=t.dueLabel||(due?(over?"Overdue":"Due "+(sameDay(due,now)?"today":sameDay(due,addDays(now,1))?"tomorrow":(due-now)<7*864e5?fW.format(due):fDay.format(due))):"Open");
    return '<button class="utodo" role="listitem" data-nav="todos"><span class="due'+((over||soon||t.priority==="high")?' hot':'')+'">'+esc(dl)+'</span><b>'+esc(t.title)+'</b><span class="who2">'+esc([kidName(t.kid||"both"),clubName(t.club)].filter(Boolean).join(" · "))+'</span></button>';
  }).join("")+'</div></div>';
}
function openInbox(){
  drawerEventId=null;drawerRoutine=null;drawerBreaks=false;
  var log=(S.sync&&S.sync.log)||[];
  var b='<p class="note" style="margin:0">'+(S.sync&&S.sync.lastRun?'Last checked '+esc(agoText(S.sync.lastRun))+'. ':'')+esc((S.sync&&S.sync.schedule)||'')+'</p>'+
    (log.length?'<div class="log">'+log.map(function(l){var d=new Date(l.at);return '<div><time>'+(isNaN(d)?'':esc(fDay.format(d)))+'</time><span>'+esc(l.text)+'</span></div>'}).join("")+'</div>':'<p class="empty">Nothing yet.</p>');
  showDrawer("Latest from the inbox",b);
}
function vOverview(){
  var now=NOW();
  var sync=S.sync&&S.sync.lastRun?' · <button class="synclink" data-act="inbox">Synced '+esc(agoText(S.sync.lastRun))+'</button>':'';
  var h='<div class="topbar"><div class="head"><div class="left"><h1>Today</h1><div class="sub">'+esc(fDay.format(now))+sync+'</div></div><div class="headr">'+acctBtn()+'<button class="ib" data-nav="agenda" aria-label="All events and filters" title="All events and filters">'+ICON.search+'</button></div></div><div class="right">'+kidSeg()+'</div></div>';
  if(S.dbState==="none") return h+emptyBoard();
  var main='<div class="uptop">'+upHero(now)+upTodos(now)+'</div>';
  for(var i=0;i<UI.feedDays;i++){
    var d=addDays(sod(now),i),items=itemsForDay(d).filter(function(it){return !(i===0&&it.timed&&it.e&&it.e<now&&!it.cancelled)});
    var tl=ttLine(d);
    if(!items.length&&i>0)continue;
    var label=i===0?"Today":i===1?"Tomorrow":(i<7?new Intl.DateTimeFormat("en-GB",{weekday:"long"}).format(d):fW.format(d)+" "+d.getDate()+" "+fM.format(d));
    main+='<div class="usec"><h3'+(i===0?' class="today"':'')+'>'+esc(label)+'</h3><small>'+esc(i<7?d.getDate()+" "+fM.format(d):"")+(isoDow(d)===1?' · week '+isoWeek(d):'')+'</small></div>'+tl+
      (items.length?'<div class="ulist">'+items.map(function(it){return upRow(it,now)}).join("")+'</div>':'<p class="empty" style="padding:2px 4px">Nothing else today.</p>');
  }
  main+='<div class="seg urange" role="group" aria-label="How far ahead">'+[[7,"7 days"],[14,"14 days"],[31,"Month"]].map(function(o){return '<button data-act="range" data-n="'+o[0]+'" aria-pressed="'+(UI.feedDays===o[0])+'">'+o[1]+'</button>'}).join("")+'</div>';
  return h+'<div class="split up"><div class="primary">'+main+'</div><aside class="side">'+sideWork()+sideClashes()+'</aside></div>';
}
function todoSort(a,b){
  var pa=a.priority==="high"?0:1,pb=b.priority==="high"?0:1;if(pa!==pb)return pa-pb;
  var da=todoDue(a),db=todoDue(b);if(da&&db)return da-db;if(da)return -1;if(db)return 1;return 0;
}

/* Calendar */
function vCalendar(){
  var now=NOW();
  if(!UI.month) UI.month=new Date(now.getFullYear(),now.getMonth(),1);
  if(!UI.selDay) UI.selDay=sod(now);
  var evs=visibleEvents().filter(tentFilter).filter(function(e){return !e.cancelsRoutine&&!e.overrideRoutine}),cl=computeClashes(allEvents());
  var first=UI.month,start=monday(first),h='';
  h+=topbar("Sports & events",esc(fMonth.format(first))+' · weekly trainings show as dots');
  if(S.dbState==="none") return h+emptyBoard();
  h+=calCtrl("month");
  h+='<div class="cal" role="grid">';
  ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].forEach(function(d){h+='<div class="dow">'+d+'</div>'});
  for(var i=0;i<42;i++){
    var d=addDays(start,i);
    if(i===35&&d.getMonth()!==first.getMonth())break;
    var de=evs.filter(function(e){return occursOn(e,d)});
    var rr=routineFor(d);
    var cls="day"+(d.getMonth()!==first.getMonth()?" out":"")+(sameDay(d,now)?" today":"")+(UI.selDay&&sameDay(d,UI.selDay)?" sel":"");
    h+='<button class="'+cls+'" data-day="'+ymd(d)+'" aria-label="'+esc(fLong.format(d))+', '+de.length+' events"><span class="num"><b>'+d.getDate()+'</b>'+(isoDow(d)===1?'<span class="wk">v.'+isoWeek(d)+'</span>':'')+'</span>';
    de.slice(0,3).forEach(function(e){h+='<span class="pill '+esc(e.kid)+(e.status==="tentative"?' tentative':'')+(cl.ids[e.id]?' clash':'')+(e.status==="cancelled"?' cancelled':'')+(e.attend==="not"?' notgoing':'')+(e.attend==="going"?' going':'')+'">'+attendMark(e.attend)+(e._timed&&sameDay(e._s,d)?hm(e._s)+' ':'')+esc(e.short||e.title)+'</span>'});
    if(de.length>3) h+='<span class="plus">+'+(de.length-3)+' more</span>';
    if(rr.length) h+='<span class="dots">'+rr.map(function(r){return '<i class="'+esc(r.kid)+'"></i>'}).join("")+'</span>';
    if(de.length) h+='<span class="evdots">'+de.slice(0,4).map(function(e){return '<i class="'+esc(e.kid)+(e.status==="tentative"?' tentative':'')+(e.attend==="going"?' go':'')+(e.attend==="not"?' no':'')+'"></i>'}).join("")+'</span>';
    h+='</button>';
  }
  h+='</div>';
  var sd=UI.selDay,sde=evs.filter(function(e){return occursOn(e,sd)}),sdr=routineFor(sd);
  h+='<section class="panel"><div class="panel-h"><h2>'+esc(fLong.format(sd))+'</h2>'+(S.canWrite?'<button class="more" data-act="add" data-date="'+ymd(sd)+'">Add event</button>':'')+'</div><div class="panel-b">';
  h+=sde.length?sde.map(function(e){return evRow(e,cl.ids)}).join(""):'';
  if(sdr.length) h+=sdr.map(function(r){return '<div class="slotline'+(r._cancelled?' cancelled':'')+'"><span class="t">'+(r._s?hm(r._s):'—')+'</span><div><div class="what"><button class="slotbtn" data-routine="'+esc(r.id)+'" data-rdate="'+ymd(sd)+'"><b>'+esc(r.label)+'</b></button>'+kidChip(r.kid)+'<span class="tag">Weekly</span>'+(r._cancelled?(r._skipped?'<span class="tag">Skipped</span>':'<span class="tag cancel">Cancelled</span>'):'')+(r._overlap?'<span class="tag warn">Overlap</span>':'')+'</div><div class="where">'+esc(r.place||'')+(r._why?' <span class="why">· '+esc(r._why)+'</span>':'')+'</div></div></div>'}).join("");
  if(!sde.length&&!sdr.length) h+='<p class="empty">Nothing on this day.</p>';
  h+='</div></section>';
  return h;
}

/* Agenda */
function vAgenda(){
  var now=NOW(),cl=computeClashes(allEvents());
  var evs=visibleEvents(UI.showHidden).filter(function(e){
    if(UI.showHidden&&!e.hidden)return false;
    if(!UI.showPast&&e._e<sod(now))return false;
    if(!UI.showOptional&&e.optional)return false;
    if(UI.club!=="all"&&e.club!==UI.club)return false;
    if(UI.kind!=="all"&&e.kind!==UI.kind)return false;
    if(!tentFilter(e))return false;
    return true;
  });
  var h=topbar("Agenda","Everything dated, grouped by week.");
  if(S.dbState==="none") return h+emptyBoard();
  h+='<div class="toolbar"><select id="f-club" aria-label="Club"><option value="all">All clubs</option>'+S.clubs.map(function(c){return '<option value="'+esc(c.id)+'"'+(UI.club===c.id?' selected':'')+'>'+esc(c.short||c.name)+'</option>'}).join("")+'</select>'+
    '<select id="f-kind" aria-label="Type"><option value="all">All types</option>'+Object.keys(KINDS).map(function(k){return '<option value="'+k+'"'+(UI.kind===k?' selected':'')+'>'+KINDS[k]+'</option>'}).join("")+'</select>'+
    tentSelect()+
    '<label class="check"><input type="checkbox" id="f-opt"'+(UI.showOptional?' checked':'')+'>Optional events</label>'+
    '<label class="check"><input type="checkbox" id="f-past"'+(UI.showPast?' checked':'')+'>Past events</label>'+
    (S.events.some(function(e){return e.hidden})?'<label class="check"><input type="checkbox" id="f-hid"'+(UI.showHidden?' checked':'')+'>Only removed events</label>':'')+
    '<span class="spacer"></span>'+(S.downloads?'<button class="btn" data-act="ics">'+ICON.dl+'Export to calendar</button>':'')+(S.canWrite?'<button class="btn primary" data-act="add">'+ICON.plus+'Add event</button>':'')+'</div>';
  if(UI.showHidden) h+='<p class="note" style="margin:0">Events you removed from the board. Open one and choose “Put back on the board” to restore it.</p>';
  if(!evs.length){h+='<p class="empty">No events match these filters.</p>';return h}
  var lastW=null,out='';
  evs.forEach(function(e){
    var m=monday(e._s),key=ymd(m);
    if(key!==lastW){lastW=key;out+='<div class="week-h">Week '+isoWeek(e._s)+' · '+esc(fDay.format(m).split(" ").slice(1).join(" "))+' – '+esc(fDay.format(addDays(m,6)).split(" ").slice(1).join(" "))+'</div>'}
    out+=evRow(e,cl.ids);
  });
  return h+'<div class="list">'+out+'</div>';
}

/* ---------- Week: two lanes ---------- */
function layoutLane(items){
  items.sort(function(a,b){return a.s-b.s});
  var cluster=[],end=0;
  function flush(){var cols=[];cluster.forEach(function(it){var c=0;while(cols[c]!=null&&cols[c]>it.s.getTime())c++;cols[c]=it.e.getTime();it.col=c});cluster.forEach(function(it){it.ncol=cols.length});cluster=[];end=0}
  items.forEach(function(it){if(cluster.length&&it.s.getTime()>=end)flush();cluster.push(it);end=Math.max(end,it.e.getTime())});
  flush();
}
function laneOf(kid){if(UI.kid!=="all")return [0,100];var i=KID_IDS.indexOf(kid),w=100/(KID_IDS.length||1);return i>=0?[i*w,w]:[0,100]}
function dayColumn(d,h0,h1,hpx,isToday,now){
  var items=itemsForDay(d).filter(function(x){return x.timed});
  var lanes={};
  items.forEach(function(it){if(!it.e||it.e<=it.s)it.e=new Date(it.s.getTime()+60*6e4);var k=UI.kid!=="all"?"all":(isKid(it.kid)?it.kid:"both");(lanes[k]=lanes[k]||[]).push(it)});
  Object.keys(lanes).forEach(function(k){layoutLane(lanes[k])});
  var h='';
  for(var hr=h0+1;hr<h1;hr++) h+='<div class="wg-line" style="top:'+((hr-h0)*hpx)+'px"></div>';
  if(UI.layers) h+=layerHtml(d,h0,h1,hpx);
  items.forEach(function(it){
    var top=((it.s.getHours()+it.s.getMinutes()/60)-h0)*hpx,ht=Math.max(18,((it.e-it.s)/36e5)*hpx-2);
    var ln=laneOf(it.kid),w=ln[1]/it.ncol,l=ln[0]+w*it.col;
    var cls="blk "+esc(it.kid)+(it.work&&it.work.length?" wk":"")+(isToday&&!it.tentative&&!it.optional?" solid":"")+(it.tentative?" tentative":"")+(it.optional?" optional":"")+(it.cancelled?" cancelled":"")+(it.clash?" clash":"")+(it.attend==="going"?" going":"")+(it.attend==="not"?" notgoing":"");
    var inner='<b>'+(ht>24?crest(clubLogo(it.ev?it.ev.club:it.club),"xs"):'')+attendMark(it.attend)+esc(it.title)+'</b>'+(ht>26?'<span class="bt">'+hm(it.s)+(it.place?' '+esc(placeShort(it.place)):'')+'</span>':'')+(ht>44&&it.attend?'<span class="bt">'+ATTEND[it.attend]+'</span>':'');
    var style='top:'+top.toFixed(1)+'px;height:'+ht.toFixed(1)+'px;left:calc('+l+'% + 2px);width:calc('+w+'% - 4px)';
    var tip=esc((it.ev?it.ev.title:it.title)+' · '+hm(it.s)+'–'+hm(it.e)+(it.place?' · '+it.place:'')+(it.work&&it.work.length?' · '+it.work.map(function(w){return PEOPLE[w.p].name+' working '+hm(w.s)+'–'+hm(w.e)}).join(", "):''));
    if(it.cancelled&&it.why) tip+=esc(' · Cancelled: '+it.why);
    h+=it.ev?'<button class="'+cls+'" style="'+style+'" data-open="'+esc(it.id)+'" title="'+tip+'">'+inner+'</button>':(it.rid?'<button class="'+cls+'" style="'+style+'" data-routine="'+esc(it.rid)+'" data-rdate="'+esc(it.date)+'" title="'+tip+'">'+inner+'</button>':'<div class="'+cls+'" style="'+style+'" title="'+tip+'">'+inner+'</div>');
  });
  if(isToday){var nh=now.getHours()+now.getMinutes()/60;if(nh>h0&&nh<h1)h+='<div class="nowline" style="top:'+((nh-h0)*hpx).toFixed(1)+'px"></div>'}
  return h;
}
function hourRange(days){
  var lo=8,hi=21;
  if(UI.layers)days.forEach(function(d){layerItems(d).forEach(function(x){lo=Math.min(lo,x.s.getHours());hi=Math.max(hi,x.e.getHours()+(x.e.getMinutes()?1:0))})});
  days.forEach(function(d){itemsForDay(d).forEach(function(it){if(!it.timed)return;lo=Math.min(lo,it.s.getHours());var e=it.e||it.s;hi=Math.max(hi,e.getHours()+(e.getMinutes()?1:0))})});
  return [Math.max(6,lo),Math.min(24,hi)];
}
function hoursCol(h0,h1,hpx){var h='';for(var hr=h0;hr<h1;hr+= (hpx<50?2:1))h+='<span style="top:'+((hr-h0)*hpx)+'px">'+String(hr).padStart(2,"0")+(hpx<50?'':':00')+'</span>';return h}
function calCtrl(v){
  var now=NOW(),unit=v==="month"?"month":v==="week"?"week":"day";
  var isNow=v==="month"?(UI.month&&UI.month.getMonth()===now.getMonth()&&UI.month.getFullYear()===now.getFullYear()):v==="week"?(UI.weekStart&&sameDay(UI.weekStart,monday(now))):(UI.selDay&&sameDay(UI.selDay,now));
  var r1='<div class="tt-ctrl"><div class="seg tt-view" role="group" aria-label="View">'+[["day","Day"],["week","Week"],["month","Month"]].map(function(o){return '<button data-act="cal-v" data-v="'+o[0]+'" aria-pressed="'+(v===o[0])+'">'+o[1]+'</button>'}).join("")+'</div>'+
    '<span class="spacer"></span><button class="btn icon sm" data-act="cal-prev" aria-label="Previous '+unit+'">'+ICON.left+'</button><button class="btn sm" data-act="cal-today"'+(isNow?' disabled':'')+'>Today</button><button class="btn icon sm" data-act="cal-next" aria-label="Next '+unit+'">'+ICON.right+'</button></div>';
  var lay=(v!=="month"&&S.timetable.length)?'<button class="btn sm" data-act="layers" aria-pressed="'+UI.layers+'">'+ICON.school+'School &amp; work</button>':'';
  var r2='<div class="tt-ctrl cal-f">'+tentSelect()+lay+'<span class="spacer"></span>'+(S.canWrite&&!isPhone()?'<button class="btn primary sm" data-act="add">'+ICON.plus+'Add event</button>':'')+'</div>';
  return r1+r2;
}
function calStep(n){
  var now=NOW(),v=UI.calView;
  if(v==="month"){UI.month=new Date((UI.month||now).getFullYear(),(UI.month||now).getMonth()+n,1);return}
  var sd=UI.selDay||sod(now);
  sd=addDays(sd,v==="week"?7*n:n);UI.selDay=sd;UI.weekStart=monday(sd);
}
function vWeek(mode){
  var now=NOW();
  if(!UI.weekStart) UI.weekStart=monday(now);
  mode=mode||"week";
  if(mode==="day"){if(!UI.selDay)UI.selDay=sod(now);UI.weekStart=monday(UI.selDay)}
  var ws=UI.weekStart,days=[];for(var i=0;i<7;i++)days.push(addDays(ws,i));
  var h=topbar("Sports & events",mode==="day"?esc(fLong.format(UI.selDay))+' · week '+isoWeek(UI.selDay):'Week '+isoWeek(ws)+' · '+esc(fDay.format(ws))+' – '+esc(fDay.format(addDays(ws,6))));
  if(S.dbState==="none") return h+emptyBoard();
  h+=calCtrl(mode);
  var rng=hourRange(days),h0=rng[0],h1=rng[1];
  if(mode==="week"&&isPhone()){
    var avail=(window.innerHeight||800)-380,chpx=Math.max(22,Math.min(44,avail/(h1-h0))),CH=(h1-h0)*chpx;
    var chead='<div class="wg-row wg-head"><div></div>'+days.map(function(d){return '<button class="'+(sameDay(d,now)?'today':'')+'" data-act="cal-goday" data-d="'+ymd(d)+'"><b>'+fW.format(d).slice(0,2)+'</b><span>'+d.getDate()+'</span></button>'}).join("")+'</div>';
    var anyA=false,call='<div class="wg-row wg-allday"><div></div>'+days.map(function(d){
      var a=itemsForDay(d).filter(function(x){return !x.timed});if(a.length)anyA=true;
      return '<div>'+a.map(function(x){return x.ev?'<button class="apill '+esc(x.kid)+(x.tentative?' tentative':'')+(x.optional?' optional':'')+(x.cancelled||x.attend==="not"?' notgoing':'')+'" data-open="'+esc(x.id)+'" title="'+esc(x.ev.title)+'">'+esc(x.title)+'</button>':''}).join("")+'</div>';
    }).join("")+'</div>';
    var cbody='<div class="wg-row"><div class="wg-hours" style="height:'+CH+'px">'+hoursCol(h0,h1,chpx)+'</div>'+days.map(function(d){return '<div class="wg-col'+(sameDay(d,now)?' today':'')+'" style="height:'+CH+'px">'+dayColumn(d,h0,h1,chpx,sameDay(d,now),now)+'</div>'}).join("")+'</div>';
    h+='<section class="wgrid compact" aria-label="Week grid"><div class="wg-in">'+chead+(anyA?call:'')+cbody+'</div></section>';
  } else if(isPhone()||mode==="day"){
    if(!UI.selDay||UI.selDay<ws||UI.selDay>=addDays(ws,7)) UI.selDay=(now>=ws&&now<addDays(ws,7))?sod(now):ws;
    var sd=UI.selDay;
    h+='<div class="dstrip" role="group" aria-label="Pick a day">'+days.map(function(d){
      var its=itemsForDay(d),dots=its.filter(function(x){return !x.tentative}).slice(0,4).map(function(x){return '<i class="'+(x.clash?'clash':esc(x.kid))+'"></i>'}).join("");
      return '<button data-wday="'+ymd(d)+'" aria-pressed="'+sameDay(d,sd)+'" class="'+(sameDay(d,now)?'today ':'')+(d<sod(now)?'pastday':'')+'">'+fW.format(d).slice(0,2)+'<b>'+d.getDate()+'</b><span class="dd">'+dots+'</span></button>';
    }).join("")+'</div>';
    var dr=hourRange([sd]),its=itemsForDay(sd);
    if(UI.layers){var wk=layerItems(sd).filter(function(x){return x.type==="work"});if(wk.length)h+='<p class="layer-key">'+wk.map(function(x){return '<span><i class="wkdot '+x.p+'"></i><b>'+esc(PEOPLE[x.p].name)+'</b> working '+hm(x.s)+'–'+hm(x.e)+'</span>'}).join("")+'</p>'}
    var timed=its.filter(function(x){return x.timed}).map(function(x){return {s:x.s,e:x.e}});
    if(UI.layers)layerItems(sd).forEach(function(x){timed.push({s:x.s,e:x.e})});
    if(timed.length){
      var lo=Math.min.apply(null,timed.map(function(x){return x.s.getHours()})),hi=Math.max.apply(null,timed.map(function(x){var e=x.e||x.s;return e.getHours()+(e.getMinutes()?1:0)}));
      if(sameDay(sd,now)){lo=Math.min(lo,now.getHours());}
      lo=Math.max(6,lo);hi=Math.min(24,Math.max(hi,lo+3));
      var hpx=56;
      h+='<section aria-label="'+esc(fLong.format(sd))+'">'+(UI.kid==="all"?'<div class="dlanes-h"><span></span>'+laneHeads()+'</div>':'')+
        '<div class="dlanes"><div class="wg-hours" style="height:'+((hi-lo)*hpx)+'px">'+hoursCol(lo,hi,hpx)+'</div><div class="wg-col" style="height:'+((hi-lo)*hpx)+'px">'+dayColumn(sd,lo,hi,hpx,sameDay(sd,now),now)+'</div></div></section>';
    }
    h+='<div class="feed"><h2 class="fday'+(sameDay(sd,now)?' today':'')+'">'+esc(fLong.format(sd))+'</h2>'+(its.length?its.map(function(it){return feedRow(it,now)}).join(""):'<p class="empty">Nothing on this day.</p>')+'</div>';
  } else {
    var hpx=44,H=(h1-h0)*hpx;
    var head='<div class="wg-row wg-head"><div></div>'+days.map(function(d){return '<div class="'+(sameDay(d,now)?'today':'')+'"><b>'+fW.format(d)+'</b> '+d.getDate()+(sameDay(d,now)?' · today':'')+'</div>'}).join("")+'</div>';
    var lanes=UI.kid==="all"?'<div class="wg-row wg-lanes"><div></div>'+days.map(function(d){return '<div class="'+(sameDay(d,now)?'today':'')+'">'+laneHeads()+'</div>'}).join("")+'</div>':'';
    var anyAll=false,allday='<div class="wg-row wg-allday"><div>all day</div>'+days.map(function(d){
      var a=itemsForDay(d).filter(function(x){return !x.timed});if(a.length)anyAll=true;
      return '<div>'+a.map(function(x){return x.ev?'<button class="apill '+esc(x.kid)+(x.tentative?' tentative':'')+(x.optional?' optional':'')+(x.cancelled||x.attend==="not"?' notgoing':'')+'" data-open="'+esc(x.id)+'" title="'+esc(x.ev.title)+'">'+attendMark(x.attend)+esc(x.title)+'</button>':'<span class="apill '+esc(x.kid)+'" title="'+esc(x.title+(x.note?' · '+x.note:''))+'">'+esc(x.title)+' · time in app</span>'}).join("")+'</div>';
    }).join("")+'</div>';
    var body='<div class="wg-row"><div class="wg-hours" style="height:'+H+'px">'+hoursCol(h0,h1,hpx)+'</div>'+days.map(function(d){return '<div class="wg-col'+(sameDay(d,now)?' today':'')+'" style="height:'+H+'px">'+dayColumn(d,h0,h1,hpx,sameDay(d,now),now)+'</div>'}).join("")+'</div>';
    var grid='<section class="wgrid" aria-label="Week grid"><div class="wg-in">'+head+lanes+(anyAll?allday:'')+body+'</div></section>';
    var nw=addDays(ws,7),nextWeek=visibleEvents().filter(tentFilter).filter(function(e){return e._s>=nw&&e._s<addDays(nw,7)&&e.status!=="cancelled"}).slice(0,6);
    var side=sideNeeds()+sideWork()+sideClashes()+(nextWeek.length?'<section class="panel"><div class="panel-h"><h2>Next week</h2><button class="more" data-act="w-next">Show</button></div><div class="panel-b">'+nextWeek.map(function(e){return '<div style="font-size:.87rem"><span class="mono" style="font-size:.74rem;color:var(--muted)">'+esc(fW.format(e._s).toUpperCase())+' '+e._s.getDate()+'</span> · <button class="copy" style="padding:0;font-size:.87rem;color:var(--ink);font-weight:600" data-open="'+esc(e.id)+'">'+esc(e.short||e.title)+'</button> <span class="who '+esc(e.kid)+'"></span>'+(e.status==="tentative"?' <span class="note">possible</span>':'')+(e.attend?' <span class="note" style="color:'+(e.attend==="going"?'var(--ok)':'var(--muted)')+';font-weight:600">'+attendMark(e.attend)+ATTEND[e.attend]+'</span>':'')+'</div>'}).join("")+'</div></section>':'');
    h+='<div class="split wk"><div class="primary">'+grid+'</div><aside class="side">'+side+'</aside></div>';
  }
  var notes=S.routine.filter(function(r){return r.note&&matchKid(r.kid)});
  if(notes.length) h+='<details class="info"><summary>'+ICON.info+'Notes on the weekly schedule ('+notes.length+')'+ICON.chev+'</summary><div class="info-b">'+notes.map(function(r){return '<p><b>'+esc(["","Mon","Tue","Wed","Thu","Fri","Sat","Sun"][r.day])+'</b><span><strong>'+esc(r.label)+'</strong> · '+esc(KIDS[r.kid]?(r.kid==="both"?"Family":KIDS[r.kid].name):'')+': '+esc(r.note)+'</span></p>'}).join("")+'</div></details>';
  return h;
}

/* To-dos */
function vTodos(){
  var now=NOW(),h=topbar("To-dos","RSVPs, sign-ups and payments pulled from club emails.");
  if(S.dbState==="none") return h+emptyBoard();
  var list=S.todos.filter(function(t){return matchKid(t.kid||"both")});
  var counts={open:list.filter(function(t){return !t.done}).length,done:list.filter(function(t){return t.done}).length};
  h+='<div class="toolbar"><div class="seg" role="group" aria-label="Filter">'+[["open","Open ("+counts.open+")"],["done","Done ("+counts.done+")"],["all","All"]].map(function(o){return '<button data-tf="'+o[0]+'" aria-pressed="'+(UI.todoFilter===o[0])+'">'+o[1]+'</button>'}).join("")+'</div></div>';
  if(UI.todoFilter==="open") list=list.filter(function(t){return !t.done});
  if(UI.todoFilter==="done") list=list.filter(function(t){return t.done});
  if(!list.length) return h+'<p class="empty">'+(UI.todoFilter==="open"?"Nothing open. Nice.":"Nothing here yet.")+'</p>';
  var groups=[["Overdue",[]],["Due this week",[]],["Later",[]],["No deadline",[]],["Done",[]]];
  var wkEnd=addDays(monday(now),7);
  list.slice().sort(todoSort).forEach(function(t){
    var d=todoDue(t);
    if(t.done)groups[4][1].push(t);
    else if(!d)groups[3][1].push(t);
    else if(d<now)groups[0][1].push(t);
    else if(d<wkEnd)groups[1][1].push(t);
    else groups[2][1].push(t);
  });
  groups.forEach(function(g){if(g[1].length)h+='<div class="week-h">'+g[0]+'</div><div style="display:grid;gap:8px">'+g[1].map(todoRow).join("")+'</div>'});
  return h;
}

/* Clubs */
function vClubs(){
  var now=NOW(),h=topbar("Clubs","Who sends what, and where to answer.");
  if(S.dbState==="none") return h+emptyBoard();
  var evs=allEvents();
  var cs=S.clubs.filter(function(c){return UI.kid==="all"||(c.kids||[]).indexOf(UI.kid)>=0});
  if(!cs.length) return h+'<p class="empty">No clubs yet.</p>';
  h+='<div class="clubs">'+cs.map(function(c){
    var next=evs.find(function(e){return e.club===c.id&&e._e>now&&e.status!=="cancelled"});
    var rr=S.routine.filter(function(r){return r.club===c.id});
    var row=function(k,v){return v?'<dt>'+k+'</dt><dd>'+v+'</dd>':''};
    return '<article class="panel club"><div><h3>'+crest(clubLogo(c.id),"md")+esc(c.name)+'</h3><div class="sport">'+esc(c.sport||'')+(c.team?' · '+esc(c.team):'')+'</div></div>'+
      '<div class="toolbar">'+(c.kids||[]).map(kidChip).join("")+'</div>'+
      '<dl class="kv">'+
        row("Weekly",rr.length?rr.map(function(r){return esc(["","Mon","Tue","Wed","Thu","Fri","Sat","Sun"][r.day])+(r.start?' '+esc(r.start):'')+' · '+esc(r.place||'')}).join("<br>"):'')+
        row("Next",next?'<a href="#" data-open="'+esc(next.id)+'">'+esc(fDay.format(next._s))+' · '+esc(next.title)+'</a>':'<span class="note">Nothing scheduled</span>')+
        row("Replies via",esc(c.system||''))+
        row("Contact",c.contact?esc(c.contact)+'<button class="copy" data-copy="'+esc(c.contact)+'">Copy</button>':'')+
        row("Website",c.web?'<a href="'+esc(c.web)+'" target="_blank" rel="noopener">'+esc(c.web.replace(/^https?:\/\/(www\.)?/,''))+'</a>':'')+
        row("Fees",esc(c.fees||''))+
        (function(){var n=evs.filter(function(e){return e.club===c.id&&e.status==="tentative"&&e._e>now}).length;return n?row("Season",'<button class="copy" style="padding:0" data-act="fixtures" data-club="'+esc(c.id)+'">'+n+' possible match days</button>'):''})()+
      '</dl>'+(c.notes?'<p class="note" style="margin:0">'+esc(c.notes)+'</p>':'')+'</article>';
  }).join("")+'</div>';
  return h;
}

/* ---------- Timetable: school & work (kept off the sports calendar) ---------- */
var PEOPLE={};
var PCOL={};KIDL.concat(ADL).forEach(function(p){PEOPLE[p.id]={name:p.name};PCOL[p.id]=(p.kind==="kid"?"var(--k":"var(--a")+p.slot+")"});
var TTKIND={school:"School",work:"Work",other:"Other"};
var IMP=[],IMPROWS=[];
function pChip(p){return '<span class="kid k-'+esc(PEOPLE[p]?p:"both")+'">'+esc(PEOPLE[p]?PEOPLE[p].name:p)+'</span>'}
function inBreak(person,day){var d=ymd(day);return S.breaks.find(function(b){return (!b.who||!b.who.length||b.who.indexOf(person)>=0)&&b.from&&d>=b.from&&d<=(b.to||b.from)})||null}
/* all slots for one person on one day: weekly ones (unless a school break) plus dated ones (shifts) */
function slotsFor(person,day){
  var dow=isoDow(day),d=ymd(day),br=inBreak(person,day);
  return S.timetable.filter(function(s){
    if(s.person!==person)return false;
    if(s.date)return s.date===d;
    if(s.day!==dow)return false;
    if(s.from&&d<s.from)return false; if(s.to&&d>s.to)return false;
    if(br&&s.kind==="school")return false;
    return true;
  }).sort(function(a,b){return (a.start||"").localeCompare(b.start||"")});
}
function span(list){if(!list.length)return null;var s=list.reduce(function(m,x){return x.start&&x.start<m?x.start:m},"99:99"),e=list.reduce(function(m,x){return x.end&&x.end>m?x.end:m},"00:00");return s==="99:99"?null:{s:s,e:e}}
/* Up next: one quiet line under each day heading */
function ttLine(d){
  if(!S.timetable.length&&!S.breaks.length)return "";
  var parts=[];
  KID_IDS.forEach(function(k){
    if(!matchKid(k))return;
    var br=inBreak(k,d);
    var sch=slotsFor(k,d).filter(function(s){return s.kind==="school"});
    if(br&&isoDow(d)<6){parts.push('<span><i class="dot" style="background:'+PCOL[k]+'"></i><b>'+esc(PEOPLE[k].name)+'</b> '+esc(br.label||"School holiday")+'</span>');return}
    var sp=span(sch);if(!sp)return;
    var notes=sch.filter(function(s){return s.note&&slotType(s)==="lesson"}).map(function(s){return String(s.label||"").replace(/\s*\([^)]*\)\s*$/,"")+': '+s.note.replace(/\s*·\s*/g,", ")});
    parts.push('<span><i class="dot" style="background:'+PCOL[k]+'"></i><b>'+esc(PEOPLE[k].name)+'</b> school '+sp.s+'–'+sp.e+(notes.length?' · '+esc(notes.join("; ")):'')+'</span>');
  });
  ADULT_IDS.forEach(function(p){
    var w=slotsFor(p,d).filter(function(s){return s.date&&s.kind==="work"});
    if(w.length)parts.push('<span><i class="dot" style="background:'+PCOL[p]+'"></i><b>'+esc(PEOPLE[p].name)+'</b> working '+w.map(function(s){return esc((s.label&&s.label!=="Work"?s.label+' ':'')+s.start+'–'+s.end)}).join(", ")+'</span>');
  });
  if(!parts.length)return "";
  return '<button class="ttline" data-act="tt-goto" title="Open School & work">'+parts.join("")+'</button>';
}
/* Week: background bands for school, thin bars for work */
function layerItems(d){
  var out=[];
  KID_IDS.forEach(function(k){if(!matchKid(k))return;var sp=span(slotsFor(k,d).filter(function(s){return s.kind==="school"}));if(sp)out.push({p:k,type:"school",s:parseLocal(ymd(d)+"T"+sp.s),e:parseLocal(ymd(d)+"T"+sp.e)})});
  ADULT_IDS.forEach(function(p){slotsFor(p,d).filter(function(s){return s.kind==="work"&&s.start&&s.end}).forEach(function(s){out.push({p:p,type:"work",label:s.label,s:parseLocal(ymd(d)+"T"+s.start),e:parseLocal(ymd(d)+"T"+s.end)})})});
  return out;
}
function layerHtml(d,h0,h1,hpx){
  var h='';
  layerItems(d).forEach(function(x){
    var a=Math.max(h0,x.s.getHours()+x.s.getMinutes()/60),b=Math.min(h1,x.e.getHours()+x.e.getMinutes()/60);if(b<=a)return;
    var top=((a-h0)*hpx).toFixed(1),ht=((b-a)*hpx).toFixed(1),tip=PEOPLE[x.p].name+' · '+(x.type==="school"?'school':(x.label||'work'))+' '+hm(x.s)+'–'+hm(x.e);
    if(x.type==="school"){var ln=laneOf(x.p);h+='<div class="band" style="top:'+top+'px;height:'+ht+'px;left:calc('+ln[0]+'% + 2px);width:calc('+ln[1]+'% - 4px)" title="'+esc(tip)+'" data-tip="'+esc(tip)+'">School '+hm(x.s)+'–'+hm(x.e)+'</div>'}
    else h+='<div class="wbar '+x.p+'" style="top:'+top+'px;height:'+ht+'px;right:'+(1+6*Math.max(0,ADULT_IDS.indexOf(x.p)))+'px" title="'+esc(tip)+'" data-tip="'+esc(tip)+'"></div>';
  });
  return h;
}
var BUSICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="13" height="13"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 10h16M8 21v-2M16 21v-2M7.5 14h.01M16.5 14h.01"/></svg>';
function slotType(s){var l=String(s.label||"");if(/^(bus|transport)/i.test(l))return "bus";if(/^lunch/i.test(l))return "lunch";if(s.kind==="work")return "work";return "lesson"}
function hmToMin(t){var m=/^(\d{1,2}):(\d{2})/.exec(t||"");return m?(+m[1])*60+(+m[2]):null}
function ttRange(p,days){var lo=24*60,hi=0;days.forEach(function(d){slotsFor(p,d).forEach(function(s){var a=hmToMin(s.start),b=hmToMin(s.end);if(a!=null)lo=Math.min(lo,a);if(b!=null)hi=Math.max(hi,b)})});if(hi===0){lo=8*60;hi=15*60}return [Math.floor(lo/60),Math.min(24,Math.ceil(hi/60))]}
function ttBlock(s,top,ht){
  var t=slotType(s),compact=ht<58,tiny=ht<42;
  var lab=esc(s.label||TTKIND[s.kind]||'');
  var tm=esc(s.start||'')+(s.end?'–'+esc(s.end):'');
  var inner=tiny?'<span class="l1">'+(t==="bus"?BUSICON:'')+'<b>'+lab+'</b> <i>'+(t==="bus"?esc(s.start||''):tm)+'</i></span>':
    '<span class="tt-t">'+(t==="bus"?BUSICON:'')+tm+'</span><b>'+lab+'</b>'+(!compact&&s.place?'<span class="tt-p">'+esc(s.place)+'</span>':'')+(!compact&&s.note&&ht>58?'<span class="tt-n">'+esc(s.note)+'</span>':'');
  return '<button class="tb '+t+(s.date?' dated':'')+'" style="top:'+top.toFixed(1)+'px;height:'+Math.max(14,ht-2).toFixed(1)+'px" '+(S.canWrite?'data-act="tt-edit" data-id="'+esc(s.id)+'"':'data-tip="'+esc(ttTip(s))+'"')+' title="'+esc(ttTip(s))+'">'+inner+'</button>';
}
/* desktop: a week grid with real time proportions */
function ttGrid(p,days,now,compact){
  var r=ttRange(p,days),h0=r[0],h1=r[1];
  var vw=(main&&main.clientWidth)||window.innerWidth||1200;
  if(!compact&&(vw-60)/days.length<120)compact=true;
  var avail=(window.innerHeight||800)-(isPhone()?330:250);
  var hpx=Math.max(compact?28:36,Math.min(compact?48:60,avail/(h1-h0))),H=(h1-h0)*hpx;
  var head='<div class="ttg-row ttg-head" style="--n:'+days.length+'"><div></div>'+days.map(function(d){return '<button class="'+(sameDay(d,now)?'today':'')+'" data-act="tt-goday" data-d="'+ymd(d)+'"><b>'+esc(compact?fW.format(d).slice(0,2):fW.format(d))+'</b> <span>'+d.getDate()+(compact?'':' '+esc(fM.format(d)))+'</span></button>'}).join("")+'</div>';
  var hours='';for(var hr=h0;hr<h1;hr++)hours+='<span style="top:'+((hr-h0)*hpx)+'px">'+String(hr).padStart(2,"0")+':00</span>';
  var cols=days.map(function(d){
    var br=inBreak(p,d),c='';
    for(var hr=h0+1;hr<h1;hr++)c+='<div class="ttg-line" style="top:'+((hr-h0)*hpx)+'px"></div>';
    if(br&&(isKid(p))&&isoDow(d)<6)c+='<div class="ttg-break"><span>'+esc(br.label||"School holiday")+'</span></div>';
    slotsFor(p,d).forEach(function(s){var a=hmToMin(s.start),b=hmToMin(s.end);if(a==null||b==null)return;c+=compact?ttMini(s,(a/60-h0)*hpx,(b-a)/60*hpx):ttBlock(s,(a/60-h0)*hpx,(b-a)/60*hpx)});
    if(sameDay(d,now)){var nh=now.getHours()+now.getMinutes()/60;if(nh>h0&&nh<h1)c+='<div class="nowline" style="top:'+((nh-h0)*hpx).toFixed(1)+'px"></div>'}
    return '<div class="ttg-col'+(sameDay(d,now)?' today':'')+'" style="height:'+H+'px">'+c+'</div>';
  }).join("");
  return '<section class="ttg '+esc(p)+(compact?' compact':'')+'" aria-label="Week timetable"><div class="ttg-in" style="--n:'+days.length+'">'+head+'<div class="ttg-row" style="--n:'+days.length+'"><div class="ttg-hours" style="height:'+H+'px">'+hours+'</div>'+cols+'</div></div></section>';
}
/* phone: pick a day, then a clean timeline list */
function ttTip(s){return (s.label||'')+' · '+(s.start||'')+'–'+(s.end||'')+(s.place?' · '+s.place:'')+(s.note?' · '+s.note:'')}
function ttMini(s,top,ht){var t=slotType(s);return '<button class="tb mini '+t+(s.date?' dated':'')+'" style="top:'+top.toFixed(1)+'px;height:'+Math.max(12,ht-2).toFixed(1)+'px" '+(S.canWrite?'data-act="tt-edit" data-id="'+esc(s.id)+'"':'data-tip="'+esc(ttTip(s))+'"')+' title="'+esc(ttTip(s))+'">'+(t==="bus"?BUSICON:'<b>'+esc(t==="work"?(s.start+'–'+s.end):ttCode(s.label))+'</b>')+'</button>'}
function ttDayList(p,days,now){
  if(!UI.ttDay)UI.ttDay=sod(now);
  var sd=UI.ttDay;
  if(!days.some(function(d){return sameDay(d,sd)})){days=[];for(var i=0;i<7;i++)days.push(addDays(monday(sd),i))}
  var strip='<div class="dstrip" style="grid-template-columns:repeat('+days.length+',minmax(0,1fr))" role="group" aria-label="Pick a day">'+days.map(function(d){
    var n=slotsFor(p,d).length;
    return '<button data-act="tt-day" data-d="'+ymd(d)+'" aria-pressed="'+sameDay(d,sd)+'" class="'+(sameDay(d,now)?'today':'')+'">'+fW.format(d).slice(0,2)+'<b>'+d.getDate()+'</b><span class="dd">'+(n?'<i style="background:'+PCOL[p]+'"></i>':'')+'</span></button>';
  }).join("")+'</div>';
  var sl=slotsFor(p,sd),br=inBreak(p,sd);
  var list=(br&&(isKid(p))&&isoDow(sd)<6?'<div class="ttg-break inline"><span>'+esc(br.label||"School holiday")+'</span></div>':'')+
    (sl.length?sl.map(function(s){var t=slotType(s);return '<button class="trow '+t+(s.date?' dated':'')+'" data-act="tt-edit" data-id="'+esc(s.id)+'"'+(S.canWrite?'':' disabled')+'><span class="trow-t"><b>'+esc(s.start||'')+'</b><i>'+esc(s.end||'')+'</i></span><span class="trow-m"><b>'+(t==="bus"?BUSICON:'')+esc(s.label||TTKIND[s.kind]||'')+'</b>'+((s.place||s.note)?'<span>'+esc([s.place,s.note].filter(Boolean).join(' · '))+'</span>':'')+'</span></button>'}).join(""):(br?'':'<p class="empty">Nothing on this day.</p>'));
  return strip+'<section class="tday '+esc(p)+'"><h2 class="fday'+(sameDay(sd,now)?' today':'')+'">'+esc(fLong.format(sd))+'</h2>'+list+'</section>';
}
function ttCode(lbl){var m=/\(([^)]+)\)\s*$/.exec(lbl||"");if(m){return m[1].split(/[ ,]/)[0]}return String(lbl||"").split(/[\s·]/)[0]}
function ttStep(n){
  var v=UI.ttView,d=UI.ttDay||sod(NOW());
  if(v==="month")UI.ttDay=new Date(d.getFullYear(),d.getMonth()+n,1);
  else if(v==="week")UI.ttDay=addDays(d,7*n);
  else{var nd=addDays(d,n);if(!ttShowWeekend(UI.ttPerson,monday(nd))&&isoDow(nd)>5)nd=addDays(nd,n>0?8-isoDow(nd):5-isoDow(nd));UI.ttDay=nd}
}
function ttShowWeekend(p,ws){return [5,6].some(function(i){return slotsFor(p,addDays(ws,i)).length})}
function ttBreaksIn(p,a,b){var A=ymd(a),B=ymd(b);return S.breaks.filter(function(x){return (!x.who||!x.who.length||x.who.indexOf(p)>=0)&&x.from<=B&&(x.to||x.from)>=A})}
function shortHM(t){var m=/^(\d{1,2}):(\d{2})/.exec(t||"");if(!m)return t||"";return String(+m[1])+(m[2]==="00"?"":":"+m[2])}
function ttmSpan(a,b){return '<span class="ttm-sh"><span class="lg">'+esc(a)+'–'+esc(b)+'</span><span class="sm">'+esc(String(+a.slice(0,2)))+'–'+esc(String(+b.slice(0,2)))+'</span></span>'}
function ttMonth(p,now){
  var d0=UI.ttDay,first=new Date(d0.getFullYear(),d0.getMonth(),1),start=monday(first),kid=isKid(p);
  var h='<div class="ttm '+esc(p)+'" role="grid">'+["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(function(x){return '<div class="dow">'+x+'</div>'}).join("");
  for(var i=0;i<42;i++){
    var d=addDays(start,i);if(i===35&&d.getMonth()!==first.getMonth())break;
    var sl=slotsFor(p,d),br=inBreak(p,d),out=d.getMonth()!==first.getMonth(),c='';
    if(br&&kid&&isoDow(d)<6)c='<span class="ttm-br">'+esc(br.label||"Holiday")+'</span>';
    else if(sl.length){
      var main=sl.filter(function(s){var t=slotType(s);return t!=="bus"&&t!=="lunch"});
      var sp=span(main.length?main:sl);
      if(isAdult(p)){c=sl.filter(function(s){return s.kind==="work"}).map(function(s){return ttmSpan(s.start,s.end)}).join("")}
      else if(sp)c=ttmSpan(sp.s,sp.e);
      var notes=sl.filter(function(s){return s.note&&!/^home about/i.test(s.note)}).map(function(s){return s.note.split("·")[0].trim()});
      if(notes.length)c+='<span class="ttm-n">'+esc(notes[0])+'</span>';
    }
    h+='<button class="ttm-d'+(out?' out':'')+(sameDay(d,now)?' today':'')+(sl.length&&!br?' has':'')+'" data-act="tt-goday" data-d="'+ymd(d)+'" aria-label="'+esc(fLong.format(d))+'"><b>'+d.getDate()+'</b>'+c+'</button>';
  }
  return h+'</div>';
}
function vTimetable(){
  var now=NOW(),phone=isPhone();
  var p=UI.ttPerson;if(!PEOPLE[p])p=UI.ttPerson=FIRSTP;
  if(!UI.ttView)UI.ttView=phone?"day":"week";
  if(!UI.ttDay)UI.ttDay=sod(now);
  var v=UI.ttView,d=UI.ttDay,ws=monday(d);
  var days=[];for(var i=0;i<7;i++)days.push(addDays(ws,i));
  var show=ttShowWeekend(p,ws)?days:days.slice(0,5);
  var sub=v==="month"?esc(fMonth.format(d)):v==="week"?'Week '+isoWeek(ws)+' · '+esc(fDay.format(ws))+' – '+esc(fDay.format(addDays(ws,6))):esc(fLong.format(d))+' · week '+isoWeek(d);
  var h=topbar("School & work",sub,true);
  if(S.dbState==="none") return h+emptyBoard();
  var unit=v==="month"?"month":v==="week"?"week":"day";
  var isNow=v==="month"?(d.getMonth()===now.getMonth()&&d.getFullYear()===now.getFullYear()):v==="week"?sameDay(ws,monday(now)):sameDay(d,now);
  h+='<div class="tt-ctrl"><div class="seg tt-who" role="group" aria-label="Whose timetable">'+Object.keys(PEOPLE).map(function(k){return '<button data-act="tt-p" data-p="'+k+'" aria-pressed="'+(p===k)+'" style="--pc:'+PCOL[k]+'"><i class="dot" style="background:'+PCOL[k]+'"></i>'+esc(PEOPLE[k].name)+'</button>'}).join("")+'</div>'+
    '<button class="btn icon sm" data-act="br-open" title="School holidays" aria-label="School holidays">'+ICON.calendar+'</button>'+(S.canWrite?'<button class="btn primary sm tt-addbtn" data-act="tt-add">'+ICON.plus+'<span>Add slots</span></button>':'')+'</div>';
  h+='<div class="tt-ctrl"><div class="seg tt-view" role="group" aria-label="View">'+[["day","Day"],["week","Week"],["month","Month"]].map(function(o){return '<button data-act="tt-v" data-v="'+o[0]+'" aria-pressed="'+(v===o[0])+'">'+o[1]+'</button>'}).join("")+'</div>'+
    '<span class="spacer"></span><button class="btn icon sm" data-act="tt-prev" aria-label="Previous '+unit+'">'+ICON.left+'</button><button class="btn sm" data-act="tt-today"'+(isNow?' disabled':'')+'>Today</button><button class="btn icon sm" data-act="tt-next" aria-label="Next '+unit+'">'+ICON.right+'</button></div>';
  /* a slim holiday notice for what's on screen */
  var rngA=v==="month"?new Date(d.getFullYear(),d.getMonth(),1):v==="week"?ws:d, rngB=v==="month"?new Date(d.getFullYear(),d.getMonth()+1,0):v==="week"?addDays(ws,6):d;
  if(isKid(p)){var bs=ttBreaksIn(p,rngA,rngB);if(bs.length)h+='<p class="tt-hol">'+bs.map(function(b){return '<b>'+esc(b.label||"Holiday")+'</b> '+esc(fDay.format(parseLocal(b.from)))+(b.to&&b.to!==b.from?' – '+esc(fDay.format(parseLocal(b.to))):'')}).join(" · ")+' · no school</p>'}
  var any=S.timetable.some(function(s){return s.person===p});
  if(!any) return h+'<div class="panel"><div class="panel-b"><b>No timetable for '+esc(PEOPLE[p].name)+' yet.</b><span class="note">'+(isAdult(p)?'Use “Add slots” with a screenshot of the roster, or add each shift by hand.':'Use “Add slots” to read a photo of the schedule, or add slots one by one.')+'</span></div></div>';
  if(v==="month")h+=ttMonth(p,now);
  else if(v==="week")h+=ttGrid(p,show,now,phone);
  else h+=ttDayList(p,show,now);
  return h;
}
function openClub(id){
  var c=S.clubs.find(function(x){return x.id===id});if(!c)return;
  drawerEventId=null;drawerRoutine=null;drawerBreaks=false;
  var now=NOW(),evs=allEvents();
  var next=evs.filter(function(e){return e.club===c.id&&e._e>now&&e.status!=="cancelled"&&e.status!=="tentative"}).slice(0,3);
  var rr=S.routine.filter(function(r){return r.club===c.id}).sort(function(a,b){return a.day-b.day});
  var tent=evs.filter(function(e){return e.club===c.id&&e.status==="tentative"&&e._e>now}).length;
  var row=function(k,v){return v?'<dt>'+k+'</dt><dd>'+v+'</dd>':''};
  var b='<div class="toolbar">'+(c.kids||[]).map(kidChip).join("")+'<span class="tag">'+esc(c.sport||'')+(c.team?' · '+esc(c.team):'')+'</span></div>'+
    '<dl class="detail">'+
      row("Weekly",rr.length?rr.map(function(r){return esc(DOWN[r.day].slice(0,3))+(r.start?' '+esc(r.start)+(r.end?'–'+esc(r.end):''):'')+' · '+esc(r.place||'')+(r.kid&&c.kids&&c.kids.length>1?' ('+esc(KIDS[r.kid]?KIDS[r.kid].name:'')+')':'')}).join("<br>"):'')+
      row("Coming up",next.length?next.map(function(e){return '<button class="linkish" data-open="'+esc(e.id)+'">'+esc(fDay.format(e._s))+' · '+esc(e.short||e.title)+'</button>'}).join("<br>"):'<span class="note">Nothing scheduled</span>')+
      row("Replies via",esc(c.system||''))+
      row("Contact",c.contact?'<a href="mailto:'+esc(c.contact)+'">'+esc(c.contact)+'</a><button class="copy" data-copy="'+esc(c.contact)+'">Copy</button>':'')+
      row("Website",c.web?'<a href="'+esc(c.web)+'" target="_blank" rel="noopener">'+esc(c.web.replace(/^https?:\/\/(www\.)?/,''))+'</a>':'')+
      row("Fees",esc(c.fees||''))+
      row("Season",tent?'<button class="linkish" data-act="fixtures" data-club="'+esc(c.id)+'">'+tent+' possible match days</button>':'')+
    '</dl>'+(c.notes?'<p class="note" style="margin:0">'+esc(c.notes)+'</p>':'');
  showDrawer(crest(clubLogo(c.id),"md")+esc(c.name),b);
}
function openBreaks(refresh){
  drawerEventId=null;drawerRoutine=null;drawerBreaks=true;
  var brs=S.breaks.slice().sort(function(a,b){return (a.from||"").localeCompare(b.from||"")});
  var b='<p class="note" style="margin:0">Days with no school. The kids’ school slots are hidden on these days.</p>'+
    (brs.length?'<div>'+brs.map(function(x){return '<div class="slotline"><span class="t">'+esc(fDay.format(parseLocal(x.from)).split(" ").slice(1).join(" "))+'</span><div><div class="what"><b>'+esc(x.label||"Holiday")+'</b>'+(x.who&&x.who.length?x.who.map(pChip).join(""):'')+'</div><div class="where">'+esc(fDay.format(parseLocal(x.from)))+(x.to&&x.to!==x.from?' – '+esc(fDay.format(parseLocal(x.to))):'')+(x.note?' · '+esc(x.note):'')+(S.canWrite?' <button class="copy" data-act="br-del" data-id="'+esc(x.id)+'">Remove</button>':'')+'</div></div></div>'}).join("")+'</div>':'<p class="empty">None added yet.</p>')+
    (S.canWrite?'<div class="cancelbox"><b>Add a holiday or day off school</b><label class="lbl" for="br-label">Name</label><input id="br-label" placeholder="e.g. Jullov" maxlength="60"><div class="row2"><div><label class="lbl" for="br-from">From</label><input id="br-from" type="date"></div><div><label class="lbl" for="br-to">To</label><input id="br-to" type="date"></div></div><div class="toolbar">'+KIDL.map(function(k){return '<label class="check"><input type="checkbox" data-brk="'+esc(k.id)+'" checked>'+esc(k.name)+'</label>'}).join("")+'<span class="spacer"></span><button class="btn primary" data-act="br-add">Add</button></div></div>':'');
  showDrawer("School holidays",b);
}
function openSlot(id,day){
  drawerEventId=null;drawerRoutine=null;drawerBreaks=false;IMP=[];IMPROWS=[];
  var s=id?S.timetable.find(function(x){return x.id===id}):null;
  var p=s?s.person:UI.ttPerson,kind=s?s.kind:((isAdult(p))?"work":"school"),rep=s&&s.date?"date":"weekly";
  var sel=function(a,b){return a===b?' selected':''},v=function(k){return s&&s[k]!=null?esc(s[k]):""};
  var b='<form class="form" id="slotForm"'+(s?' data-id="'+esc(s.id)+'"':'')+'>'+
    '<div class="row"><label for="s-person">Who<select id="s-person">'+Object.keys(PEOPLE).map(function(k){return '<option value="'+k+'"'+sel(p,k)+'>'+PEOPLE[k].name+'</option>'}).join("")+'</select></label>'+
    '<label for="s-kind">Type<select id="s-kind">'+Object.keys(TTKIND).map(function(k){return '<option value="'+k+'"'+sel(kind,k)+'>'+TTKIND[k]+'</option>'}).join("")+'</select></label></div>'+
    (!s&&S.sample?'<div class="quick"><div class="quick-h">'+ICON.spark+'<div><b>From a screenshot, photo or text</b><span class="note">Claude reads it and lists the slots for you to check before anything is saved. For a work roster it keeps only booked shifts; shifts on the same dates are replaced. On a computer you can also paste a screenshot here.</span></div></div>'+
      '<textarea id="i-text" rows="3" maxlength="8000" placeholder="Paste the schedule or roster text (optional if you add a photo)"></textarea>'+
      '<div class="att-row"><label class="btn" for="i-file">'+ICON.clip+'Photo or screenshot</label><input id="i-file" type="file" accept="image/*" multiple hidden><button class="btn primary" type="button" data-act="tt-read">'+ICON.spark+'Read it</button></div><div class="att-list" id="i-files"></div><p class="fillmsg" id="i-msg" hidden></p></div>'+
      '<div id="i-rows"></div><div class="or">Or add one by hand</div>':'')+
    '<label for="s-label">What<input id="s-label" maxlength="60" placeholder="e.g. Maths (MA), PE (IDH), Evening shift" value="'+v("label")+'"></label>'+
    '<label for="s-rep">Repeats<select id="s-rep"><option value="weekly"'+sel(rep,"weekly")+'>Every week</option><option value="date"'+sel(rep,"date")+'>One date only (a shift)</option></select></label>'+
    '<label for="s-day" id="s-dayw"'+(rep==="weekly"?'':' hidden')+'>Day<select id="s-day">'+[1,2,3,4,5,6,7].map(function(n){return '<option value="'+n+'"'+sel(s?s.day:(day||isoDow(NOW())),n)+'>'+DOWN[n]+'</option>'}).join("")+'</select></label>'+
    '<label for="s-date" id="s-datew"'+(rep==="date"?'':' hidden')+'>Date<input id="s-date" type="date" value="'+(s&&s.date?esc(s.date):ymd(NOW()))+'"></label>'+
    '<div class="row"><label for="s-start">Start<input id="s-start" type="time" value="'+v("start")+'" required></label><label for="s-end">End<input id="s-end" type="time" value="'+v("end")+'" required></label></div>'+
    '<label for="s-place">Where<input id="s-place" maxlength="80" value="'+v("place")+'"></label>'+
    '<label for="s-note">Reminder<input id="s-note" maxlength="80" placeholder="e.g. Gym clothes" value="'+v("note")+'"></label>'+
    '<p class="note" id="s-err" hidden></p>'+
    '<div class="toolbar"><button class="btn primary" type="submit">'+(s?'Save':'Add')+'</button>'+(s?'<button class="btn danger" type="button" data-act="tt-del" data-id="'+esc(s.id)+'">Delete</button>':'')+'<button class="btn" type="button" data-act="close">Cancel</button></div></form>';
  showDrawer(s?"Edit slot":"Add slots",b);
}
function saveSlot(){
  var f=document.getElementById("slotForm"),id=f.dataset.id,g=function(k){var e=document.getElementById(k);return e?e.value.trim():""},err=document.getElementById("s-err");
  if(!S.db)return;
  var doc={person:g("s-person"),kind:g("s-kind"),label:g("s-label"),start:g("s-start"),end:g("s-end"),place:g("s-place"),note:g("s-note"),updatedAt:new Date().toISOString()};
  if(!/^\d{2}:\d{2}$/.test(doc.start)||!/^\d{2}:\d{2}$/.test(doc.end)){err.hidden=false;err.textContent="Add a start and end time.";return}
  if(g("s-rep")==="weekly"){doc.day=+g("s-day");doc.date=null}else{doc.date=g("s-date");doc.day=null;if(!/^\d{4}-\d{2}-\d{2}$/.test(doc.date)){err.hidden=false;err.textContent="Pick a date.";return}}
  var nid=id||("tt-"+doc.person+"-"+Date.now().toString(36));
  (id?S.db.doc("timetable/"+id).update(doc):S.db.doc("timetable/"+nid).set(doc)).then(function(){UI.ttPerson=doc.person;saveUI();closeDrawer();toast("Saved")},writeFail);
}
function delSlot(id){
  var btn=drawerRoot.querySelector('[data-act="tt-del"]');
  if(btn&&btn.dataset.confirm!=="1"){btn.dataset.confirm="1";btn.textContent="Tap again to delete";return}
  S.db.doc("timetable/"+id).delete().then(function(){closeDrawer();toast("Deleted")},writeFail);
}
function addBreak(){
  var l=document.getElementById("br-label").value.trim(),f=document.getElementById("br-from").value,t=document.getElementById("br-to").value||f;
  if(!f){toast("Pick the first day");return}
  var who=[];drawerRoot.querySelectorAll("[data-brk]").forEach(function(c){if(c.checked)who.push(c.dataset.brk)});
  S.db.doc("breaks/br-"+f.replace(/-/g,"")+"-"+Date.now().toString(36).slice(-4)).set({label:l||"School holiday",from:f,to:t<f?f:t,who:who,updatedAt:new Date().toISOString()}).then(function(){toast("Added")},writeFail);
}
function delBreak(id){S.db.doc("breaks/"+id).delete().then(function(){toast("Removed")},writeFail)}
/* read a schedule from a photo or pasted text */
function openImport(){
  drawerEventId=null;drawerRoutine=null;IMP=[];IMPROWS=[];
  var p=UI.ttPerson;
  var b='<div class="form"><div class="row"><label for="i-person">Whose<select id="i-person">'+Object.keys(PEOPLE).map(function(k){return '<option value="'+k+'"'+(k===p?' selected':'')+'>'+PEOPLE[k].name+'</option>'}).join("")+'</select></label>'+
    '<label for="i-kind">Type<select id="i-kind"><option value="school"'+((isAdult(p))?'':' selected')+'>School</option><option value="work"'+((isAdult(p))?' selected':'')+'>Work / shifts</option></select></label></div>'+
    '<div class="quick"><div class="quick-h">'+ICON.spark+'<div><b>Screenshot, photo or text of the schedule</b><span class="note">Claude reads it and lists the slots for you to check before anything is saved. For a work roster it keeps only booked shifts; shifts on the same dates are replaced. On a computer you can also paste a screenshot here.</span></div></div>'+
    '<textarea id="i-text" rows="3" maxlength="8000" placeholder="Paste the schedule or roster text (optional if you add a photo)"></textarea>'+
    '<div class="att-row"><label class="btn" for="i-file">'+ICON.clip+'Photo or screenshot</label><input id="i-file" type="file" accept="image/*" multiple hidden><button class="btn primary" type="button" data-act="tt-read">'+ICON.spark+'Read it</button></div><div class="att-list" id="i-files"></div><p class="fillmsg" id="i-msg" hidden></p></div>'+
    '<div id="i-rows"></div></div>';
  showDrawer((isAdult(p))?"Add shifts":"Read a schedule",b);
}
function addImp(files){Array.prototype.forEach.call(files||[],function(f){if(/^image\//.test(f.type))IMP.push(f)});var el=document.getElementById("i-files");if(el)el.innerHTML=IMP.map(function(f){return '<span class="att-chip">'+ICON.file+'<span>'+esc(f.name||"Photo")+'</span></span>'}).join("")}
function readSchedule(){
  var fv=function(a,b){var e=document.getElementById(a)||document.getElementById(b);return e?e.value:""};
  var msg=document.getElementById("i-msg"),txt=document.getElementById("i-text").value.trim(),p=fv("i-person","s-person"),kind=fv("i-kind","s-kind");if(kind!=="work")kind="school";
  var imgs=S.sampleImg?IMP.filter(function(f){return !S.sampleImg.mediaTypes||S.sampleImg.mediaTypes.indexOf(f.type)>=0}).slice(0,S.sampleImg.maxCount||4):[];
  if(!txt&&!imgs.length){msg.hidden=false;msg.className="fillmsg err";msg.textContent="Add a photo or paste the text first.";return}
  var now=NOW();
  var prompt='Read this '+(kind==="school"?'school timetable (Swedish primary school; subjects may be abbreviations like MA, SV, EN, SO, NO, TK, IDH, BL, MU, SL)':'work roster / shift schedule')+' for '+PEOPLE[p].name+'. Today is '+ymd(now)+'.\n'+
    'Return ONLY JSON: {"slots":[{"day":1-7 or null,"date":"YYYY-MM-DD" or null,"start":"HH:MM","end":"HH:MM","label":"short English name followed by the official code from the schedule in parentheses, e.g. Maths (MA), Swedish (SV), English (EN), Social studies · Geography (SO/GE), Science & tech · Physics (NO/TK, FY), PE (IDH), Art (BL), Music (MU), Crafts (SL), Study time (Studietid); no code for Lunch or Transport; for rosters use the shift name","place":"room or site or empty","note":"short reminder, e.g. Gym clothes for PE, else empty"}]}\n'+
    'Use "day" (1=Monday … 7=Sunday) for a repeating weekly timetable, and "date" for rosters with specific dates. Work out each date from the day numbers, week numbers (e.g. v42) and month shown; dates are in the current school year around today.'+(kind==="work"?' This is a work roster: include ONLY booked or confirmed shifts (for example entries with a green tick, or with a workplace name). Skip availability, requests, open time ranges and anything marked with a clock or question icon. Put the workplace in "place" (if the name is cut off with "..." write only the visible part, without the dots) and use "Work" as the label unless the roster names the shift.':'')+' Include every block, in time order. If a block says a pupil is in one of several groups, label it e.g. "Maths or Crafts (MA / SL, by group)".'+
    (txt?'\n\nText:\n"""\n'+txt+'\n"""':'');
  msg.hidden=false;msg.className="fillmsg";msg.innerHTML='<span class="spin"></span><span>Reading the schedule…</span>';
  var opts={modelTier:"default",input:{kind:"slots",text:txt,person:p,slotKind:kind}};if(imgs.length)opts.images=imgs;
  S.sample.json(prompt,opts).then(function(r){
    var rows=(r&&r.slots)||[];
    IMPROWS=rows.filter(function(x){return /^\d{2}:\d{2}$/.test(x.start||"")&&/^\d{2}:\d{2}$/.test(x.end||"")&&(x.day||/^\d{4}-\d{2}-\d{2}$/.test(x.date||""))}).map(function(x){return {person:p,kind:kind,day:x.date?null:+x.day,date:x.date||null,start:x.start,end:x.end,label:String(x.label||"").slice(0,60),place:String(x.place||"").replace(/\s+\S*(\.\.\.|…)\s*$/,"").replace(/(\.\.\.|…)\s*$/,"").slice(0,80),note:String(x.note||"").slice(0,80)}});
    msg.className="fillmsg";msg.textContent=IMPROWS.length?"Found "+IMPROWS.length+" "+(kind==="work"?"shifts":"slots")+". Untick any that are wrong, then save.":"Couldn’t find any slots. Try a sharper photo, or add them by hand.";
    /* only offer to replace the weekly timetable when what was read IS a weekly timetable;
       a one-off dated item (a party, a trip) must never wipe the weekly lessons */
    var weeklyIn=IMPROWS.some(function(x){return !x.date});
    var has=weeklyIn&&S.timetable.some(function(s){return s.person===p&&s.kind===kind&&!s.date});
    var noun=kind==="work"?"shifts":"slots";
    document.getElementById("i-rows").innerHTML=IMPROWS.length?'<div class="imp-list">'+IMPROWS.map(function(x,i){return '<label class="imp-row"><input type="checkbox" checked data-imp="'+i+'"><div><b>'+esc(x.date?fDay.format(parseLocal(x.date)):DOWN[x.day])+' · '+esc(x.start)+'–'+esc(x.end)+'</b><span>'+esc(x.label)+(x.place?' · '+esc(x.place):'')+(x.note?' · '+esc(x.note):'')+'</span></div></label>'}).join("")+'</div>'+
      (has?'<label class="check"><input type="checkbox" id="i-replace" checked>Replace '+esc(PEOPLE[p].name)+'’s current weekly '+esc(TTKIND[kind].toLowerCase())+' slots</label>':'')+
      '<div class="imp-save"><button class="btn primary" type="button" data-act="tt-save-import">Save '+IMPROWS.length+' '+noun+'</button></div>':'';
    var ir=document.getElementById("i-rows");if(ir&&ir.scrollIntoView)try{ir.scrollIntoView({behavior:"smooth",block:"start"})}catch(e){}
  },function(e){msg.className="fillmsg err";msg.textContent=(e&&e.code==="rate_limited")?"Claude is busy. Try again in a minute.":"Couldn’t read that. Try again, or add slots by hand."});
}
function saveImport(){
  if(!S.db)return;
  var keep=IMPROWS.filter(function(x,i){var c=drawerRoot.querySelector('[data-imp="'+i+'"]');return c&&c.checked});
  if(!keep.length){toast("Nothing selected");return}
  var rp=document.getElementById("i-replace"),p=keep[0].person,kind=keep[0].kind,ps=[];
  if(rp&&rp.checked&&keep.some(function(x){return !x.date}))S.timetable.filter(function(s){return s.person===p&&s.kind===kind&&!s.date}).forEach(function(s){ps.push(S.db.doc("timetable/"+s.id).delete())});
  /* dated shifts: the new roster replaces whatever was stored for those same dates */
  var dates={};keep.forEach(function(x){if(x.date)dates[x.date]=1});
  S.timetable.filter(function(s){return s.person===p&&s.kind===kind&&s.date&&dates[s.date]}).forEach(function(s){ps.push(S.db.doc("timetable/"+s.id).delete())});
  var base=Date.now().toString(36);
  keep.forEach(function(x,i){x.updatedAt=new Date().toISOString();ps.push(S.db.doc("timetable/"+(x.date?"tt-"+p+"-"+x.date.replace(/-/g,"")+"-"+x.start.replace(":",""):"tt-"+p+"-"+base+"-"+i)).set(x))});
  Promise.all(ps).then(function(){UI.ttPerson=p;saveUI();
    var ds=keep.filter(function(x){return x.date}).map(function(x){return x.date}).sort();
    if(ds.length){UI.ttDay=parseLocal(ds[0]);if(UI.ttView==='day'&&!isPhone())UI.ttView='week'}
    closeDrawer();render();toast("Saved "+keep.length+(kind==="work"?" shifts":" slots")+(ds.length?" · showing "+fDay.format(UI.ttDay):""))},writeFail);
}

var VIEWFN={overview:vOverview,cal:function(){return UI.calView==="month"?vCalendar():vWeek(UI.calView)},calendar:vCalendar,agenda:vAgenda,week:vWeek,timetable:vTimetable,todos:vTodos,clubs:vClubs};
var raf=0;
function render(){if(raf)return;raf=requestAnimationFrame(function(){raf=0;doRender()})}
/* events saved without a club (e.g. added by hand) borrow the kid's club for the sport named in the title,
   so they still get the club logo; only in memory, nothing is written back */
var SPORTWORD={basketball:/\bbasket/i,handball:/\bhand(boll|ball)/i,volleyball:/\bvolley/i,swimming:/\b(sim|swim)/i};
function guessClub(e){
  if(!e||e.club||!e.kid||e.kid==="both")return "";
  var t=[e.title,e.short,e.notes].join(" "),mine=S.clubs.filter(function(c){return (c.kids||[]).indexOf(e.kid)>=0&&OWNCLUB[c.id]});
  var named=mine.filter(function(c){return [OWNCLUB[c.id],c.name,c.short].some(function(n){return n&&t.toLowerCase().indexOf(String(n).toLowerCase())>=0})});
  if(named.length===1)return named[0].id;
  var bySport=mine.filter(function(c){var re=SPORTWORD[CLUBSPORT[c.id]];return re&&re.test(t)});
  return bySport.length===1?bySport[0].id:"";
}
function doRender(){
  S.events.forEach(function(e){if(!e.club){var g=guessClub(e);if(g){e.club=g;e._clubGuessed=true}}});
  renderNav();
  var allLoaded=["events","todos","routine","clubs","meta"].every(function(k){return S.loaded[k]});
  if(S.dbState!=="none"&&!allLoaded){return}
  main.innerHTML=VIEWFN[UI.view]();
  if(drawerEventId) openEvent(drawerEventId,true);
  else if(drawerRoutine) openRoutine(drawerRoutine.rid,drawerRoutine.date,true);
  else if(drawerBreaks) openBreaks(true);
}

/* ---------- drawer ---------- */
var drawerRoot=document.getElementById("drawerRoot"),drawerEventId=null,drawerRoutine=null,drawerBreaks=false,lastFocus=null;
function showDrawer(title,body){
  if(!drawerRoot.firstChild) lastFocus=document.activeElement;
  drawerRoot.innerHTML='<div class="scrim" data-act="close"></div><div class="drawer" role="dialog" aria-modal="true" aria-labelledby="dr-t"><div class="grabber" aria-hidden="true"></div><div class="drawer-h"><h2 id="dr-t">'+title+'</h2><button class="x" data-act="close" aria-label="Close">'+ICON.x+'</button></div><div class="drawer-b">'+body+'</div></div>';
}
function closeDrawer(){drawerRoot.innerHTML="";drawerEventId=null;drawerRoutine=null;drawerBreaks=false;UI.cancelAsk=null;if(lastFocus&&lastFocus.focus)try{lastFocus.focus()}catch(e){}}
function openEvent(id,refresh){
  var e=allEvents(true).find(function(x){return x.id===id});
  if(!e){if(refresh)closeDrawer();return}
  var focusEl=refresh?null:true;
  if(!refresh&&drawerEventId!==id) UI.cancelAsk=null;
  drawerEventId=id;drawerRoutine=null;drawerBreaks=false;
  var draft=refresh?(document.getElementById("cx-reason")||{}).value:null;
  var cl=computeClashes(allEvents()),now=NOW();
  var other=cl.pairs.filter(function(p){return p[0].id===id||p[1].id===id}).map(function(p){return p[0].id===id?p[1]:p[0]});
  var when=e._timed?fLong.format(e._s)+', '+hm(e._s)+(e.end&&hasTime(e.end)?'–'+hm(e._e):''):(sameDay(e._s,addDays(e._e,-1))?fLong.format(e._s):fLong.format(e._s)+' – '+fLong.format(addDays(e._e,-1)));
  var row=function(k,v){return v?'<dt>'+k+'</dt><dd>'+v+'</dd>':''};
  var b='<div class="toolbar">'+crest(clubLogo(e.club),"md")+kidChip(e.kid)+'<span class="tag">'+esc(KINDS[e.kind]||"Event")+'</span>'+(e.optional?'<span class="tag">Optional</span>':'')+(e.status==="cancelled"?'<span class="tag cancel">Cancelled</span>':'')+(e.source==="manual"?'<span class="tag">Added by hand</span>':'')+(e.hidden?'<span class="tag">Removed from the board</span>':'')+'</div>';
  if(e.status==="cancelled"&&e.cancelReason) b+='<p class="note" style="margin:0"><b class="why">Cancelled:</b> '+esc(e.cancelReason)+'</p>';
  if(other.length) b+='<div class="alert">'+ICON.warn+'<div><b>Clash.</b> Overlaps '+other.map(function(o){return '<button data-open="'+esc(o.id)+'">'+esc(o.title)+'</button> ('+hm(o._s)+(o.place?', '+esc(o.place):'')+')'}).join(", ")+'.</div></div>';
  if(e.status==="tentative"){
    var ov=allEvents().filter(function(x){return x.id!==id&&committed(x)&&x.status!=="cancelled"&&x.kid===e.kid&&x._timed&&e._timed&&x._s<e._e&&e._s<x._e});
    b+='<p class="note" style="margin:0">This is '+esc(e.team||'one team')+'’s match day from the league schedule. '+esc(KIDS[e.kid]?KIDS[e.kid].name:'Your child')+' only plays if the club’s call-up names this day; the board confirms it when that call-up arrives.</p>';
    if(ov.length) b+='<div class="alert">'+ICON.warn+'<div><b>Possible clash.</b> If she plays this one, it overlaps '+ov.map(function(o){return '<button data-open="'+esc(o.id)+'">'+esc(o.title)+'</button> ('+hm(o._s)+')'}).join(", ")+'.</div></div>';
  }
  b+='<dl class="detail">'+row("When",esc(when))+row("Meet (samling)",e.meet?'<span class="mono">'+esc(e.meet)+'</span>':'')+row("Where",e.place?'<a href="'+mapsUrl(e.place)+'" target="_blank" rel="noopener">'+esc(e.place)+'</a>':'')+row("Club",(e.club?'<button class="linkish" data-act="club-open" data-id="'+esc(e.club)+'">'+esc(clubName(e.club))+'</button>':''))+row("Work",workLine({timed:e._timed,s:e._s,e:e._e,kid:e.kid,ev:e,cancelled:e.status==="cancelled",tentative:e.status==="tentative"},sod(e._s)))+
    row("Reply by",e.rsvpBy?esc(fDay.format(parseLocal(e.rsvpBy)))+(hasTime(e.rsvpBy)?' '+hm(parseLocal(e.rsvpBy)):'')+(parseLocal(e.rsvpBy)<now?' <span class="tag">passed</span>':''):'')+
    row("Team",e.team?esc(e.team)+(e.series?' · '+esc(e.series):''):'')+
    row("Notes",e.notes?esc(e.notes):'')+'</dl>';
  if(e.games&&e.games.length){
    b+='<div><div class="lbl" style="font-size:.84rem;font-weight:600;color:var(--muted);margin-bottom:4px">Games</div><table class="games"><tbody>'+e.games.map(function(g){
      var mine=LEAGUE_RE.test((g.home||"")+(g.away||""));
      return '<tr'+(mine?' class="own"':'')+'><td>'+esc(g.time||'TBA')+'</td><td><span class="gm">'+crest(logoFor(g.home,CLUBSPORT[e.club]),"sm")+esc(g.home)+'</span><span class="gsep">–</span><span class="gm">'+crest(logoFor(g.away,CLUBSPORT[e.club]),"sm")+esc(g.away)+'</span>'+(g.place&&g.place!==e.place?'<br><span class="note">'+esc(g.place)+'</span>':'')+'</td></tr>';
    }).join("")+'</tbody></table></div>';
  }
  if(e.status!=="cancelled"){
    if(S.canWrite){
      b+='<div class="attend"><span class="lbl">'+(e.optional?'Are you going?':'Is '+(e.kid==="both"?'the family':esc(KIDS[e.kid].name))+' going?')+'</span><div class="seg" role="group" aria-label="Attendance">'+
        ["going","maybe","not"].map(function(k){return '<button data-att="'+k+'" data-id="'+esc(e.id)+'" aria-pressed="'+(e.attend===k)+'">'+ATTEND[k]+'</button>'}).join("")+'</div>'+
        (e.attend&&e.attendBy?'<span class="note">'+esc(ATTEND[e.attend])+' · answered by '+esc(PEOPLE[e.attendBy]?PEOPLE[e.attendBy].name:e.attendBy)+(e.attendAt?' '+esc(agoText(e.attendAt)):'')+'</span>':'')+
        (e.rsvpUrl&&e.attend&&e.attend!=="maybe"?'<span class="note">This only updates the board. Answer the club too, using the button below.</span>':'')+'</div>';
    } else if(e.attend){ b+='<div class="toolbar">'+attendTag(e)+'</div>'; }
  }
  var btns='';
  if(e.rsvpUrl) btns+='<a class="btn primary" href="'+esc(e.rsvpUrl)+'" target="_blank" rel="noopener">Answer the club</a>';
  if(e.place) btns+='<a class="btn" href="'+mapsUrl(e.place)+'" target="_blank" rel="noopener">Directions</a>';
  if(e.infoUrl) btns+='<a class="btn" href="'+esc(e.infoUrl)+'" target="_blank" rel="noopener">'+esc(e.infoLabel||'More info')+'</a>';
  if(e.sourceUrl) btns+='<a class="btn" href="'+esc(e.sourceUrl)+'" target="_blank" rel="noopener">Open email</a>';
  if(btns) b+='<div class="toolbar">'+btns+'</div>';
  if(e.status!=="cancelled"&&e.attend!=="not"){
    b+='<div class="calbtns"><span class="lbl">Add to your calendar</span><div class="toolbar"><a class="btn" href="'+esc(gcalUrl(e))+'" target="_blank" rel="noopener">'+ICON.calendar.replace('<svg','<svg width="16" height="16"')+'Google Calendar</a>'+
      (S.downloads?'<button class="btn" data-act="ics-one" data-id="'+esc(e.id)+'">'+ICON.dl+'.ics file (Apple, Outlook)</button>':'')+'</div></div>';
  }
  if((e.attachments&&e.attachments.length)||(S.assets&&S.canWrite)){
    b+='<div class="atts"><span class="lbl">Screenshots and files</span>';
    if(e.attachments&&e.attachments.length) b+='<div class="att-grid">'+e.attachments.map(function(a,i){
      var url="/_blob/"+encodeURIComponent(a.id),isImg=/^image\//.test(a.type||"");
      return '<div class="att-tile">'+(isImg?'<a class="att-img" href="'+url+'" target="_blank" rel="noopener" title="'+esc(a.name)+'"><img src="'+url+'" alt="'+esc(a.name||"Screenshot")+'" loading="lazy"></a>':'<a class="att-file" href="'+url+'" target="_blank" rel="noopener">'+ICON.file+'<span>'+esc(a.name||"File")+'</span></a>')+
        (S.canWrite?'<button class="att-x" data-rmatt="'+i+'" data-id="'+esc(e.id)+'" aria-label="Remove '+esc(a.name||"file")+' from this event">'+ICON.x+'</button>':'')+'</div>';
    }).join("")+'</div>';
    if(S.assets&&S.canWrite) b+='<div><label class="btn" for="ev-file">'+ICON.clip+'Attach screenshot or file</label><input id="ev-file" data-attach="'+esc(e.id)+'" type="file" multiple accept="image/*,application/pdf,text/plain" hidden></div>';
    b+='</div>';
  }
  if(S.canWrite&&UI.cancelAsk===e.id&&!e.hidden){
    b+='<div class="cancelbox"><b>Cancel this event</b><label class="lbl" for="cx-reason">Why? (optional)</label><input id="cx-reason" maxlength="160" placeholder="e.g. Birthday party, only going to part of it" value="'+esc(draft!=null?draft:(e.cancelReason||''))+'">'+
      '<div class="toolbar"><button class="btn primary" data-act="cancel" data-id="'+esc(e.id)+'">Mark cancelled</button><button class="btn danger" data-act="hide" data-id="'+esc(e.id)+'">Cancel and remove from board</button><button class="btn" data-act="cancel-no">Never mind</button></div>'+
      '<span class="note">“Remove from board” hides it from Today, Week and Month. Agenda › Only removed events brings it back.</span></div>';
  } else if(S.canWrite) b+='<div class="toolbar">'+(e.source==="manual"?'<button class="btn" data-act="edit" data-id="'+esc(e.id)+'">'+ICON.edit+'Edit</button>':'')+
    (e.hidden?'<button class="btn primary" data-act="unhide" data-id="'+esc(e.id)+'">Put back on the board</button>':
      (e.status==="cancelled"?'<button class="btn" data-act="uncancel" data-id="'+esc(e.id)+'">Mark as on</button><button class="btn" data-act="hide" data-id="'+esc(e.id)+'">Remove from board</button>':'<button class="btn" data-act="cancel-ask" data-id="'+esc(e.id)+'">Cancel…</button>'))+
    (e.source==="manual"?'<button class="btn" data-act="del" data-id="'+esc(e.id)+'">Delete</button>':'')+'</div>';
  if(e.updatedAt) b+='<p class="note">Last updated '+esc(agoText(e.updatedAt))+(e.source==="manual"?'':' from email')+'.</p>';
  showDrawer(esc(e.title),b);
  if(focusEl){var x=drawerRoot.querySelector(".x");if(x)x.focus()}
}
/* one weekly session on one date: details, plus skip-this-week with a reason */
var DOWN=["","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
function openRoutine(rid,ds,refresh){
  var day=parseLocal(ds);
  var r=day&&routineFor(day).find(function(x){return x.id===rid})||null;
  if(!r){var base=S.routine.find(function(x){return x.id===rid});if(!base){if(refresh)closeDrawer();return}r=Object.assign({},base)}
  var draft=refresh?(document.getElementById("rx-reason")||{}).value:null;
  drawerRoutine={rid:rid,date:ds};drawerEventId=null;drawerBreaks=false;
  var c=r._cancelId?S.events.find(function(x){return x.id===r._cancelId}):null;
  var row=function(k,v){return v?'<dt>'+k+'</dt><dd>'+v+'</dd>':''};
  var rl=function(id){var x=S.routine.find(function(y){return y.id===id});return x?(x.label||"the other session"):"the other session"};
  var b='<div class="toolbar">'+kidChip(r.kid)+'<span class="tag">Weekly · '+esc(DOWN[r.day]||'')+'</span>'+(r._cancelled?(r._skipped?'<span class="tag">Skipped this week</span>':'<span class="tag cancel">Cancelled this week</span>'):'')+'</div>';
  b+='<dl class="detail">'+row("Date",esc(fLong.format(day)))+row("Time",r.start?'<span class="mono">'+esc(r.start)+(r.end?'–'+esc(r.end):'')+'</span>':'')+row("Work",workLine({timed:true,s:parseLocal(ymd(day)+"T"+r.start),e:parseLocal(ymd(day)+"T"+(r.end||r.start)),kid:r.kid},day))+row("Where",esc(r.place||''))+row("Club",(r.club?'<button class="linkish" data-act="club-open" data-id="'+esc(r.club)+'">'+esc(clubName(r.club))+'</button>':''))+row("Notes",esc(r.note||''))+'</dl>';
  if(r._yielded){
    b+='<div class="cancelbox"><b>Skipped by default on '+esc(fDay.format(day))+'</b><span>'+esc(rl(r._yielded))+' takes priority when they overlap.</span>'+
      (S.canWrite?'<div class="toolbar"><button class="btn primary" data-act="switch" data-rid="'+esc(rid)+'" data-date="'+esc(ds)+'">Go to '+esc(r.label||'this')+' this time</button></div><span class="note">'+esc(rl(r._yielded))+' is then skipped that day only.</span>':'')+'</div>';
  } else if(r._overrideId){
    b+='<div class="cancelbox"><b>Switched for '+esc(fDay.format(day))+'</b><span>'+esc(r.label||'This')+' instead of '+esc(rl(r.yieldsTo))+' this time.</span>'+
      (S.canWrite?'<div class="toolbar"><button class="btn" data-act="unskip" data-id="'+esc(r._overrideId)+'">Back to usual</button></div>':'')+'</div>';
  } else if(r._switchedBy){
    b+='<div class="cancelbox"><b>Not this time ('+esc(fDay.format(day))+')</b><span>'+esc(r._why)+'.</span>'+
      (S.canWrite?'<div class="toolbar"><button class="btn" data-act="unskip" data-id="'+esc(r._switchId)+'">Back to usual</button></div>':'')+'</div>';
  } else if(r._cancelled){
    b+='<div class="cancelbox"><b>Not happening on '+esc(fDay.format(day))+'</b>'+(r._why?'<span><span class="why">Reason:</span> '+esc(r._why)+'</span>':(c&&c.title?'<span class="note">'+esc(c.title)+'</span>':''))+
      '<div class="toolbar">'+(c&&c.source==="manual"&&S.canWrite?'<button class="btn" data-act="unskip" data-id="'+esc(c.id)+'">It’s on after all</button>':'')+(c&&c.sourceUrl?'<a class="btn" href="'+esc(c.sourceUrl)+'" target="_blank" rel="noopener">Open email</a>':'')+'</div>'+
      (c&&c.source!=="manual"?'<span class="note">The club cancelled this one.</span>':'')+'</div>';
  } else if(S.canWrite){
    b+='<div class="cancelbox"><b>Skip just this one ('+esc(fDay.format(day))+')</b><label class="lbl" for="rx-reason">Why? (optional)</label><input id="rx-reason" maxlength="160" placeholder="e.g. Alfred’s birthday party" value="'+esc(draft||'')+'">'+
      '<div class="toolbar"><button class="btn primary" data-act="skip" data-rid="'+esc(rid)+'" data-date="'+esc(ds)+'">Cancel this session</button></div><span class="note">The other weeks stay as they are.</span></div>';
  }
  (r._partners||[]).forEach(function(p){
    var cur=r.yieldsTo===p.id?"them":(p.yieldsTo===r.id?"me":"none");
    var opt=function(k,label){return '<button data-act="prio" data-a="'+esc(r.id)+'" data-b="'+esc(p.id)+'" data-win="'+k+'" aria-pressed="'+(cur===k)+'">'+esc(label)+'</button>'};
    b+='<div class="attend"><span class="lbl">Every '+esc(DOWN[r.day]||'week')+' this overlaps '+esc(p.label||'another session')+' ('+esc(p.start||'')+(p.end?'–'+esc(p.end):'')+'). Which one does '+esc(KIDS[r.kid]?KIDS[r.kid].name:'she')+' go to?</span>'+
      (S.canWrite?'<div class="seg" role="group" aria-label="Default when they overlap">'+opt("me",(r.label||"This")+" first")+opt("them",(p.label||"Other")+" first")+opt("none","Not set")+'</div><span class="note">This is the default for every week. You can still switch on a single day.</span>':'<span class="note">'+(cur==="none"?'No default set.':esc(cur==="me"?r.label:p.label)+' first.')+'</span>')+'</div>';
  });
  showDrawer(esc(r.label||"Weekly session"),b);
  if(!refresh){var x=drawerRoot.querySelector(".x");if(x)x.focus()}
}
function pendHtml(){
  return PEND.map(function(f,i){
    var isImg=/^image\//.test(f.type);
    if(isImg&&!f._url){try{f._url=URL.createObjectURL(f)}catch(e){}}
    return '<span class="att-chip">'+(isImg&&f._url?'<img src="'+f._url+'" alt="">':ICON.file)+'<span>'+esc(f.name||"Pasted image")+'</span><button type="button" class="att-x" data-rm="'+i+'" aria-label="Remove '+esc(f.name||"image")+'">'+ICON.x+'</button></span>';
  }).join("");
}
function renderPend(){
  var el=document.getElementById("a-files");if(el)el.innerHTML=pendHtml();
  var fb=document.getElementById("a-fill"),pa=document.getElementById("a-paste");
  if(fb)fb.disabled=!((pa&&pa.value.trim())||PEND.some(function(f){return /^image\//.test(f.type)}));
}
function addPending(files){
  Array.prototype.forEach.call(files||[],function(f){
    if(!S.assets&&!/^image\//.test(f.type)){toast("Only screenshots and photos can be read here.");return}
    if(!/^image\//.test(f.type)&&f.type!=="application/pdf"&&f.type!=="text/plain"){toast("Only images, PDFs and text files can be attached.");return}
    if(f.size>20*1024*1024){toast(f.name+" is over 20 MB.");return}
    PEND.push(f);
  });
  renderPend();
}
function openAdd(date,editId){
  drawerEventId=null;drawerBreaks=false;PEND=[];FILL=null;
  var ex=editId?S.events.find(function(x){return x.id===editId}):null;
  var d=ex?String(ex.start).slice(0,10):(date||ymd(NOW()));
  var tm=ex&&hasTime(ex.start)?String(ex.start).slice(11,16):"";
  var en=ex&&ex.end&&hasTime(ex.end)?String(ex.end).slice(11,16):"";
  var val=function(k){return ex&&ex[k]!=null?esc(ex[k]):""};
  var sel=function(cur,v){return cur===v?' selected':''};
  var clubOpts=S.clubs.map(function(c){return '<option value="'+esc(c.id)+'"'+sel(ex&&ex.club,c.id)+'>'+esc(c.short||c.name)+'</option>'}).join("");
  var b='<form class="form" id="addForm" novalidate'+(ex?' data-edit="'+esc(ex.id)+'"':'')+'>';
  if(!ex){
    b+='<div class="quick" id="a-quick"><div class="quick-h">'+ICON.spark+'<div><b>'+(S.sample?'Fill in from a message':'Add a screenshot or file')+'</b><span class="note">'+(S.sample?'Paste the invitation, text message or email, or add a screenshot of it. Claude reads it and fills in the details below.'+(S.assets?'':' The screenshot is only read, not saved with the event.'):'It will be saved with the event.')+'</span></div></div>'+
      (S.sample?'<textarea id="a-paste" rows="4" maxlength="8000" placeholder="Paste the message here…" aria-label="Message text"></textarea>':'')+
      '<div class="att-row">'+(S.assets?'<label class="btn" for="a-file">'+ICON.clip+'Screenshot or file</label><input id="a-file" type="file" multiple accept="image/*,application/pdf,text/plain" hidden>':S.sample?'<label class="btn" for="a-file">'+ICON.clip+'Screenshot</label><input id="a-file" type="file" multiple accept="image/*" hidden>':'')+
      (S.sample?'<button type="button" class="btn primary" id="a-fill" data-act="fill" disabled>'+ICON.spark+'Fill in for me</button>':'')+'</div>'+
      '<div class="att-list" id="a-files"></div><p class="fillmsg" id="a-fillmsg" hidden></p><div class="fill-list" id="a-multi" hidden></div></div>'+
      '<div class="or">Details</div>';
  }
  b+='<label for="a-title">What<input id="a-title" required maxlength="120" placeholder="e.g. '+esc(EXAMPLE_PARTY.replace(/'/g,"’"))+'" value="'+val("title")+'"></label>'+
    '<div class="row"><label for="a-kid">Who<select id="a-kid">'+KIDL.map(function(k){return '<option value="'+esc(k.id)+'"'+sel(ex&&ex.kid,k.id)+'>'+esc(k.name)+'</option>'}).join("")+'<option value="both"'+sel(ex&&ex.kid,"both")+'>Both / family</option></select></label>'+
    '<label for="a-kind">Type<select id="a-kind">'+["social","match","tournament","training","team","meet","camp","fan","other"].map(function(k){return '<option value="'+k+'"'+sel(ex?ex.kind:"social",k)+'>'+KINDS[k]+'</option>'}).join("")+'</select></label></div>'+
    '<label for="a-date">Date<input id="a-date" type="date" value="'+esc(d)+'" required></label>'+
    '<div class="row"><label for="a-time">Start<input id="a-time" type="time" value="'+esc(tm)+'"></label><label for="a-end">End<input id="a-end" type="time" value="'+esc(en)+'"></label></div>'+
    '<div class="row"><label for="a-meet">Meet / drop-off<input id="a-meet" type="time" value="'+val("meet")+'"></label><label for="a-club">Club<select id="a-club"><option value="">None</option>'+clubOpts+'</select></label></div>'+
    '<label for="a-place">Where<input id="a-place" maxlength="160" value="'+val("place")+'"></label>'+
    '<label for="a-rsvp">Reply by<input id="a-rsvp" type="date" value="'+esc(ex&&ex.rsvpBy?String(ex.rsvpBy).slice(0,10):"")+'"></label>'+
    '<label for="a-notes">Notes<textarea id="a-notes" rows="3" maxlength="800" placeholder="What to bring, gift, pickup time…">'+val("notes")+'</textarea></label>'+
    '<label for="a-url">Link (match program, details page)<input id="a-url" type="url" maxlength="500" placeholder="https://…" value="'+val("infoUrl")+'"></label>'+
    '<label class="check"><input type="checkbox" id="a-opt"'+(ex&&ex.optional?' checked':'')+'>Optional</label>'+
    (ex?'':'<div class="target" id="a-target-wrap" hidden><label for="a-target">Save to<select id="a-target"></select></label><span class="note" id="a-target-note"></span></div>')+
    '<p class="note" id="a-err" hidden></p>'+
    '<div class="toolbar"><button class="btn primary" type="submit" id="a-save">'+(ex?'Save changes':'Add to board')+'</button><button class="btn" type="button" data-act="close">Cancel</button></div>';
  if(!ex&&FORWARD) b+='<p class="fwd">On your phone it can be quicker to forward the email or share the message to <code>'+esc(FORWARD)+'</code><button type="button" class="copy" data-copy="'+esc(FORWARD)+'">Copy</button>. The next sync (06:55 or 17:55) adds it to the board.</p>';
  b+='</form>';
  showDrawer(ex?"Edit event":"Add event",b);
  var t=document.getElementById(ex?"a-title":(S.sample?"a-paste":"a-title"));if(t)t.focus();
}
function setField(id,v){var el=document.getElementById(id);if(el&&v!=null&&v!==""){el.value=v}}
/* "Fill in from a message": a message can hold several events, and each one can either become a new
   event or update one already on the board (FILL.items[i].target = that event's id, "" = new). */
var FILL=null;
var FILL_KEYS=["title","kid","kind","date","start","end","meet","place","club","rsvpBy","notes","url"];
function normItem(r){
  r=r&&typeof r==="object"?r:{};
  var hm_=function(x){return /^\d{2}:\d{2}$/.test(x||"")?x:""},dt=function(x){return /^\d{4}-\d{2}-\d{2}$/.test(x||"")?x:""};
  return {title:String(r.title||"").slice(0,120),kid:KIDS[r.kid]||r.kid==="both"?r.kid:"",kind:KINDS[r.kind]?r.kind:"",date:dt(r.date),start:hm_(r.start),end:hm_(r.end),meet:hm_(r.meet),
    place:String(r.place||"").slice(0,160),club:r.club&&S.clubs.some(function(c){return c.id===r.club})?r.club:"",rsvpBy:dt(r.rsvpBy),
    notes:(Array.isArray(r.notes)?r.notes.join("\n"):String(r.notes||"")).slice(0,800),url:/^https?:\/\//.test(r.url||"")?String(r.url).slice(0,500):"",target:"",saved:false};
}
function fillWords(t){return String(t||"").toLowerCase().replace(/[^a-z0-9åäöéü ]/g," ").split(/\s+/).filter(function(w){return w.length>3})}
/* events already on the board that this item probably describes, best first */
function fillCandidates(it){
  if(!it.date)return [];
  var d0=parseLocal(it.date),tw=fillWords(it.title);
  return S.events.filter(function(e){
    if(e.hidden||e.cancelsRoutine||e.overrideRoutine||!e.start)return false;
    if(it.kid&&e.kid&&it.kid!==e.kid&&it.kid!=="both"&&e.kid!=="both")return false;
    var days=Math.round((parseLocal(String(e.start).slice(0,10))-d0)/864e5);
    return Math.abs(days)<=3;
  }).map(function(e){
    var days=Math.abs(Math.round((parseLocal(String(e.start).slice(0,10))-d0)/864e5));
    var sc=(days===0?3:days===1?1:0)+(it.club&&e.club===it.club?2:0)+(it.kind&&e.kind===it.kind?1:0)+
      (fillWords(e.title).some(function(w){return tw.indexOf(w)>=0})?1:0)+(it.place&&e.place&&fillWords(e.place).some(function(w){return fillWords(it.place).indexOf(w)>=0})?1:0);
    return {e:e,score:sc};
  }).filter(function(c){return c.score>=2}).sort(function(a,b){return b.score-a.score});
}
function fillLabel(e){var s=parseLocal(e.start);return e.title+" · "+fDay.format(s)+(hasTime(e.start)?" "+hm(s):"")}
function setVal(id,v){var el=document.getElementById(id);if(el)el.value=v==null?"":v}
/* put item i in the form; fields the message didn't give keep the target event's value */
function loadItem(i){
  if(!FILL||!FILL.items[i])return;FILL.cur=i;
  var it=FILL.items[i],base=it.target?S.events.find(function(e){return e.id===it.target}):null;
  var bs=base?String(base.start):"",be=base&&base.end?String(base.end):"";
  var pick=function(k,bv){return it[k]||bv||""};
  setVal("a-title",pick("title",base&&base.title));
  setVal("a-kid",pick("kid",base&&base.kid)||FIRSTKID);
  setVal("a-kind",pick("kind",base&&base.kind)||"social");
  setVal("a-date",pick("date",bs.slice(0,10)));
  setVal("a-time",pick("start",hasTime(bs)?bs.slice(11,16):""));
  setVal("a-end",pick("end",hasTime(be)?be.slice(11,16):""));
  setVal("a-meet",pick("meet",base&&base.meet));
  setVal("a-club",pick("club",base&&base.club));
  setVal("a-place",pick("place",base&&base.place));
  setVal("a-rsvp",pick("rsvpBy",base&&base.rsvpBy?String(base.rsvpBy).slice(0,10):""));
  setVal("a-notes",pick("notes",base&&base.notes));
  setVal("a-url",pick("url",base&&base.infoUrl));
  var opt=document.getElementById("a-opt");if(opt)opt.checked=!!(base&&base.optional);
  var wrap=document.getElementById("a-target-wrap"),sel=document.getElementById("a-target"),note=document.getElementById("a-target-note");
  if(wrap&&sel){
    var cands=it.cands||[];
    if(it.target&&!cands.some(function(c){return c.e.id===it.target})){var te=S.events.find(function(e){return e.id===it.target});if(te)cands=[{e:te}].concat(cands)}
    sel.innerHTML='<option value="">Add as a new event</option>'+cands.map(function(c){return '<option value="'+esc(c.e.id)+'"'+(c.e.id===it.target?' selected':'')+'>Update: '+esc(fillLabel(c.e))+'</option>'}).join("");
    wrap.hidden=!cands.length;
    note.textContent=it.target?"Only what you see here is changed; Going / Not going and attached files stay.":"";
  }
  var save=document.getElementById("a-save");if(save)save.textContent=it.target?"Update event":"Add to board";
  renderFillList();
}
function renderFillList(){
  var box=document.getElementById("a-multi");if(!box)return;
  if(!FILL||FILL.items.length<2){box.hidden=true;box.innerHTML="";return}
  var left=FILL.items.filter(function(x){return !x.saved}).length;
  box.hidden=false;
  box.innerHTML='<div class="fill-h">'+FILL.items.length+' events in this message</div>'+FILL.items.map(function(it,i){
    var t=it.target?S.events.find(function(e){return e.id===it.target}):null;
    var when=it.date?fDay.format(parseLocal(it.date))+(it.start?" "+it.start:""):"No date";
    return '<button type="button" class="fill-row'+(i===FILL.cur?' on':'')+(it.saved?' done':'')+'" data-act="fill-pick" data-i="'+i+'"'+(it.saved?' disabled':'')+'>'+
      '<span class="mono">'+esc(when)+'</span><span><b>'+esc(it.title||"Untitled")+'</b><span class="note">'+(it.saved?'Saved':t?'Updates “'+esc(t.title)+'”':'New event')+'</span></span></button>';
  }).join("")+(left>1&&S.canWrite?'<button type="button" class="btn primary" data-act="fill-all">Save all '+left+'</button>':'');
}
function fillFromMessage(){
  var pa=document.getElementById("a-paste"),msg=document.getElementById("a-fillmsg"),btn=document.getElementById("a-fill");
  var txt=pa?pa.value.trim():"";
  var imgs=PEND.filter(function(f){return /^image\//.test(f.type)});
  if(S.sampleImg){imgs=imgs.filter(function(f){return !S.sampleImg.mediaTypes||S.sampleImg.mediaTypes.indexOf(f.type)>=0}).slice(0,S.sampleImg.maxCount||4)}else imgs=[];
  if(!txt&&!imgs.length){msg.hidden=false;msg.className="fillmsg err";msg.textContent=PEND.length?"Claude can read pasted text and images, not PDFs. Paste the text, or fill in the form.":"Paste the message or add a screenshot first.";return}
  var now=NOW();
  var prompt='You read a message a parent'+(HOUSE.area?' in '+HOUSE.area:'')+' received about their kids\' activities (for example a birthday party invitation, a club or coach message, a school or sports event). Today is '+fLong.format(now)+' '+now.getFullYear()+' ('+ymd(now)+').\n'+
    (HOUSE.fillContext||defaultFillContext())+'\n'+
    'The message may describe more than one event (e.g. two match days). Return ONLY a JSON object {"events":[...],"missing":""} with one entry per separate event (at most 6), each with exactly these keys:\n'+
    '"title": short event name in English, e.g. "'+EXAMPLE_PARTY+'" (max 60 characters); for club matches or tournaments name the place, e.g. "Basketball tournament in <town>";\n'+
    '"kid": '+KID_IDS.map(function(k){return '"'+k+'"'}).join(", ")+' or "both" (use "both" if it is unclear who it is for);\n'+
    '"kind": one of "social","match","tournament","training","team","meet","camp","other" (birthday parties and playdates are "social");\n'+
    '"date": "YYYY-MM-DD" or null (resolve weekday names and relative dates against today; if the year is missing use the next upcoming date);\n'+
    '"start": "HH:MM" 24-hour when the activity starts (first match), or null; "end": "HH:MM" or null; "meet": meeting / drop-off time "HH:MM" if earlier than start, else null;\n'+
    '"place": venue and street address if given, or null;\n'+
    '"club": one of '+S.clubs.map(function(c){return JSON.stringify(c.id)}).join(",")+': the club where that kid does the sport the message is about (a match or training in a sport the kid plays belongs to that club), or null if it is not about one of these clubs;\n'+
    '"rsvpBy": "YYYY-MM-DD" or null;\n'+
    '"notes": up to three short lines in English with practical details (what to bring, who plays, rides, parking, driving time, who to reply to), or "";\n'+
    '"url": a link in the message to a page about this event (match program, schedule, details), not a reply link, or null.\n'+
    '"missing" (outside the list): one short sentence naming anything important you could not find, or "".\n\n'+
    'Message text:\n"""\n'+(txt||"(no text pasted; read the attached screenshot)")+'\n"""'+(imgs.length?'\n'+imgs.length+' attached image(s) are screenshots of the message or invitation.':'');
  btn.disabled=true;msg.hidden=false;msg.className="fillmsg";msg.innerHTML='<span class="spin" aria-hidden="true"></span><span>Reading the message…</span>';
  var opts={modelTier:"default",input:{kind:"events",text:txt}};if(imgs.length)opts.images=imgs;
  S.sample.json(prompt,opts).then(function(r){
    r=r&&typeof r==="object"?r:{};
    var list=Array.isArray(r.events)?r.events:Array.isArray(r)?r:(r.title?[r]:[]);
    var items=list.slice(0,6).map(normItem).filter(function(it){return it.title||it.date});
    if(!items.length){msg.className="fillmsg err";msg.textContent="Couldn’t find an event in that. Fill in the form yourself.";btn.disabled=false;return}
    items.forEach(function(it){it.cands=fillCandidates(it);var top=it.cands[0];if(top&&top.score>=4)it.target=top.e.id});
    FILL={items:items,cur:0};
    loadItem(0);
    var upd=items.filter(function(x){return x.target}).length;
    msg.className="fillmsg";
    msg.textContent=(items.length>1?"Found "+items.length+" events. ":"Filled in. ")+(upd?(upd===items.length&&items.length===1?"It looks like an event already on the board, so saving updates it. ":upd+" of them update events already on the board. "):"")+"Check the details below, then save."+(r.missing?" Not found: "+r.missing:"");
    btn.disabled=false;
  },function(e){
    var c=e&&e.code,t={not_granted:"Claude wasn’t allowed to read it. Fill in the form yourself.",rate_limited:"Claude is busy right now. Try again in a minute.",image_rejected:"That image couldn’t be read. Try a smaller screenshot.",images_unavailable:"Screenshots can’t be read here. Paste the text instead.",cancelled:""}[c];
    msg.className="fillmsg err";msg.textContent=t!=null?t:"Couldn’t read that. Fill in the form yourself.";if(!msg.textContent)msg.hidden=true;
    btn.disabled=false;
  });
}
function uploadAll(files){
  if(!files.length)return Promise.resolve([]);
  if(!S.assets)return Promise.resolve([]); /* no file storage on this board: screenshots are only read by "Fill in", never saved */
  return files.reduce(function(p,f){return p.then(function(out){
    var opt=f.type?undefined:{type:"image/png"};
    return S.assets.upload(f,opt).then(function(r){out.push({id:r.id,name:f.name||"Screenshot",type:r.contentType,size:r.sizeBytes});return out});
  })},Promise.resolve([]));
}
function uploadErr(e){var c=e&&e.code;return c==="too_large"?"A file is too big (20 MB max).":c==="unsupported_type"?"That file type can’t be stored. Use an image or a PDF.":c==="quota_or_state"?"The board’s file storage is full.":c==="no_assets"?"Files can’t be stored from this view.":"Couldn’t upload the file. Try again."}
function attachFiles(id,files){
  var list=Array.prototype.slice.call(files||[]);if(!list.length||!S.db)return;
  toast("Uploading "+list.length+" file"+(list.length>1?"s":"")+"…");
  uploadAll(list).then(function(added){
    var e=S.events.find(function(x){return x.id===id});var cur=(e&&e.attachments)||[];
    return S.db.doc("events/"+id).update({attachments:cur.concat(added),updatedAt:new Date().toISOString()}).then(function(){toast("Attached")});
  }).catch(function(e){toast(e&&e.code&&/invalid_argument|quota_exceeded/.test(e.code)?"Couldn’t save that.":uploadErr(e))});
}
function removeAttachment(id,idx){
  var e=S.events.find(function(x){return x.id===id});if(!e||!S.db)return;
  var cur=(e.attachments||[]).slice();cur.splice(idx,1);
  S.db.doc("events/"+id).update({attachments:cur}).then(function(){toast("Removed from the event")},writeFail);
}

/* ---------- writes ---------- */
function toast(msg){var r=document.getElementById("toastRoot");r.innerHTML='<div class="toast">'+esc(msg)+'</div>';clearTimeout(toast._t);toast._t=setTimeout(function(){r.innerHTML=""},2600)}
function writeFail(err){
  if(err&&err.code==="invalid_argument"){S.canWrite=false;render();toast("You can view this board but not change it.")}
  else if(err&&err.code==="quota_exceeded") toast("The board is full. Remove some old events first.");
  else toast("Couldn’t save that. Try again in a moment.");
}
function setTodo(id,done){
  var t=S.todos.find(function(x){return x.id===id});if(!t||!S.db)return;
  t.done=done;render();
  S.db.doc("todos/"+id).update({done:done,doneAt:done?new Date().toISOString():null}).then(function(){toast(done?"Marked done":"Reopened")},function(e){t.done=!done;render();writeFail(e)});
}
function setAttend(id,val){
  var e=S.events.find(function(x){return x.id===id});if(!e||!S.db)return;
  var next=e.attend===val?null:val,prev=e.attend,me=HOUSE.me||{},by=me.personId||me.name||null;
  e.attend=next;e.attendBy=by;e.attendAt=new Date().toISOString();render();
  S.db.doc("events/"+id).update({attend:next,attendAt:e.attendAt,attendBy:by}).then(function(){toast(next?ATTEND[next]:"Cleared")},function(err){e.attend=prev;render();writeFail(err)});
}
function reasonVal(id){var el=document.getElementById(id);return el?el.value.trim().slice(0,160):""}
function setStatus(id,status){
  if(!S.db)return;
  var up={status:status,updatedAt:new Date().toISOString(),statusByHand:true};
  if(status==="cancelled")up.cancelReason=reasonVal("cx-reason")||null;else up.cancelReason=null;
  UI.cancelAsk=null;
  S.db.doc("events/"+id).update(up).then(function(){toast(status==="cancelled"?"Marked cancelled":"Marked as on")},writeFail);
}
function hideEvent(id,hide){
  if(!S.db)return;
  var e=S.events.find(function(x){return x.id===id});
  var up={hidden:hide,updatedAt:new Date().toISOString()};
  if(hide){up.hiddenAt=new Date().toISOString();up.status="cancelled";up.statusByHand=true;var r=reasonVal("cx-reason");if(r)up.cancelReason=r}
  UI.cancelAsk=null;
  S.db.doc("events/"+id).update(up).then(function(){if(hide){closeDrawer();toast("Removed from the board")}else toast("Back on the board"+(e&&e.status==="cancelled"?" (still marked cancelled)":""))},writeFail);
}
function skipSession(rid,ds){
  var r=S.routine.find(function(x){return x.id===rid});if(!r||!S.db)return;
  var why=reasonVal("rx-reason");
  var id="x-"+rid+"-"+ds.replace(/-/g,"");
  var doc={title:(r.label||"Session")+" cancelled",short:"Cancelled",kid:r.kid,club:r.club||"",kind:"change",start:ds,cancelsRoutine:rid,cancelReason:why||null,notes:why||"",status:"confirmed",source:"manual",updatedAt:new Date().toISOString()};
  S.db.doc("events/"+id).set(doc).then(function(){toast("Cancelled for "+fDay.format(parseLocal(ds)))},writeFail);
}
function switchSession(rid,ds){
  var r=S.routine.find(function(x){return x.id===rid});if(!r||!S.db)return;
  var w=S.routine.find(function(x){return x.id===r.yieldsTo});
  var id="o-"+rid+"-"+ds.replace(/-/g,"");
  var doc={title:(r.label||"Session")+" instead of "+(w?w.label:"the usual"),short:"Switched",kid:r.kid,club:r.club||"",kind:"change",start:ds,overrideRoutine:rid,status:"confirmed",source:"manual",updatedAt:new Date().toISOString()};
  S.db.doc("events/"+id).set(doc).then(function(){toast((r.label||"Session")+" on "+fDay.format(parseLocal(ds)))},writeFail);
}
function setPriority(a,b,win){
  if(!S.db)return;
  var A=S.routine.find(function(x){return x.id===a}),B=S.routine.find(function(x){return x.id===b});if(!A||!B)return;
  var ua={yieldsTo:win==="them"?b:null},ub={yieldsTo:win==="me"?a:null};
  /* keep a yieldsTo that points somewhere else */
  if(win!=="them"&&A.yieldsTo&&A.yieldsTo!==b)delete ua.yieldsTo;
  if(win!=="me"&&B.yieldsTo&&B.yieldsTo!==a)delete ub.yieldsTo;
  var ps=[];
  if("yieldsTo" in ua){A.yieldsTo=ua.yieldsTo;ps.push(S.db.doc("routine/"+a).update(ua))}
  if("yieldsTo" in ub){B.yieldsTo=ub.yieldsTo;ps.push(S.db.doc("routine/"+b).update(ub))}
  render();
  Promise.all(ps).then(function(){toast(win==="none"?"No default":(win==="me"?A.label:B.label)+" first, every week")},writeFail);
}
function unskip(id){
  if(!S.db)return;
  S.db.doc("events/"+id).delete().then(function(){toast("Back on")},writeFail);
}
function delEvent(id){
  if(!S.db)return;
  var btn=drawerRoot.querySelector('[data-act="del"]');
  if(btn&&btn.dataset.confirm!=="1"){btn.dataset.confirm="1";btn.textContent="Tap again to delete";return}
  S.db.doc("events/"+id).delete().then(function(){closeDrawer();toast("Deleted")},writeFail);
}
/* form -> fields, so "Save all" can keep what was typed for the item on screen */
function readForm(){
  var v=function(id){var el=document.getElementById(id);return el?el.value.trim():""};
  return {title:v("a-title"),kid:v("a-kid"),kind:v("a-kind"),date:v("a-date"),start:v("a-time"),end:v("a-end"),meet:v("a-meet"),club:v("a-club"),place:v("a-place"),rsvpBy:v("a-rsvp"),notes:v("a-notes"),url:v("a-url"),optional:!!(document.getElementById("a-opt")||{}).checked};
}
function eventDoc(f,base){
  var doc={title:f.title,kid:f.kid||"both",kind:f.kind||"other",start:f.date+(f.start?"T"+f.start:""),place:f.place,notes:f.notes,club:f.club,optional:!!f.optional,updatedAt:new Date().toISOString()};
  doc.end=f.end&&f.start?f.date+"T"+f.end:null;
  doc.meet=f.meet||null;
  doc.rsvpBy=f.rsvpBy||null;
  doc.infoUrl=/^https?:\/\//.test(f.url||"")?f.url:null;
  if(doc.infoUrl&&!(base&&base.infoLabel&&base.infoUrl===doc.infoUrl))doc.infoLabel=/match|tournament/.test(doc.kind)?"Match program":"More info";
  if(!doc.infoUrl)doc.infoLabel=null;
  if(!doc.club){var gc=guessClub(doc);if(gc)doc.club=gc}
  return doc;
}
/* write one event: update the target (merge, so attend/attachments/sourceUrl stay) or create a new one */
function writeEvent(f,target,atts,n){
  var base=target?S.events.find(function(e){return e.id===target}):null;
  var doc=eventDoc(f,base);
  if(base){if(base.status==="tentative")doc.status="confirmed";return S.db.doc("events/"+target).update(doc).then(function(){return "updated"})}
  doc.status="confirmed";doc.source="manual";
  if(atts&&atts.length)doc.attachments=atts;
  return S.db.doc("events/m-"+(Date.now()+(n||0)).toString(36)).set(doc).then(function(){return "added"});
}
function afterFillSave(what){
  if(FILL){FILL.items[FILL.cur].saved=true;var next=FILL.items.findIndex(function(x){return !x.saved});
    if(next>=0){PEND=[];renderPend();loadItem(next);var save=document.getElementById("a-save");if(save)save.disabled=false;var err=document.getElementById("a-err");if(err)err.hidden=true;toast((what==="updated"?"Updated":"Added")+". Next: "+(FILL.items[next].title||"event "+(next+1)));return}}
  PEND=[];closeDrawer();toast(what==="updated"?"Event updated":"Added to the board");
}
function submitAdd(){
  var form=document.getElementById("addForm"),editId=form&&form.dataset.edit;
  var err=document.getElementById("a-err"),save=document.getElementById("a-save");
  var f=readForm();
  if(!f.title||!/^\d{4}-\d{2}-\d{2}$/.test(f.date)){err.hidden=false;err.textContent="Add a name and a date.";return}
  if(!S.db){err.hidden=false;err.textContent="The board can’t save right now.";return}
  var fail=function(e){save.disabled=false;err.textContent=(e&&e.code==="invalid_argument")?"Couldn’t save: you don’t have edit access to this board.":(e&&e.code&&!/invalid_argument|quota_exceeded|unavailable/.test(e.code))?uploadErr(e):"Couldn’t save. Try again."};
  save.disabled=true;err.hidden=false;err.textContent=PEND.length&&S.assets?"Uploading files…":"Saving…";
  if(editId){
    var ex=S.events.find(function(e){return e.id===editId});
    S.db.doc("events/"+editId).update(eventDoc(f,ex)).then(function(){closeDrawer();toast("Saved")},fail);
    return;
  }
  var sel=document.getElementById("a-target"),target=sel&&!document.getElementById("a-target-wrap").hidden?sel.value:"";
  if(FILL)FILL.items[FILL.cur].target=target;
  uploadAll(PEND).then(function(atts){
    if(target&&atts.length){var e=S.events.find(function(x){return x.id===target});return writeEvent(f,target).then(function(w){return S.db.doc("events/"+target).update({attachments:((e&&e.attachments)||[]).concat(atts)}).then(function(){return w})})}
    return writeEvent(f,target,atts);
  }).then(afterFillSave).catch(fail);
}
function fillSaveAll(){
  if(!FILL||!S.db)return;
  var cur=FILL.items[FILL.cur];if(!cur.saved){var f=readForm();FILL_KEYS.forEach(function(k){cur[k]=f[k]});cur.optional=f.optional;var sel=document.getElementById("a-target");if(sel&&!document.getElementById("a-target-wrap").hidden)cur.target=sel.value}
  var todo=FILL.items.filter(function(x){return !x.saved&&x.title&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)});
  var skipped=FILL.items.filter(function(x){return !x.saved}).length-todo.length;
  var n=0,up=0,add=0;
  todo.reduce(function(p,it){return p.then(function(){
    var base=it.target?S.events.find(function(e){return e.id===it.target}):null;
    /* fields the message didn't give keep the target's value */
    var f={};FILL_KEYS.forEach(function(k){f[k]=it[k]});f.optional=it===cur?cur.optional:!!(base&&base.optional);
    if(base){var bs=String(base.start),be=base.end?String(base.end):"";
      f.title=f.title||base.title;f.kid=f.kid||base.kid;f.kind=f.kind||base.kind;f.start=f.start||(hasTime(bs)?bs.slice(11,16):"");f.end=f.end||(hasTime(be)?be.slice(11,16):"");
      f.meet=f.meet||base.meet||"";f.club=f.club||base.club||"";f.place=f.place||base.place||"";f.rsvpBy=f.rsvpBy||(base.rsvpBy?String(base.rsvpBy).slice(0,10):"");f.notes=f.notes||base.notes||"";f.url=f.url||base.infoUrl||""}
    return writeEvent(f,it.target,it===cur?[]:null,n++).then(function(w){it.saved=true;if(w==="updated")up++;else add++});
  })},Promise.resolve()).then(function(){
    PEND=[];closeDrawer();toast([add?add+" added":"",up?up+" updated":"",skipped?skipped+" skipped (no name or date)":""].filter(Boolean).join(", "));
  },function(e){renderFillList();writeFail(e)});
}

/* ---------- calendar export ---------- */
function icsDate(d,timed){return d.getFullYear()+String(d.getMonth()+1).padStart(2,"0")+String(d.getDate()).padStart(2,"0")+(timed?"T"+String(d.getHours()).padStart(2,"0")+String(d.getMinutes()).padStart(2,"0")+"00":"")}
function icsEsc(s){return String(s||"").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n")}
function calTitle(e){return (KIDS[e.kid]&&e.kid!=="both"?KIDS[e.kid].name+": ":"")+e.title}
function mapsUrl(place){return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(place)}
function calDesc(e){var d=[];if(e.meet&&(!e._timed||e.meet!==hm(e._s)))d.push("Meet (samling) "+e.meet);if(e.notes)d.push(e.notes);if(e.infoUrl)d.push((e.infoLabel||"More info")+": "+e.infoUrl);if(e.rsvpUrl)d.push("Reply to the club: "+e.rsvpUrl);return d.join("\n")}
function gcalUrl(e){
  var dates=e._timed?icsDate(e._s,true)+"/"+icsDate(e._e,true):icsDate(e._s,false)+"/"+icsDate(e._e,false);
  var p="action=TEMPLATE&text="+encodeURIComponent(calTitle(e))+"&dates="+dates+"&ctz="+encodeURIComponent(HTZ);
  if(e.place)p+="&location="+encodeURIComponent(e.place);
  var d=calDesc(e);if(d)p+="&details="+encodeURIComponent(d);
  return "https://calendar.google.com/calendar/render?"+p;
}
function buildIcs(list){
  var L=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Team Sheet//EN","CALSCALE:GREGORIAN","X-WR-TIMEZONE:"+HTZ,"X-WR-CALNAME:Kids sports"];
  var stamp=new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d+/,"");
  list.forEach(function(e){
    L.push("BEGIN:VEVENT","UID:"+e.id+"@teamsheet","DTSTAMP:"+stamp);
    if(e._timed){L.push("DTSTART;TZID="+HTZ+":"+icsDate(e._s,true),"DTEND;TZID="+HTZ+":"+icsDate(e._e,true))}
    else{L.push("DTSTART;VALUE=DATE:"+icsDate(e._s,false),"DTEND;VALUE=DATE:"+icsDate(e._e,false))}
    L.push("SUMMARY:"+icsEsc(calTitle(e)));
    if(e.place)L.push("LOCATION:"+icsEsc(e.place));
    var desc=calDesc(e);
    if(desc)L.push("DESCRIPTION:"+icsEsc(desc));
    L.push("END:VEVENT");
  });
  L.push("END:VCALENDAR");return L.join("\r\n");
}
function saveIcs(list,name){
  if(!S.downloads)return;
  S.downloads.save({filename:name,data:new Blob([buildIcs(list)],{type:"text/calendar"})}).then(function(){toast("Calendar file ready")},function(e){if(!e||e.code!=="declined")toast("Couldn’t create the calendar file.")});
}

/* ---------- events ---------- */
function setView(v){
  UI.view=v;try{location.hash=v}catch(e){}
  closeDrawer();render();main.scrollTop=0;try{window.scrollTo(0,0)}catch(e){}
}
document.addEventListener("click",function(ev){
  var t=ev.target.closest("[data-nav],[data-kid],[data-open],[data-routine],[data-day],[data-wday],[data-act],[data-tf],[data-copy],[data-att],[data-theme-set],[data-rm],[data-rmatt],[data-tip]");
  if(!t)return;
  if(t.dataset.tip!==undefined&&t.hasAttribute("data-tip")){toast(t.dataset.tip);return}
  if(t.tagName==="A"&&t.hasAttribute("data-open"))ev.preventDefault();
  if(t.dataset.nav){setView(t.dataset.nav);return}
  if(t.dataset.kid){UI.kid=t.dataset.kid;saveUI();render();return}
  if(t.dataset.open){openEvent(t.dataset.open);return}
  if(t.dataset.routine){if(!drawerRoot.firstChild)lastFocus=t;openRoutine(t.dataset.routine,t.dataset.rdate);return}
  if(t.dataset.day){UI.selDay=parseLocal(t.dataset.day);render();return}
  if(t.dataset.wday){UI.selDay=parseLocal(t.dataset.wday);render();return}
  if(t.dataset.tf){UI.todoFilter=t.dataset.tf;render();return}
  if(t.dataset.att){setAttend(t.dataset.id,t.dataset.att);return}
  if(t.dataset.rm!==undefined&&t.hasAttribute("data-rm")){var f=PEND.splice(+t.dataset.rm,1)[0];if(f&&f._url)try{URL.revokeObjectURL(f._url)}catch(e){}renderPend();return}
  if(t.hasAttribute("data-rmatt")){removeAttachment(t.dataset.id,+t.dataset.rmatt);return}
  if(t.dataset.themeSet){UI.theme=t.dataset.themeSet;applyTheme();saveUI();render();return}
  if(t.dataset.copy!==undefined&&t.hasAttribute("data-copy")){
    var txt=t.dataset.copy;
    try{navigator.clipboard.writeText(txt).then(function(){toast("Copied "+txt)},function(){toast(txt)})}catch(e){toast(txt)}
    return;
  }
  var a=t.dataset.act,now=NOW();
  if(a==="close")closeDrawer();
  else if(a==="account"){if(HOUSE.onAccount)HOUSE.onAccount()}
  else if(a==="add")openAdd(t.dataset.date);
  else if(a==="edit")openAdd(null,t.dataset.id);
  else if(a==="fill")fillFromMessage();
  else if(a==="fill-pick"){if(FILL){var cf=readForm(),ci=FILL.items[FILL.cur];if(!ci.saved){FILL_KEYS.forEach(function(k){ci[k]=cf[k]});var cs=document.getElementById("a-target");if(cs&&!document.getElementById("a-target-wrap").hidden)ci.target=cs.value}loadItem(+t.dataset.i)}}
  else if(a==="fill-all")fillSaveAll();
  else if(a==="m-prev"){UI.month=new Date(UI.month.getFullYear(),UI.month.getMonth()-1,1);render()}
  else if(a==="m-next"){UI.month=new Date(UI.month.getFullYear(),UI.month.getMonth()+1,1);render()}
  else if(a==="m-today"){UI.month=new Date(now.getFullYear(),now.getMonth(),1);UI.selDay=sod(now);render()}
  else if(a==="feed-more"){UI.feedDays+=14;render()}
  else if(a==="range"){UI.feedDays=+t.dataset.n;render()}
  else if(a==="inbox"){openInbox()}
  else if(a==="w-prev"){UI.weekStart=addDays(UI.weekStart||monday(now),-7);render()}
  else if(a==="w-next"){UI.weekStart=addDays(UI.weekStart||monday(now),7);UI.selDay=UI.weekStart;if(UI.view!=="cal"){UI.calView="week";setView("cal")}else if(UI.calView==="day")UI.calView="week";render()}
  else if(a==="cal-v"){var v2=t.dataset.v;UI.calView=v2;var base=UI.selDay||(UI.weekStart&&UI.weekStart<=now&&now<addDays(UI.weekStart,7)?sod(now):UI.weekStart)||sod(now);if(v2==="month"){UI.month=new Date(base.getFullYear(),base.getMonth(),1)}else{UI.selDay=base;UI.weekStart=monday(base)}saveUI();render()}
  else if(a==="cal-prev"){calStep(-1);render()}
  else if(a==="cal-next"){calStep(1);render()}
  else if(a==="cal-today"){UI.selDay=sod(now);UI.weekStart=monday(now);UI.month=new Date(now.getFullYear(),now.getMonth(),1);render()}
  else if(a==="cal-goday"){UI.selDay=parseLocal(t.dataset.d);UI.weekStart=monday(UI.selDay);UI.calView="day";render();try{window.scrollTo(0,0)}catch(e){}}
  else if(a==="w-today"){UI.weekStart=monday(now);render()}
  else if(a==="ics"){saveIcs(visibleEvents().filter(function(e){return e._e>now&&e.status!=="cancelled"&&e.status!=="tentative"&&e.attend!=="not"&&!e.cancelsRoutine&&!e.overrideRoutine}),"kids-sports.ics")}
  else if(a==="ics-one"){var e=allEvents().find(function(x){return x.id===t.dataset.id});if(e)saveIcs([e],(calTitle(e).normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^A-Za-z0-9]+/g,"-").replace(/^-|-$/g,"")||"event")+".ics")}
  else if(a==="fixtures"){UI.club=t.dataset.club;UI.kind="match";UI.tent="all";setView("agenda")}
  else if(a==="cancel-ask"){UI.cancelAsk=t.dataset.id;openEvent(t.dataset.id,true);var ri=document.getElementById("cx-reason");if(ri)ri.focus()}
  else if(a==="cancel-no"){UI.cancelAsk=null;if(drawerEventId)openEvent(drawerEventId,true)}
  else if(a==="hide")hideEvent(t.dataset.id,true);
  else if(a==="unhide")hideEvent(t.dataset.id,false);
  else if(a==="skip")skipSession(t.dataset.rid,t.dataset.date);
  else if(a==="unskip")unskip(t.dataset.id);
  else if(a==="layers"){UI.layers=!UI.layers;saveUI();render()}
  else if(a==="tt-add")openSlot(null,t.dataset.day?+t.dataset.day:null);
  else if(a==="tt-edit")openSlot(t.dataset.id);
  else if(a==="tt-del")delSlot(t.dataset.id);
  else if(a==="tt-import")openImport();
  else if(a==="tt-read")readSchedule();
  else if(a==="tt-save-import")saveImport();
  else if(a==="tt-goto"){setView("timetable")}
  else if(a==="br-add")addBreak();
  else if(a==="br-del")delBreak(t.dataset.id);
  else if(a==="tt-p"){UI.ttPerson=t.dataset.p;saveUI();render()}
  else if(a==="tt-day"){UI.ttDay=parseLocal(t.dataset.d);render()}
  else if(a==="tt-goday"){UI.ttDay=parseLocal(t.dataset.d);UI.ttView="day";render();try{window.scrollTo(0,0)}catch(e){}}
  else if(a==="tt-v"){UI.ttView=t.dataset.v;if(UI.ttView==="month"&&UI.ttDay.getDate()!==1){} render()}
  else if(a==="tt-prev"){ttStep(-1);render()}
  else if(a==="tt-next"){ttStep(1);render()}
  else if(a==="tt-today"){UI.ttDay=sod(NOW());render()}
  else if(a==="br-open"){openBreaks()}
  else if(a==="club-open"){openClub(t.dataset.id)}
  else if(a==="switch")switchSession(t.dataset.rid,t.dataset.date);
  else if(a==="prio")setPriority(t.dataset.a,t.dataset.b,t.dataset.win);
  else if(a==="cancel")setStatus(t.dataset.id,"cancelled");
  else if(a==="uncancel")setStatus(t.dataset.id,"confirmed");
  else if(a==="del")delEvent(t.dataset.id);
});
document.addEventListener("change",function(ev){
  var t=ev.target;
  if(t.dataset&&t.dataset.todo){setTodo(t.dataset.todo,t.checked);return}
  if(t.dataset&&t.dataset.imp!=null){var n=drawerRoot.querySelectorAll('[data-imp]:checked').length,k=((document.getElementById("i-kind")||document.getElementById("s-kind")||{}).value==="work")?"shifts":"slots";drawerRoot.querySelectorAll('[data-act="tt-save-import"]').forEach(function(b){b.textContent="Save "+n+" "+k;b.disabled=!n});return}
  if(t.id==="a-file"){addPending(t.files);t.value="";return}
  if(t.id==="a-target"){if(FILL){FILL.items[FILL.cur].target=t.value;loadItem(FILL.cur)}else{var sv=document.getElementById("a-save");if(sv)sv.textContent=t.value?"Update event":"Add to board"}return}
  if(t.id==="i-file"){addImp(t.files);t.value="";return}
  if(t.id==="s-rep"){var dw=document.getElementById("s-dayw"),dd=document.getElementById("s-datew");if(dw)dw.hidden=t.value!=="weekly";if(dd)dd.hidden=t.value==="weekly";return}
  if(t.id==="ev-file"){attachFiles(t.dataset.attach,t.files);t.value="";return}
  if(t.id==="f-club"){UI.club=t.value;render()}
  else if(t.id==="f-kind"){UI.kind=t.value;render()}
  else if(t.id==="f-opt"){UI.showOptional=t.checked;render()}
  else if(t.id==="f-tent"){UI.tent=t.value;saveUI();render()}
  else if(t.id==="f-past"){UI.showPast=t.checked;render()}
  else if(t.id==="f-hid"){UI.showHidden=t.checked;render()}
});
document.addEventListener("submit",function(ev){if(ev.target.id==="addForm"){ev.preventDefault();submitAdd()}else if(ev.target.id==="slotForm"){ev.preventDefault();saveSlot()}});
document.addEventListener("input",function(ev){if(ev.target.id==="a-paste")renderPend()});
document.addEventListener("paste",function(ev){
  if(document.getElementById("i-text")){var fl=(ev.clipboardData&&ev.clipboardData.files)||[];var im=Array.prototype.filter.call(fl,function(f){return /^image\//.test(f.type)});if(im.length){ev.preventDefault();addImp(im)}return}
  if(!document.getElementById("a-quick"))return;
  var items=(ev.clipboardData&&ev.clipboardData.files)||[];
  var imgs=Array.prototype.filter.call(items,function(f){return /^image\//.test(f.type)});
  if(imgs.length){ev.preventDefault();addPending(imgs.map(function(f,i){try{return new File([f],f.name&&f.name!=="image.png"?f.name:"Pasted screenshot "+(PEND.length+i+1)+".png",{type:f.type})}catch(e){return f}}))}
});
["dragenter","dragover"].forEach(function(n){document.addEventListener(n,function(ev){var q=ev.target.closest&&ev.target.closest("#a-quick");if(q){ev.preventDefault();q.classList.add("drag")}})});
["dragleave","drop"].forEach(function(n){document.addEventListener(n,function(ev){var q=ev.target.closest&&ev.target.closest("#a-quick");if(!q)return;q.classList.remove("drag");if(n==="drop"){ev.preventDefault();addPending(ev.dataTransfer&&ev.dataTransfer.files)}})});
document.addEventListener("keydown",function(ev){if(ev.key==="Escape"&&drawerRoot.firstChild)closeDrawer()});
window.addEventListener("hashchange",function(){var h=(location.hash||"").replace("#","");if(h==="week"){h="cal";UI.calView="week"}else if(h==="calendar"){h="cal";UI.calView="month"}if(VIEWFN[h]&&h!==UI.view){UI.view=h;render()}});
setInterval(function(){if((UI.view==="overview"||UI.view==="cal")&&!drawerRoot.firstChild)render()},60000);
try{var _mq=window.matchMedia("(max-width:860px)");(_mq.addEventListener?_mq.addEventListener.bind(_mq,"change"):_mq.addListener.bind(_mq))(function(){render()})}catch(e){}

/* ---------- data ---------- */
renderNav();
function subscribe(db){
  var docsToArr=function(snap){return snap.docs.filter(function(d){return d.exists}).map(function(d){return Object.assign({id:d.id},d.data())})};
  var onErr=function(e){if(e&&e.code==="revoked"){S.dbState="none";render()}};
  db.collection("events").onSnapshot(function(s){S.events=docsToArr(s);S.loaded.events=1;render()},onErr);
  db.collection("todos").onSnapshot(function(s){S.todos=docsToArr(s);S.loaded.todos=1;render()},onErr);
  db.collection("routine").onSnapshot(function(s){S.routine=docsToArr(s).map(function(r){r.day=+r.day;return r});S.loaded.routine=1;render()},onErr);
  db.collection("clubs").onSnapshot(function(s){S.clubs=docsToArr(s).sort(function(a,b){return (a.order||9)-(b.order||9)});S.loaded.clubs=1;render()},onErr);
  db.collection("timetable").onSnapshot(function(s){S.timetable=docsToArr(s).map(function(r){if(r.day!=null)r.day=+r.day;return r});render()},onErr);
  db.collection("breaks").onSnapshot(function(s){S.breaks=docsToArr(s);render()},onErr);
  db.collection("meta").onSnapshot(function(s){var m=docsToArr(s);S.sync=m.find(function(x){return x.id==="sync"})||null;S.loaded.meta=1;render()},onErr);
}
var cl=claude;
if(!cl||!cl.use){S.dbState="none";render()}
else{
  cl.use("db").then(function(db){
    if(!db){S.dbState="none";render();return}
    S.db=db;S.dbState="ok";subscribe(db);
  },function(){S.dbState="none";render()});
  cl.use("user").then(function(u){if(u&&u.can)u.can("data.write").then(function(c){if(c===false){S.canWrite=false;render()}})},function(){});
  cl.use("downloads").then(function(d){S.downloads=d||null;render()},function(){});
  cl.use("assets").then(function(a){S.assets=a||null},function(){});
  cl.use("sample").then(function(sm){S.sample=sm||null;if(sm&&sm.limits)sm.limits().then(function(l){S.sampleImg=(l&&l.images)||null},function(){})},function(){});
}
/* club logos: a household can add its own later; none are shipped with the app */
function setLogos(j){try{if(j&&j.l){buildLogoIdx(j.l);render()}}catch(e){}}
setTimeout(function(){if(S.dbState==="loading"){S.dbState="none";render()}},11000);

/* ---------- what the app around the board uses ---------- */
var bsub=document.querySelector(".brand div span");if(bsub)bsub.textContent=kidNamesLine();
return {S:S,UI:UI,render:render,openEvent:openEvent,openRoutine:openRoutine,openAdd:openAdd,addPending:addPending,renderPend:renderPend,showDrawer:showDrawer,themeSeg:themeSeg,setTheme:function(t){UI.theme=t;applyTheme();saveUI();render()},closeDrawer:closeDrawer,toast:toast,esc:esc,setLogos:setLogos};
}
