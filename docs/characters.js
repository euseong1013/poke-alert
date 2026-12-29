(() => {
  "use strict";
  const KEY = "poke-alert-collection-v1";
  const characters = [
    {name:"새로미",image:"sprout.png",unlockAt:1,line:"안녕! 나는 새로미야. POKÉ ALERT 사용법을 알려줄게!"},
    {name:"노란 번개",image:"lightning.png",unlockAt:2,line:"새 소식은 내가 번개처럼 알려줄게!"},
    {name:"노란 종",image:"bell.png",unlockAt:3,line:"새로운 알림이 있는지 확인해 볼까?"},
    {name:"하얀 고양이",image:"cat.png",unlockAt:4,line:"도감 완성을 향해 가고 있어!"},
    {name:"하얀 토끼",image:"rabbit.png",unlockAt:5,line:"오늘도 방문해 줘서 고마워!"},
    {name:"검은 몬스터",image:"shadow.png",unlockAt:6,line:"알림 내역도 한 번 살펴봐!"},
    {name:"갈색 둥근이",image:"brown.png",unlockAt:7,line:"발매일을 놓치지 않도록 확인해 봐."},
    {name:"회색 찡그리",image:"stone.gif.gif",unlockAt:8,line:"궁금한 소식은 공식 링크에서 확인해 줘."},
    {name:"보라 드래곤",image:"dragon.png",unlockAt:11,line:"드디어 만났네! 날개를 파닥이며 새 소식을 알려줄게!"}
  ];
  function todayKey(){
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const get=t=>parts.find(p=>p.type===t)?.value||"";
    return get("year")+"-"+get("month")+"-"+get("day");
  }
  let days=[];
  let announced=[];
  try {
    const saved=JSON.parse(localStorage.getItem(KEY)||"null");
    if(saved&&Array.isArray(saved.days)) days=[...new Set(saved.days.filter(x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
    if(saved&&Array.isArray(saved.announced)) announced=[...new Set(saved.announced.filter(x=>typeof x==="string"))];
  } catch(_){}
  const assetBase="https://raw.githubusercontent.com/euseong1013/poke-alert/main/docs/";
  const stoneGif="https://raw.githubusercontent.com/euseong1013/poke-alert/main/docs/stone.gif.gif";
  const bellGif="https://raw.githubusercontent.com/euseong1013/poke-alert/main/docs/magical-bell.gif";
  const characterImage=(character,animated=false)=>{
    if(animated&&character.name==="회색 찡그리") return stoneGif+"?v=20261219";
    if(animated&&character.name==="노란 종") return bellGif+"?v=20261219";
    if(character.name==="회색 찡그리") return assetBase+"stone.png?v=20261219";
    if(character.name==="노란 종") return assetBase+"bell.png?v=20261219";
    return assetBase+character.image+"?v=20261219";
  };
  const today=todayKey();
  const visitedToday=days.includes(today);
  const previousCount=days.length;
  if(!visitedToday) days.push(today);
  days.sort();
  let count=days.length;
  const newlyUnlocked=!visitedToday
    ? characters.find(c=>c.unlockAt>1&&c.unlockAt>previousCount&&c.unlockAt<=count&&!announced.includes(c.name)&&sessionStorage.getItem("poke-alert-unlock:"+c.name)!=="1")||null
    : null;
  if(newlyUnlocked){
    announced.push(newlyUnlocked.name);
    try{sessionStorage.setItem("poke-alert-unlock:"+newlyUnlocked.name,"1");}catch(_){}
  }
  try{localStorage.setItem(KEY,JSON.stringify({days,announced}));}catch(_){}
  let unlocked=characters.filter(c=>count>=c.unlockAt);
  let next=characters.find(c=>count<c.unlockAt);
  let percent=next?Math.min(100,Math.round(count/next.unlockAt*100)):100;
  const style=document.createElement("style");
  style.textContent=[
    ".collection-panel{margin:18px 0 20px;padding:20px;background:#fffdfb;border:1px solid #eee4ef;border-radius:20px;box-shadow:0 8px 24px #78618a12;color:#493e55}",
    ".unlock-celebration{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:22px;background:#101525c9;backdrop-filter:blur(7px);animation:unlock-overlay-in .25s ease-out}",
    ".unlock-celebration-card{width:min(420px,100%);padding:28px 22px 24px;text-align:center;border:1px solid #ffffff55;border-radius:28px;background:linear-gradient(155deg,#fffdfb,#fff1f5);box-shadow:0 24px 80px #0006;color:#493e55;animation:unlock-card-in .65s cubic-bezier(.18,.9,.25,1.25)}",
    ".unlock-celebration-title{margin:0;font-size:clamp(25px,6vw,34px);font-weight:950;letter-spacing:-1px;color:#d94d70}",
    ".unlock-celebration-image{display:block;width:min(260px,70vw);height:min(260px,70vw);object-fit:contain;margin:12px auto 8px;filter:drop-shadow(0 12px 18px #6f597344);animation:unlock-mascot-pop .8s cubic-bezier(.18,.9,.25,1.25) both}",
    ".unlock-celebration-name{margin:4px 0 18px;font-size:19px;font-weight:900;color:#51445b}",
    ".unlock-celebration-close{min-width:150px;padding:12px 24px;border:0;border-radius:999px;background:#e85d7b;color:white;font:inherit;font-size:14px;font-weight:900;cursor:pointer;box-shadow:0 5px 14px #e85d7b55}",
    "body[data-theme=dark] .unlock-celebration-card{background:linear-gradient(155deg,#252d43,#342a43);color:#f5f0fb;border-color:#ffffff2b}",
    "body[data-theme=dark] .unlock-celebration-name{color:#f5f0fb}",
    "@keyframes unlock-overlay-in{from{opacity:0}to{opacity:1}}",
    "@keyframes unlock-card-in{0%{opacity:0;transform:translateY(24px) scale(.78)}70%{transform:translateY(-4px) scale(1.035)}100%{opacity:1;transform:translateY(0) scale(1)}}",
    "@keyframes unlock-mascot-pop{0%{opacity:0;transform:scale(.35) rotate(-12deg)}65%{opacity:1;transform:scale(1.12) rotate(5deg)}100%{transform:scale(1) rotate(0)}}",
    "@media(prefers-reduced-motion:reduce){.unlock-celebration,.unlock-celebration-card,.unlock-celebration-image{animation:none!important}}",
    ".collection-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}",
    ".collection-title{margin:0;font-size:19px;font-weight:900;color:#594b60}",
    ".collection-count{font-size:13px;font-weight:800;color:var(--red)}",
    ".collection-intro{margin:5px 0 15px;color:#887d91;font-size:13px}",
    ".collection-progress{height:9px;background:#f0e8f0;border-radius:20px;overflow:hidden}",
    ".collection-progress>span{display:block;height:100%;width:var(--progress);background:linear-gradient(90deg,#e8a8bd,#b88bc9);border-radius:20px}",
    ".collection-next{margin:8px 0 16px;color:#887d91;font-size:12px}",
    ".collection-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}",
    ".collection-grid{display:flex;flex-wrap:wrap;justify-content:center;align-items:stretch;gap:10px}",
    ".collection-grid>.collection-character{flex:0 1 160px;max-width:160px}",
    ".collection-character{appearance:none}",
    ".collection-character{min-width:0;padding:12px 5px 10px;text-align:center;border:1px solid #eee4ef;border-radius:16px;background:#fffdfb;box-shadow:0 4px 14px #78618a0a;color:#493e55;cursor:pointer;font:inherit;width:100%}",
    ".collection-character:focus-visible{outline:3px solid #d98aa4;outline-offset:2px}",
    ".collection-character[aria-pressed=true]{border-color:#d98aa4;background:#fff4f7;box-shadow:0 0 0 2px #f6dbe5}",
    ".collection-character .avatar{position:relative;display:grid;place-items:center;width:116px;height:116px;margin:0 auto 8px;border-radius:0;background:transparent;overflow:visible}",
    ".collection-character .avatar img,.collection-character .avatar canvas{position:relative;z-index:1;width:100%;height:100%;padding:0;object-fit:contain;border-radius:0;background:transparent}",
    ".collection-character .avatar canvas{display:block}",
    ".collection-character.is-selected .avatar img{display:block}",
    ".collection-character.is-selected .avatar canvas{display:none}",
    ".collection-character.dragon-unlocked .avatar{isolation:isolate;animation:dragon-float 1.8s ease-in-out infinite}",
    ".collection-character.unlock-celebrate .avatar{isolation:isolate;animation:unlock-pop 1s cubic-bezier(.2,.8,.2,1) 2}",
    ".collection-character.unlock-celebrate .avatar:before,.collection-character.unlock-celebrate .avatar:after{content:\"\";position:absolute;inset:8%;z-index:0;border-radius:50%;pointer-events:none}",
    ".collection-character.unlock-celebrate .avatar:before{border:2px solid var(--unlock-color,#d9a5e8);animation:unlock-ring 1s ease-out 2}",
    ".collection-character.unlock-celebrate .avatar:after{background:radial-gradient(circle at 15% 25%,#fff 0 2px,transparent 3px),radial-gradient(circle at 82% 20%,#fff 0 2px,transparent 3px),radial-gradient(circle at 88% 75%,var(--unlock-color,#d9a5e8) 0 3px,transparent 4px),radial-gradient(circle at 18% 78%,var(--unlock-color,#d9a5e8) 0 3px,transparent 4px);animation:unlock-sparkle .8s ease-out 2}",
    ".collection-character.effect-bell{--unlock-color:#f2c94c}.collection-character.effect-cat{--unlock-color:#f19cbd}.collection-character.effect-rabbit{--unlock-color:#a9d8ef}.collection-character.effect-shadow{--unlock-color:#9c83c9}.collection-character.effect-brown{--unlock-color:#c99568}.collection-character.effect-stone{--unlock-color:#aab4c2}.collection-character.effect-dragon{--unlock-color:#b58bea}",
    "body[data-theme=dark] .collection-character{background:#20283b;border-color:#30394d;color:#f4f2fb}",
    "body[data-theme=dark] .collection-character[aria-pressed=true]{background:#34304a;border-color:#b58bea}",
    "body[data-theme=dark] .collection-character.locked{background:#1b2232;color:#a9b0c2}",
    "body[data-theme=dark] .collection-character.effect-bell.is-selected .avatar img{mix-blend-mode:screen}",
    "body[data-theme=dark] .collection-guide.effect-bell .guide-avatar img{mix-blend-mode:screen}",
    ".collection-character.effect-bell.unlock-celebrate .avatar{transform-origin:50% 18%;animation:bell-fairy-enter 1.15s cubic-bezier(.2,.8,.2,1) 2}",
    ".collection-character.effect-bell.unlock-celebrate .avatar:before{inset:-9%;border:0;background:radial-gradient(ellipse at center,#17151d 0%,#17151d 42%,#17151d00 72%);box-shadow:0 0 24px #17151d88;animation:bell-stage 1.15s ease-out 2}",
    ".collection-character.effect-bell.unlock-celebrate .avatar:after{background:radial-gradient(circle at 15% 25%,#fff7bd 0 3px,transparent 4px),radial-gradient(circle at 82% 20%,#ffe27a 0 3px,transparent 4px),radial-gradient(circle at 88% 75%,#fff 0 2px,transparent 3px),radial-gradient(circle at 18% 78%,#f2c94c 0 3px,transparent 4px);animation:unlock-sparkle .8s ease-out 3}",
    "@keyframes bell-fairy-enter{0%{transform:translateY(20px) scale(.45) rotate(-18deg);opacity:0;filter:drop-shadow(0 0 0 #f2c94c)}35%{opacity:1}58%{transform:translateY(-5px) scale(1.12) rotate(10deg);filter:drop-shadow(0 0 18px #f2c94c)}76%{transform:translateY(0) scale(.98) rotate(-6deg)}100%{transform:translateY(0) scale(1) rotate(0);filter:drop-shadow(0 0 7px #f2c94c)}}",
    "@keyframes bell-stage{0%{transform:scale(.45);opacity:0}30%{opacity:1}100%{transform:scale(1.2);opacity:.2}}",
    ".collection-character.effect-cat.unlock-celebrate .avatar:after{background:radial-gradient(circle at 20% 25%,#f19cbd 0 4px,transparent 5px),radial-gradient(circle at 80% 25%,#f19cbd 0 4px,transparent 5px),radial-gradient(circle at 50% 8%,#fff 0 3px,transparent 4px)}",
    ".collection-character.effect-rabbit.unlock-celebrate .avatar{animation:unlock-hop .7s ease-out 3}",
    ".collection-character.effect-shadow.unlock-celebrate .avatar:before{background:radial-gradient(ellipse,#9c83c955,transparent 70%);border:0;filter:blur(5px)}",
    ".collection-character.effect-brown.unlock-celebrate .avatar:before{inset:0;border-width:5px;border-style:dotted}",
    ".collection-character.effect-stone.unlock-celebrate .avatar{animation:unlock-stone .9s ease-out 2}",
    ".collection-character.effect-dragon.unlock-celebrate .avatar{animation:dragon-unlock 1.1s ease-out 3}",
    "@keyframes unlock-pop{0%{transform:scale(.72);filter:drop-shadow(0 0 0 var(--unlock-color))}65%{transform:scale(1.13);filter:drop-shadow(0 0 16px var(--unlock-color))}100%{transform:scale(1);filter:drop-shadow(0 0 5px var(--unlock-color))}}",
    "@keyframes unlock-ring{0%{transform:scale(.55);opacity:0}35%{opacity:1}100%{transform:scale(1.45);opacity:0}}",
    "@keyframes unlock-sparkle{0%{transform:scale(.65) rotate(0);opacity:0}40%{opacity:1}100%{transform:scale(1.25) rotate(35deg);opacity:0}}",
    "@keyframes unlock-bell{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}",
    "@keyframes unlock-hop{0%,100%{transform:translateY(0)}45%{transform:translateY(-17px) scale(1.06)}}",
    "@keyframes unlock-stone{0%,100%{transform:translateY(0)}25%{transform:translateY(-5px) rotate(-4deg)}50%{transform:translateY(0) rotate(4deg)}75%{transform:translateY(-3px)}}",
    "@keyframes dragon-unlock{0%{transform:scale(.65) rotate(-12deg);filter:drop-shadow(0 0 0 #c99aff)}55%{transform:scale(1.22) rotate(8deg);filter:drop-shadow(0 0 18px #c99aff)}100%{transform:scale(1) rotate(0);filter:drop-shadow(0 0 5px #c99aff)}}",
    ".collection-character.dragon-unlocked .avatar:before,.collection-character.dragon-unlocked .avatar:after{content:\"\";position:absolute;top:15px;width:20px;height:25px;background:#b58bea;border:2px solid #7651a5;z-index:0}",
    ".collection-character.dragon-unlocked .avatar:before{left:-8px;border-radius:100% 0 70% 20%;transform-origin:right bottom;animation:dragon-left-wing .42s ease-in-out infinite alternate}",
    ".collection-character.dragon-unlocked .avatar:after{right:-8px;border-radius:0 100% 20% 70%;transform-origin:left bottom;animation:dragon-right-wing .42s ease-in-out infinite alternate}",
    "@keyframes dragon-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}",
    "@keyframes dragon-left-wing{from{transform:rotate(24deg) scaleY(.78)}to{transform:rotate(-28deg) scaleY(1.08)}}",
    "@keyframes dragon-right-wing{from{transform:rotate(-24deg) scaleY(.78)}to{transform:rotate(28deg) scaleY(1.08)}}",
    ".collection-character strong{display:block;font-size:12px;line-height:1.4;overflow-wrap:anywhere}",
    ".collection-character small{display:block;margin-top:3px;color:#887d91;font-size:10px}",
    ".collection-character.locked .avatar img{filter:grayscale(1);opacity:.42}",
    ".collection-character.locked strong{color:#9a8e9e}",
    ".collection-guide{position:fixed;right:14px;top:14px;z-index:40;display:flex;flex-direction:column;align-items:flex-end;gap:6px;max-width:min(270px,calc(100vw - 24px));pointer-events:none}",
    ".collection-guide .guide-avatar{display:grid;place-items:center;flex:none;width:62px;height:62px;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;overflow:visible;cursor:pointer;pointer-events:auto}",
    ".collection-guide .guide-avatar:focus-visible{outline:3px solid #d98aa4;outline-offset:4px;border-radius:14px}",
    ".saeromi-welcome{position:fixed;inset:0;z-index:1100;display:grid;place-items:center;padding:18px;background:#101525d9;backdrop-filter:blur(8px)}",
    ".saeromi-welcome-card{width:min(480px,100%);max-height:min(88vh,760px);overflow:auto;padding:24px 22px 20px;text-align:center;border:1px solid #ffffff55;border-radius:26px;background:linear-gradient(155deg,#fffdfb,#f0f8e9);box-shadow:0 24px 80px #0006;color:#493e55;animation:unlock-card-in .65s cubic-bezier(.18,.9,.25,1.25)}",
    ".saeromi-welcome-card h2{margin:0;color:#57934b;font-size:clamp(25px,6vw,34px);font-weight:950}",
    ".saeromi-welcome-card img{display:block;width:min(220px,58vw);height:min(190px,48vw);object-fit:contain;margin:8px auto;filter:drop-shadow(0 8px 10px #315b2633);animation:none}",
    ".saeromi-animation-stage{position:relative;display:block;width:min(220px,58vw);height:min(190px,48vw);margin:8px auto;filter:drop-shadow(0 8px 10px #315b2633)}",
    ".saeromi-animation-stage img{position:absolute;inset:0;width:100%;height:100%;margin:0;object-fit:contain;animation:none}",
    ".saeromi-animation-stage .saeromi-rest{z-index:0}",
    ".saeromi-animation-stage .saeromi-motion{z-index:1;opacity:1;transition:opacity 500ms ease}",

    ".saeromi-welcome-copy{min-height:58px;margin:8px auto 16px;font-size:15px;font-weight:750;line-height:1.65}",
    ".saeromi-welcome-actions{display:flex;justify-content:center;gap:9px;flex-wrap:wrap}",
    ".saeromi-welcome-actions button{padding:11px 19px;border:0;border-radius:999px;background:#68a85b;color:white;font:inherit;font-weight:850;cursor:pointer}",
    ".saeromi-welcome-actions .secondary{background:#e9e5ec;color:#594f60}",
    "body[data-theme=dark] .saeromi-welcome-card{background:linear-gradient(155deg,#263148,#263c35);color:#f5f0fb;border-color:#ffffff2b}",
    "@keyframes saeromi-grow{0%{opacity:0;transform:translateY(34px) scale(.18) rotate(-9deg)}48%{opacity:1;transform:translateY(-8px) scale(1.07) rotate(3deg)}72%{transform:translateY(2px) scale(.97) rotate(-1.5deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(0)}}",
    "@media(prefers-reduced-motion:reduce){.saeromi-welcome-card,.saeromi-welcome-card img{animation:none!important}}",
    ".collection-guide .guide-avatar img{width:100%;height:100%;object-fit:contain;background:transparent;filter:drop-shadow(0 3px 5px #0003)}",
    ".collection-guide .guide-bubble{padding:9px 11px;border:1px solid #eee4ef;border-radius:14px 3px 14px 14px;background:#fffdfb;color:#493e55;box-shadow:0 5px 20px #0002;font-size:12px;font-weight:700;line-height:1.4}",
    ".collection-guide .guide-bubble small{display:block;margin-top:3px;color:#887d91;font-size:10px;font-weight:500}",
    "@media(prefers-reduced-motion:reduce){.collection-character.dragon-unlocked .avatar,.collection-character.dragon-unlocked .avatar:before,.collection-character.dragon-unlocked .avatar:after,.collection-character.unlock-celebrate .avatar,.collection-character.unlock-celebrate .avatar:before,.collection-character.unlock-celebrate .avatar:after{animation:none!important}}",
    "@media(max-width:600px){.collection-panel{padding:15px}.collection-grid{gap:8px}.collection-grid>.collection-character{flex:0 1 calc((100% - 16px)/3);max-width:160px}.collection-character{padding:10px 3px}.collection-character .avatar{width:98px;height:98px}.collection-guide{right:8px;top:8px;max-width:190px}.collection-guide .guide-avatar{width:48px;height:48px}.collection-guide .guide-bubble{max-width:185px;font-size:11px}}"
  ].join("");
  document.head.appendChild(style);
  const panel=document.createElement("section");
  panel.className="collection-panel";
  panel.setAttribute("aria-labelledby","collection-title");
  const cards=characters.map(c=>{
    const open=count>=c.unlockAt;
    const effectTypes={3:"bell",4:"cat",5:"rabbit",6:"shadow",7:"brown",8:"stone",11:"dragon"};
    const imageUrl=characterImage(c);
    return '<button type="button" class="collection-character'+(open?'':' locked')+(effectTypes[c.unlockAt]?" effect-"+effectTypes[c.unlockAt]:"")+'" data-character="'+c.name+'" '+(open?'':'disabled')+' aria-pressed="false" aria-label="'+c.name+' 선택"><span class="avatar"><img src="'+imageUrl+'" alt="" loading="eager" decoding="async"></span><strong>'+c.name+'</strong><small>'+(open?'해금 완료':c.unlockAt+'회 방문 시 해금')+'</small></button>';
  }).join("");;
  panel.innerHTML=
    '<div class="collection-head"><h2 class="collection-title" id="collection-title">내 캐릭터 도감</h2><span class="collection-count">'+unlocked.length+' / '+characters.length+'마리 해금</span></div>'+
    '<p class="collection-intro">매일 방문하면 새로운 친구를 만날 수 있어요.</p>'+
    '<div class="collection-progress" role="progressbar" aria-label="다음 캐릭터 해금 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'" style="--progress:'+percent+'%"><span></span></div>'+
    '<p class="collection-next">'+(next?'다음 캐릭터까지 '+(next.unlockAt-count)+'일 더 방문해 주세요. ('+count+' / '+next.unlockAt+'회)':'축하해요! 모든 캐릭터를 만났어요.')+'</p>'+
    '<div class="collection-grid">'+cards+'</div>';
  // Small mascot accents inside each relevant page.
  const pageMascots=[
    {selector:"#products-panel",image:"lightning.png",alt:"노란 번개",message:"새로운 카드 소식을 번개처럼 찾아볼게!"},
    {selector:"#raffles-panel",image:"bell.png",alt:"노란 종",message:"추첨 일정도 놓치지 말고 확인해 봐!"},
    {selector:"#schedulePanel",image:"rabbit.png",alt:"하얀 토끼",message:"중요한 날짜를 달력에서 확인해 봐!"},
    {selector:"#settings-panel",image:"cat.png",alt:"하얀 고양이",message:"편한 방식으로 POKÉ ALERT를 설정해 줘!"}
  ];
  pageMascots.forEach(item=>{
    const target=document.querySelector(item.selector);
    if(!target||target.querySelector(".page-mascot")) return;
    const accent=document.createElement("div");
    accent.className="page-mascot";
    const img=document.createElement("img");
    img.src=assetBase+item.image+"?v=20261218";
    img.alt=item.alt;
    img.loading="lazy";
    const caption=document.createElement("span");
    caption.textContent=item.message;
    accent.append(img,caption);
    target.appendChild(accent);
  });
  const mascotStyle=document.createElement("style");
  mascotStyle.textContent=[
    ".page-mascot{display:flex;flex-direction:row-reverse;align-items:center;justify-content:flex-start;gap:16px;margin:22px 8px 0;min-height:178px;pointer-events:none}",
    ".page-mascot img{display:block;width:176px;height:176px;object-fit:contain;filter:drop-shadow(0 4px 7px #00000022)}",
    ".page-mascot span{display:block;max-width:300px;padding:0;border:0;border-radius:0;background:transparent;color:var(--app-text);font-size:16px;font-weight:800;line-height:1.55;box-shadow:none}",
    "body[data-theme=dark] .page-mascot span{background:#273148;border-color:#3a4660;color:#f1eefa}",
    "body[data-theme=dark] .page-mascot img{filter:drop-shadow(0 3px 5px #0008)}",
    "@media(max-width:520px){.page-mascot{gap:10px;margin-top:16px;min-height:128px}.page-mascot img{width:126px;height:126px}.page-mascot span{display:block;font-size:13px;max-width:190px}}"
  ].join("");
  document.head.appendChild(mascotStyle);
  const status=document.querySelector(".status-grid");
  if(status) status.insertAdjacentElement("afterend",panel);
  let guideCharacter=unlocked[0]||characters[0];
  let speechIndex=0;
  let speechInterval=10000;
  let currentNewsTitle="";
  const guide=document.createElement("aside");
  guide.className="collection-guide";
  guide.setAttribute("aria-label","캐릭터 안내");
  guide.innerHTML='<button type="button" class="guide-avatar" aria-label="새로미에게 사용 방법 다시 물어보기"><img src="'+characterImage(guideCharacter)+'" alt=""></button><span class="guide-bubble" aria-live="polite"></span>';
  document.body.appendChild(guide);
  const guideBubble=guide.querySelector(".guide-bubble");
  const speechMessages=character=>[
    character.line,
    "새로운 소식이 있는지 같이 확인해 보자!",
    "신상품과 추첨 일정은 공식 링크에서 확인할 수 있어.",
    "오늘도 POKÉ ALERT에 방문해 줘서 고마워!",
    "알림을 놓치지 않게 최신 소식을 살펴봐!"
  ];
  let activeMessages=speechMessages(guideCharacter);
  function showSpeech(){
    const message=activeMessages[speechIndex%activeMessages.length];
    guideBubble.replaceChildren(document.createTextNode(message));
    const small=document.createElement("small");
    small.textContent=currentNewsTitle
      ? "최근 감지된 신상품: "+currentNewsTitle
      : "오늘 방문 "+count+"일째 · "+guideCharacter.name;
    guideBubble.appendChild(small);
    speechIndex=(speechIndex+1)%activeMessages.length;
  }
  function startSpeechTimer(){
    window.clearInterval(window.__pokeAlertSpeechTimer);
    window.__pokeAlertSpeechTimer=window.setInterval(showSpeech,speechInterval);
  }

  const onboardingSteps=[
    "안녕! 나는 새로미야. 처음 온 친구들을 안내해 주는 POKÉ ALERT 도우미야!",
    "첫 화면에서는 포켓몬 카드 신상품 소식을 확인할 수 있어. 새로 올라온 소식을 놓치지 마!",
    "추첨·응모 탭에서는 카드 추첨 소식과 참여 기간을 확인할 수 있어.",
    "알림과 일정, 설정도 살펴봐. 궁금할 때는 오른쪽 위 새로미를 누르면 안내를 다시 볼 수 있어!",
    "안내 끝! 이제 POKÉ ALERT를 편하게 둘러봐. 반가워!"
  ];
  let onboardingIndex=0;
  function openSaeromiGuide(firstVisit=false){
    if(document.querySelector(".saeromi-welcome")) return;
    onboardingIndex=0;
    const modal=document.createElement("div");
    modal.className="saeromi-welcome";
    modal.setAttribute("role","dialog");
    modal.setAttribute("aria-modal","true");
    modal.setAttribute("aria-labelledby","saeromi-welcome-title");
    modal.innerHTML='<div class="saeromi-welcome-card"><h2 id="saeromi-welcome-title">안녕! 나는 새로미야!</h2>'+(firstVisit?'<span class="saeromi-animation-stage"><img class="saeromi-rest" src="'+assetBase+'sprout.png?v=20261220" alt=""><img class="saeromi-motion" src="'+assetBase+'saeromi-website.gif?v=20261220" alt="새로미"></span>':'<img src="'+assetBase+'sprout.png?v=20261220" alt="새로미">')+'<p class="saeromi-welcome-copy"></p><div class="saeromi-welcome-actions"><button type="button" class="secondary saeromi-prev">이전</button><button type="button" class="saeromi-next">다음</button><button type="button" class="secondary saeromi-skip">닫기</button></div></div>';
    // GIF와 정지 이미지를 겹쳐 놓고 GIF만 페이드아웃해 자연스럽게 멈춘 모습으로 연결합니다.
    const welcomeMotion=modal.querySelector(".saeromi-motion");
    if(firstVisit&&welcomeMotion){
      welcomeMotion.addEventListener("load",()=>{
        window.setTimeout(()=>{
          if(modal.isConnected) welcomeMotion.style.opacity="0";
        },2880);
      },{once:true});
    }
    const copy=modal.querySelector(".saeromi-welcome-copy");
    const prev=modal.querySelector(".saeromi-prev");
    const next=modal.querySelector(".saeromi-next");
    function renderStep(){
      copy.textContent=onboardingSteps[onboardingIndex];
      prev.hidden=onboardingIndex===0;
      next.textContent=onboardingIndex===onboardingSteps.length-1?"완료":"다음";
    }
    function close(){
      try{localStorage.setItem("poke-alert-onboarding-v1","done");}catch(_){}
      modal.remove();
    }
    prev.addEventListener("click",()=>{onboardingIndex=Math.max(0,onboardingIndex-1);renderStep();});
    next.addEventListener("click",()=>{if(onboardingIndex===onboardingSteps.length-1){close();return;}onboardingIndex++;renderStep();});
    modal.querySelector(".saeromi-skip").addEventListener("click",close);
    modal.addEventListener("click",event=>{if(event.target===modal) close();});
    document.addEventListener("keydown",function onGuideKey(event){
      if(event.key==="Escape"&&document.body.contains(modal)){close();document.removeEventListener("keydown",onGuideKey);}
    });
    document.body.appendChild(modal);
    renderStep();
    next.focus();
  }
  guide.querySelector(".guide-avatar").addEventListener("click",()=>openSaeromiGuide(false));
  let showFirstWelcome=false;
  try{
    showFirstWelcome=!localStorage.getItem("poke-alert-onboarding-v1");
  }catch(_){}

  let accountCollectionReady=false;
  const characterIds={
    "새로미":"saeromi","노란 번개":"yellow-lightning","노란 종":"yellow-bell",
    "하얀 고양이":"white-cat","하얀 토끼":"white-rabbit","검은 몬스터":"black-monster",
    "갈색 둥근이":"brown-round","회색 찡그리":"gray-stone","보라 드래곤":"purple-dragon"
  };
  function selectCharacter(character){
    guideCharacter=character;
    speechIndex=0;
    activeMessages=speechMessages(character);
    guide.classList.toggle("effect-bell",character.name==="노란 종");
    // 오른쪽 위 안내 캐릭터는 기존 정지 이미지로 유지하고, GIF는 도감 선택 카드에서만 재생합니다.
    guide.querySelector(".guide-avatar img").src=characterImage(character);
    panel.querySelectorAll(".collection-character").forEach(card=>{
      const selected=card.dataset.character===character.name;
      card.setAttribute("aria-pressed",String(selected));
      card.classList.toggle("is-selected",selected);
      const image=card.querySelector(".avatar img");
      if(selected){
        image.hidden=false;
        image.src=characterImage(character,true);
      }else{
        const other=characters.find(item=>item.name===card.dataset.character);
        image.hidden=false;
        image.src=characterImage(other);
      }
    });
    showSpeech();
    startSpeechTimer();
    if(accountCollectionReady){
      fetch("/api/collection",{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({characterId:characterIds[character.name]})}).catch(()=>{});
    }
  }
  async function syncAccountCollection(){
    try{
      const meResponse=await fetch("/api/me",{credentials:"same-origin",cache:"no-store"});
      if(!meResponse.ok)return;
      const me=await meResponse.json();
      if(!me.authenticated||me.status!=="ready")return;
      const visitResponse=await fetch("/api/visits",{method:"POST",credentials:"same-origin",cache:"no-store"});
      if(!visitResponse.ok)return;
      const visit=await visitResponse.json();
      const allowed=new Set(Array.isArray(visit.unlockedCharacterIds)?visit.unlockedCharacterIds:[]);
      unlocked=characters.filter(character=>allowed.has(characterIds[character.name]));
      count=Number(visit.visitCount)||0;
      next=characters.find(character=>!allowed.has(characterIds[character.name]));
      percent=next?Math.min(100,Math.round(count/next.unlockAt*100)):100;
      const countNode=panel.querySelector(".collection-count");
      const progress=panel.querySelector(".collection-progress");
      const nextNode=panel.querySelector(".collection-next");
      if(countNode)countNode.textContent=unlocked.length+" / "+characters.length+"마리 해금";
      if(progress){progress.style.setProperty("--progress",percent+"%");progress.setAttribute("aria-valuenow",String(percent));}
      if(nextNode)nextNode.textContent=next
        ?"다음 캐릭터까지 "+Math.max(0,next.unlockAt-count)+"일 더 방문해 주세요. ("+count+" / "+next.unlockAt+"회)"
        :"축하해요! 모든 캐릭터를 만났어요.";
      panel.querySelectorAll(".collection-character").forEach(card=>{
        const character=characters.find(item=>item.name===card.dataset.character);
        if(!character)return;
        const isUnlocked=allowed.has(characterIds[character.name]);
        card.disabled=!isUnlocked;
        card.classList.toggle("locked",!isUnlocked);
        const small=card.querySelector("small");
        if(small)small.textContent=isUnlocked?"해금 완료":character.unlockAt+"회 방문 시 해금";
      });
      const collectionResponse=await fetch("/api/collection",{credentials:"same-origin",cache:"no-store"});
      if(!collectionResponse.ok)return;
      const saved=await collectionResponse.json();
      const selectedRow=(saved.characters||[]).find(item=>Number(item.selected)===1);
      const selectedCharacter=characters.find(item=>characterIds[item.name]===selectedRow?.character_id);
      accountCollectionReady=true;
      if(selectedCharacter)selectCharacter(selectedCharacter);
    }catch(_){}
  }
  panel.querySelectorAll(".collection-character").forEach(card=>{
    card.addEventListener("click",()=>{
      if(card.disabled)return;
      const character=characters.find(item=>item.name===card.dataset.character);
      if(character) selectCharacter(character);
    });
  });
  try{
    const savedInterval=localStorage.getItem("poke-alert-speech-interval");
    if(savedInterval==="15") speechInterval=15000;
  }catch(_){}
  window.addEventListener("poke-alert-speech-interval",event=>{
    speechInterval=event.detail==="15"?15000:10000;
    speechIndex=0;
    showSpeech();
    startSpeechTimer();
  });
  syncAccountCollection();
  fetch("data.json?t="+Date.now(),{cache:"no-store"})
    .then(response=>response.ok?response.json():null)
    .then(data=>{
      const first=Array.isArray(data?.products)?data.products.find(item=>item&&typeof item.title==="string"&&item.title.trim()):null;
      currentNewsTitle=first?first.title:"";
      showSpeech();
    })
    .catch(()=>{});
  showSpeech();
  startSpeechTimer();
  guide.querySelector(".guide-avatar img").src=characterImage(guideCharacter);
  if(showFirstWelcome) openSaeromiGuide(true);
  if(newlyUnlocked){
    const celebration=document.createElement("div");
    celebration.className="unlock-celebration";
    celebration.setAttribute("role","dialog");
    celebration.setAttribute("aria-modal","true");
    celebration.setAttribute("aria-labelledby","unlock-celebration-title");
    celebration.innerHTML='<div class="unlock-celebration-card"><h2 class="unlock-celebration-title" id="unlock-celebration-title">새로운 친구!</h2><img class="unlock-celebration-image" alt=""><p class="unlock-celebration-name"></p><button type="button" class="unlock-celebration-close">만나러 가기</button></div>';
    const image=celebration.querySelector(".unlock-celebration-image");
    image.src=characterImage(newlyUnlocked,true);
    image.alt=newlyUnlocked.name;
    celebration.querySelector(".unlock-celebration-name").textContent=newlyUnlocked.name;
    const closeCelebration=()=>celebration.remove();
    celebration.querySelector(".unlock-celebration-close").addEventListener("click",closeCelebration);
    celebration.addEventListener("click",event=>{if(event.target===celebration) closeCelebration();});
    document.addEventListener("keydown",function onUnlockKey(event){
      if(event.key==="Escape"&&document.body.contains(celebration)){
        closeCelebration();
        document.removeEventListener("keydown",onUnlockKey);
      }
    });
    document.body.appendChild(celebration);
    celebration.querySelector(".unlock-celebration-close").focus();
  }
})();