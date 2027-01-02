const navLinks=[...document.querySelectorAll(".side-nav a[href^='#']")];
if("IntersectionObserver" in window&&navLinks.length){
  const sections=navLinks.map(link=>document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const observer=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      if(entry.isIntersecting){
        navLinks.forEach(link=>link.classList.toggle("active",link.getAttribute("href")==="#"+entry.target.id));
      }
    });
  },{rootMargin:"-20% 0px -68% 0px",threshold:0});
  sections.forEach(section=>observer.observe(section));
}
