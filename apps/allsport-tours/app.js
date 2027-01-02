const menuButton=document.querySelector(".menu-toggle");
const navigation=document.querySelector("#primary-nav");
if(menuButton&&navigation){
  menuButton.addEventListener("click",()=>{
    const open=menuButton.getAttribute("aria-expanded")==="true";
    menuButton.setAttribute("aria-expanded",String(!open));
    menuButton.setAttribute("aria-label",open?"Open navigation":"Close navigation");
    navigation.classList.toggle("is-open",!open);
  });
  navigation.querySelectorAll("a").forEach(link=>link.addEventListener("click",()=>{
    menuButton.setAttribute("aria-expanded","false");
    menuButton.setAttribute("aria-label","Open navigation");
    navigation.classList.remove("is-open");
  }));
}
const year=document.querySelector("#year");
if(year)year.textContent=String(new Date().getFullYear());

const form=document.querySelector("#journey-form");
const result=document.querySelector("#brief-result");
const briefCopy=document.querySelector("#brief-copy");
const copyButton=document.querySelector("#copy-brief");
const resetButton=document.querySelector("#reset-brief");
const copyStatus=document.querySelector("#copy-status");
let currentBrief="";
const clean=value=>String(value||"").trim().replace(/[<>]/g,"");
function makeBrief(data){
  const lines=[
    "ALLSPORT TOURS — PRIVATE JOURNEY BRIEF",
    "MORE THAN THE MATCH.",
    "",
    "Sport: "+(data.sport||"Open to suggestions"),
    "Destination: "+(data.destination||"Open to suggestions"),
    "Travel collection: "+(data.collection||"To be discussed"),
    "Travellers: "+(data.group||"To be confirmed"),
    "Timing: "+(data.timing||"Flexible / to be discussed"),
    "What would make it special: "+(data.notes||"To be discussed"),
    "",
    "This is a non-binding planning brief only. It is not a booking, quote, reservation or confirmation of availability. All travel components and supplier authority require independent verification."
  ];
  return lines.join("\n");
}
if(form&&result&&briefCopy){
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(form).entries());
    Object.keys(data).forEach(key=>data[key]=clean(data[key]));
    if(!Object.values(data).some(Boolean)){
      const first=form.querySelector("select,input,textarea");
      first?.focus();
      if(copyStatus)copyStatus.textContent="Choose at least one detail to create your brief.";
      return;
    }
    currentBrief=makeBrief(data);
    briefCopy.textContent=currentBrief;
    form.hidden=true;
    result.hidden=false;
    result.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"nearest"});
    copyStatus.textContent="Your brief is ready. Nothing has been sent or stored.";
  });
}
if(copyButton){
  copyButton.addEventListener("click",async()=>{
    if(!currentBrief)return;
    try{
      await navigator.clipboard.writeText(currentBrief);
      if(copyStatus)copyStatus.textContent="Copied. Your brief remains private; nothing has been sent.";
    }catch{
      const area=document.createElement("textarea");
      area.value=currentBrief;area.setAttribute("readonly","");
      area.style.position="fixed";area.style.opacity="0";
      document.body.appendChild(area);area.select();
      const copied=document.execCommand("copy");area.remove();
      if(copyStatus)copyStatus.textContent=copied?"Copied. Your brief remains private; nothing has been sent.":"Copy is unavailable in this browser. You can select and copy the brief text above.";
    }
  });
}
if(resetButton&&form&&result){
  resetButton.addEventListener("click",()=>{
    result.hidden=true;form.hidden=false;
    form.scrollIntoView({behavior:"smooth",block:"nearest"});
  });
}
document.querySelectorAll("[data-sport]").forEach(link=>link.addEventListener("click",()=>{
  const field=document.querySelector("#sport-select");
  if(field){
    const requested=link.dataset.sport;
    const option=[...field.options].find(item=>item.value===requested||item.text===requested);
    if(option)field.value=option.value;
  }
}));
document.querySelectorAll("[data-collection]").forEach(link=>link.addEventListener("click",()=>{
  const field=document.querySelector("#collection-select");
  if(field)field.value=link.dataset.collection;
}));

if("serviceWorker" in navigator){
  window.addEventListener("load",()=>{
    navigator.serviceWorker.register("./service-worker.js",{scope:"./"}).catch(()=>{});
  },{once:true});
}
