(() => {
  "use strict";
  const KEY = "poke-alert-collection-v1";
  const characters = [
    {name:"초록 새싹",image:"sprout.png",unlockAt:1,line:"안녕! 오늘도 새로운 소식을 찾아볼까?"},
    {name:"노란 번개",image:"lightning.png",unlockAt:2,line:"새 소식은 내가 번개처럼 알려줄게!"},
    {name:"노란 종",image:"bell.png",unlockAt:3,line:"새로운 알림이 있는지 확인해 볼까?"},
    {name:"하얀 고양이",image:"cat.png",unlockAt:4,line:"도감 완성을 향해 가고 있어!"},
    {name:"하얀 토끼",image:"rabbit.png",unlockAt:5,line:"오늘도 방문해 줘서 고마워!"},
    {name:"검은 몬스터",image:"shadow.png",unlockAt:6,line:"알림 내역도 한 번 살펴봐!"},
    {name:"갈색 둥근이",image:"brown.png",unlockAt:7,line:"발매일을 놓치지 않도록 확인해 봐."},
    {name:"회색 찡그리",image:"stone.png",unlockAt:8,line:"궁금한 소식은 공식 링크에서 확인해 줘."},
    {name:"보라 드래곤",image:"dragon.png",unlockAt:11,line:"드디어 만났네! 날개를 파닥이며 새 소식을 알려줄게!"}
  ];
  function todayKey(){
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const get=t=>parts.find(p=>p.type===t)?.value||"";
    return get("year")+"-"+get("month")+"-"+get("day");
  }
  let days=[];
  try {
    const saved=JSON.parse(localStorage.getItem(KEY)||"null");
    if(saved&&Array.isArray(saved.days)) days=[...new Set(saved.days.filter(x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
  } catch(_){}
  const today=todayKey();
  if(!days.includes(today)) days.push(today);
  days.sort();
  try{localStorage.setItem(KEY,JSON.stringify({days}));}catch(_){}
  const count=days.length;
  const unlocked=characters.filter(c=>count>=c.unlockAt);
  const next=characters.find(c=>count<c.unlockAt);
  const percent=next?Math.min(100,Math.round(count/next.unlockAt*100)):100;
  const style=document.createElement("style");
  style.textContent=[
    ".collection-panel{margin:18px 0 20px;padding:20px;background:rgba(17,18,27,.82);border:1px solid rgba(255,255,255,.13);border-radius:18px;box-shadow:0 8px 28px #0005;color:#f2f3f6}",
    ".collection-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}",
    ".collection-title{margin:0;font-size:19px;font-weight:900;color:#fff}",
    ".collection-count{font-size:13px;font-weight:800;color:var(--red)}",
    ".collection-intro{margin:5px 0 15px;color:#c2bfca;font-size:13px}",
    ".collection-progress{height:9px;background:var(--line);border-radius:20px;overflow:hidden}",
    ".collection-progress>span{display:block;height:100%;width:var(--progress);background:linear-gradient(90deg,#ff9aaa,#e51b2b);border-radius:20px}",
    ".collection-next{margin:8px 0 16px;color:#c2bfca;font-size:12px}",
    ".collection-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}",
    ".collection-character{min-width:0;padding:12px 5px 10px;text-align:center;border:1px solid rgba(255,255,255,.13);border-radius:16px;background:rgba(255,255,255,.055);box-shadow:0 4px 14px #0003}",
    ".collection-character .avatar{position:relative;display:grid;place-items:center;width:116px;height:116px;margin:0 auto 8px;border-radius:0;background:transparent;overflow:visible}",
    ".collection-character .avatar img{position:relative;z-index:1;width:100%;height:100%;padding:0;object-fit:contain;border-radius:0;background:transparent}",
    ".collection-character.dragon-unlocked .avatar{isolation:isolate;animation:dragon-float 1.8s ease-in-out infinite}",
    ".collection-character.dragon-celebrate .avatar{animation:dragon-unlock 1.1s ease-out 3}",
    "@keyframes dragon-unlock{0%{transform:scale(.65) rotate(-12deg);filter:drop-shadow(0 0 0 #c99aff)}55%{transform:scale(1.22) rotate(8deg);filter:drop-shadow(0 0 18px #c99aff)}100%{transform:scale(1) rotate(0);filter:drop-shadow(0 0 5px #c99aff)}}",
    ".collection-character.dragon-unlocked .avatar:before,.collection-character.dragon-unlocked .avatar:after{content:\"\";position:absolute;top:15px;width:20px;height:25px;background:#b58bea;border:2px solid #7651a5;z-index:0}",
    ".collection-character.dragon-unlocked .avatar:before{left:-8px;border-radius:100% 0 70% 20%;transform-origin:right bottom;animation:dragon-left-wing .42s ease-in-out infinite alternate}",
    ".collection-character.dragon-unlocked .avatar:after{right:-8px;border-radius:0 100% 20% 70%;transform-origin:left bottom;animation:dragon-right-wing .42s ease-in-out infinite alternate}",
    "@keyframes dragon-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}",
    "@keyframes dragon-left-wing{from{transform:rotate(24deg) scaleY(.78)}to{transform:rotate(-28deg) scaleY(1.08)}}",
    "@keyframes dragon-right-wing{from{transform:rotate(-24deg) scaleY(.78)}to{transform:rotate(28deg) scaleY(1.08)}}",
    ".collection-character strong{display:block;font-size:12px;line-height:1.4;overflow-wrap:anywhere}",
    ".collection-character small{display:block;margin-top:3px;color:#b8b8c4;font-size:10px}",
    ".collection-character.locked .avatar img{filter:grayscale(1);opacity:.42}",
    ".collection-character.locked strong{color:#c2bfca}",
    ".collection-guide{position:fixed;right:18px;bottom:18px;z-index:20;display:flex;align-items:flex-end;gap:9px;max-width:min(370px,calc(100vw - 28px));pointer-events:none}",
    ".collection-guide .guide-avatar{display:grid;place-items:center;flex:none;width:92px;height:92px;border:0;border-radius:0;background:transparent;box-shadow:none;overflow:visible}",
    ".collection-guide .guide-avatar img{width:100%;height:100%;object-fit:contain;background:transparent;filter:drop-shadow(0 3px 5px #0003)}",
    ".collection-guide .guide-bubble{padding:11px 13px;border:1px solid var(--line);border-radius:15px 15px 3px 15px;background:var(--panel);color:var(--ink);box-shadow:0 5px 20px #0002;font-size:13px;font-weight:700;line-height:1.45}",
    ".collection-guide .guide-bubble small{display:block;margin-top:3px;color:var(--sub);font-size:10px;font-weight:500}",
    "@media(prefers-reduced-motion:reduce){.collection-character.dragon-unlocked .avatar,.collection-character.dragon-unlocked .avatar:before,.collection-character.dragon-unlocked .avatar:after{animation:none!important}}",
    "@media(max-width:600px){.collection-panel{padding:15px}.collection-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.collection-character{padding:10px 3px}.collection-character .avatar{width:98px;height:98px}.collection-guide{right:10px;bottom:10px}.collection-guide .guide-avatar{width:70px;height:70px}.collection-guide .guide-bubble{max-width:220px;font-size:12px}}"
  ].join("");
  document.head.appendChild(style);
  const panel=document.createElement("section");
  panel.className="collection-panel";
  panel.setAttribute("aria-labelledby","collection-title");
  const cards=characters.map(c=>{
    const open=count>=c.unlockAt;
    const celebrate=open&&c.unlockAt===11&&count===11;
    const imageUrl=new URL(c.image,document.baseURI).href+'?v=20261216';
    return '<div class="collection-character'+(open?'':' locked')+(open&&c.name==="보라 드래곤"?' dragon-unlocked':'')+(celebrate?' dragon-celebrate':'')+'"><span class="avatar"><img src="'+imageUrl+'" alt="'+c.name+'" loading="eager" decoding="async"></span><strong>'+c.name+'</strong><small>'+(open?'해금 완료':c.unlockAt+'회 방문 시 해금')+'</small></div>';
  }).join("");;
  panel.innerHTML=
    '<div class="collection-head"><h2 class="collection-title" id="collection-title">내 캐릭터 도감</h2><span class="collection-count">'+unlocked.length+' / '+characters.length+'마리 해금</span></div>'+
    '<p class="collection-intro">매일 방문하면 새로운 친구를 만날 수 있어요.</p>'+
    '<div class="collection-progress" role="progressbar" aria-label="다음 캐릭터 해금 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'" style="--progress:'+percent+'%"><span></span></div>'+
    '<p class="collection-next">'+(next?'다음 캐릭터까지 '+(next.unlockAt-count)+'일 더 방문해 주세요. ('+count+' / '+next.unlockAt+'회)':'축하해요! 모든 캐릭터를 만났어요.')+'</p>'+
    '<div class="collection-grid">'+cards+'</div>';
  const status=document.querySelector(".status-grid");
  if(status) status.insertAdjacentElement("afterend",panel);
  const guideCharacter=unlocked[unlocked.length-1]||characters[0];
  const guide=document.createElement("aside");
  guide.className="collection-guide";
  guide.setAttribute("aria-label","캐릭터 안내");
  guide.innerHTML='<span class="guide-avatar"><img src="'+guideCharacter.image+'" alt=""></span><span class="guide-bubble">'+guideCharacter.line+'<small>오늘 방문 '+count+'일째 · 캐릭터 도감</small></span>';
  document.body.appendChild(guide);
})();