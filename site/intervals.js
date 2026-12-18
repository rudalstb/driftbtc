(async()=>{
  const get=id=>document.getElementById(id);
  const response=await fetch("/intervals.json");
  if(!response.ok)throw Error("일지 집계 파일을 읽지 못했습니다.");
  const data=await response.json();
  if(!Array.isArray(data)||!data.length)return;
  function draw(){
    const k=Number(get("confidence").value);
    const rows=data.slice(0,Number(get("windowSize").value)).reverse();
    const n=rows.length;
    get("spanDates").textContent=rows[0][0]+" ~ "+rows[n-1][0]+" · 실제 집계 "+n+"개";
    const bars=get("barsDaily");
    bars.replaceChildren();
    for(const [label,score] of [
      ["종가 포함",r=>r[k]<=r[4]&&r[4]<=r[k+1]],
      ["장중 전체 포함",r=>r[k]<=r[3]&&r[2]<=r[k+1]]
    ]){
      const count=rows.filter(score).length;
      const p=document.createElement("p"),bar=document.createElement("progress");
      bar.max=n;bar.value=count;bar.style.cssText="display:block;width:100%;height:14px;accent-color:#239887";
      p.textContent=label+"  "+count+"/"+n+"일 · "+(100*count/n).toFixed(1)+"%";
      p.append(bar);bars.append(p);
    }
    const regimes=get("regimeScores");regimes.replaceChildren();
    const regime=r=>{const change=(r[4]-r[1])/r[1];return change>=.01?"상승":change<=-.01?"하락":"횡보"};
    for(const group of ["상승","하락","횡보"]){
      const rs=rows.filter(r=>regime(r)===group);
      const p=document.createElement("p");
      const hits=rs.filter(r=>r[k]<=r[4]&&r[4]<=r[k+1]).length;
      const full=rs.filter(r=>r[k]<=r[3]&&r[2]<=r[k+1]).length;
      p.textContent=group+" · "+(rs.length?rs.length+"일 중 종가 "+hits+"일, 장중 전체 "+full+"일 포함":"해당 일지 없음");
      if(rs.length){const b=document.createElement("progress");b.max=rs.length;b.value=hits;b.style.cssText="display:block;width:100%;accent-color:#239887";p.append(b)}
      regimes.append(p);
    }
    const miss=get("missCases");miss.replaceChildren();
    const misses=rows.map(r=>({r,error:Math.max(r[k]-r[4],r[4]-r[k+1],0)})).filter(x=>x.error>0).sort((a,b)=>b.error-a.error).slice(0,3);
    if(!misses.length)miss.textContent="선택한 일지 중 종가가 범위를 벗어난 날이 없어요.";
    for(const {r,error} of misses){const a=document.createElement("a");a.href="/daily/"+r[0]+".html";a.textContent=r[0]+" · 경계까지 $"+error.toLocaleString()+" 차이 ("+regime(r)+")";a.style.cssText="display:block;padding:8px 0";miss.append(a)}
    const lo=Math.min(...rows.map(r=>Math.min(r[3],r[k])));
    const hi=Math.max(...rows.map(r=>Math.max(r[2],r[k+1])));
    const y=v=>194-(v-lo)/(hi-lo)*177;
    const step=508/n;
    const plot=get("intervalPlot");
    plot.replaceChildren();
    function shape(tag,attrs,label=""){
      const s=document.createElementNS("http://www.w3.org/2000/svg",tag);
      for(const [key,value] of Object.entries(attrs))s.setAttribute(key,value);
      s.textContent=label;plot.append(s);
    }
    for(const v of [lo,Math.round((hi+lo)/2),hi]){
      shape("line",{x1:83,x2:600,y1:y(v),y2:y(v),stroke:"currentColor",opacity:.18});
      shape("text",{x:0,y:y(v)+6,fill:"currentColor","font-size":17},"$"+v);
    }
    let mid=0,open=0;
    const list=get("intervalRows");
    list.replaceChildren();
    const csv=["date,open,high,low,close,lower,upper,close_inside,full_inside"];
    rows.forEach((r,i)=>{
      const [day,o,h,l,c]=r,a=r[k],b=r[k+1],x=83+(i+.5)*step;
      const hit=a<=c&&c<=b;
      mid+=Math.abs(c-(a+b)/2);open+=Math.abs(c-o);
      shape("rect",{x:x-step/2,y:y(b),width:step,height:y(a)-y(b),fill:"#6596ed",opacity:.27});
      shape("line",{x1:x,x2:x,y1:y(h),y2:y(l),stroke:"currentColor",opacity:.65,"stroke-width":1.5});
      shape("rect",{x:x-Math.min(step*.39,10),y:y(c)-2,width:Math.min(step*.78,20),height:4,fill:hit?"#13ac92":"#fc7955"});
      const link=document.createElement("a");
      link.href="/daily/"+day+".html";link.style.cssText="display:block;padding:9px 0";
      link.textContent=day+" · $"+a+"–"+b+" / 종가 $"+c+" · "+(hit?"포함":"이탈");list.prepend(link);
      csv.push([day,o,h,l,c,a,b,+hit,+(a<=l&&h<=b)].join(","));
    });
    get("baseline").textContent="종가와의 평균 절대 차이 · 범위 중간값 $"+(mid/n).toFixed(1)+" / 당일 시가 $"+(open/n).toFixed(1)+". 중간값을 비교용으로 계산했으며 실제 투자 수익률과는 다릅니다.";
    get("csvDaily").href="data:text/csv;charset=utf-8,"+encodeURIComponent(csv.join("\r\n"));
  }
  get("windowSize").onchange=get("confidence").onchange=draw;
  draw();get("intervalLab").hidden=false;
})().catch(e=>console.warn("일지 집계 불러오기 실패",e));
