"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeReplay, routeHeatmap, routeStats, sampleRoute } from "../paradox-replay";
import type { ReplayData, ReplayFrame } from "../paradox-replay";
import "./route-replay.css";

const formatTime=(seconds:number)=>seconds.toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+" с";
const path=(frames:ReplayFrame[])=>frames.map((f,i)=>(i?"L":"M")+f.x.toFixed(2)+" "+f.y.toFixed(2)).join(" ");

function Viewer({replay}:{replay:ReplayData}) {
  const stats=useMemo(()=>routeStats(replay),[replay]);
  const heat=useMemo(()=>routeHeatmap(replay),[replay]);
  const trail=useMemo(()=>path(replay.frames),[replay]);
  const [time,setTime]=useState(stats.start),[playing,setPlaying]=useState(false),[view,setView]=useState<"route"|"heat">("route");
  const current=Math.max(stats.start,Math.min(stats.end,time));
  const atEnd=current>=stats.end-0.0001, animating=playing&&!atEnd;
  useEffect(()=>{
    if(!playing||atEnd)return;
    let last=performance.now();
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick=()=>{
      const now=performance.now(), dt=Math.min(.25,(now-last)/1000);
      last=now;
      setTime(t=>Math.min(stats.end,t+dt));
    };
    const timer=window.setInterval(tick,reduced?200:50);
    return()=>clearInterval(timer);
  },[playing,atEnd,stats.end]);
  const point=useMemo(()=>sampleRoute(replay,current),[replay,current]);
  const played=useMemo(()=>{
    const frames=replay.frames.filter(f=>f.t<=current);
    if(point&&frames.at(-1)?.t!==point.t)frames.push(point);
    return path(frames);
  },[replay,current,point]);
  function toggle(){
    if(animating){setPlaying(false);return;}
    if(atEnd)setTime(stats.start);
    if(stats.seconds>0)setPlaying(true);
  }
  function download(){
    const blob=new Blob([JSON.stringify(replay)],{type:"application/json"});
    const url=URL.createObjectURL(blob), a=document.createElement("a");
    a.href=url;a.download="echo-route.json";document.body.appendChild(a);a.click();a.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="echo-replay" aria-label="Повтор маршрута">
    <div className="echo-replay-head">
      <div><h2>Маршрут забега</h2><p>{formatTime(stats.start)} — {formatTime(stats.end)} игрового времени{stats.partial?" · сохранён хвост маршрута":""}</p></div>
      <button type="button" className="echo-replay-secondary" onClick={download}>JSON ↓</button>
    </div>
    <div className="echo-replay-stats">
      <div><strong>{Math.round(stats.distance).toLocaleString("ru-RU")}</strong><small>Путь, ≈ ед.</small></div>
      <div><strong>{stats.pulses}</strong><small>Импульсы</small></div>
      <div><strong>{formatTime(stats.seconds)}</strong><small>Запись</small></div>
      <div><strong>{stats.points}</strong><small>Точки</small></div>
    </div>
    <div className="echo-replay-tabs">
      <button type="button" aria-pressed={view==="route"} onClick={()=>setView("route")}>Маршрут</button>
      <button type="button" aria-pressed={view==="heat"} onClick={()=>setView("heat")}>Тепловая карта</button>
    </div>
    <svg viewBox="0 0 960 600" className="echo-replay-map" role="img" aria-label={view==="heat"?"Карта приблизительного времени в областях арены":"Реальная записанная траектория игрока с маркерами импульсов"}>
      <rect x="1" y="1" width="958" height="598" rx="14" fill="#080b17" stroke="#304058" strokeWidth="2"/>
      {Array.from({length:11},(_,i)=><line key={"x"+i} x1={(i+1)*80} x2={(i+1)*80} y1="0" y2="600" stroke="#25364d" strokeWidth="1"/>)}
      {Array.from({length:7},(_,i)=><line key={"y"+i} x1="0" x2="960" y1={(i+1)*75} y2={(i+1)*75} stroke="#25364d" strokeWidth="1"/>)}
      {view==="heat"&&heat.seconds.map((seconds,i)=>seconds>0&&<rect key={i} x={i%heat.cols*960/heat.cols+2} y={Math.floor(i/heat.cols)*600/heat.rows+2} width={960/heat.cols-4} height={600/heat.rows-4} rx="5" fill="#ffb267" opacity={0.12+0.78*Math.sqrt(seconds/heat.maxSeconds)}><title>{formatTime(seconds)} приблизительно</title></rect>)}
      <path d={trail} fill="none" stroke="#7968c5" strokeWidth="3" opacity={view==="heat"?.22:.65} strokeLinecap="round" strokeLinejoin="round"/>
      {view==="route"&&<path d={played} fill="none" stroke="#65f7ff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>}
      {replay.frames.filter(f=>f.pulse).map(f=><circle key={f.t} cx={f.x} cy={f.y} r="9" fill="none" stroke="#ffe66a" strokeWidth="3" opacity={f.t<=current?1:.4}><title>Импульс · {formatTime(f.t)}</title></circle>)}
      <circle cx={replay.frames[0].x} cy={replay.frames[0].y} r="6" fill="#a565ff"><title>Начало доступной записи</title></circle>
      {point&&<circle cx={point.x} cy={point.y} r="10" fill="#65f7ff" stroke="#ffffff" strokeWidth="2"><title>Позиция в {formatTime(current)}</title></circle>}
    </svg>
    <div className="echo-replay-control">
      <button type="button" onClick={toggle} disabled={!stats.seconds} className="echo-replay-primary">{animating?"Пауза":atEnd?"Повтор":"Воспроизвести"}</button>
      <label className="echo-replay-slider"><span>Время: {formatTime(current)}</span><input aria-label="Время маршрута" type="range" min={stats.start} max={stats.end} step="any" value={current} disabled={!stats.seconds} onChange={event=>{setPlaying(false);setTime(Number(event.target.value));}}/></label>
    </div>
    <details className="echo-replay-help"><summary>Как читать карту</summary><p className="echo-replay-note">Фиолетовый: записанный путь; голубой: позиция и просмотренная часть; жёлтые кольца: реальные импульсы игрока. Сохраняются точки примерно каждые 0,1 с и все принятые импульсы, до последних 90 секунд / 1200 точек. Промежутки между точками и тепловая карта приблизительные. Это локальная запись, не серверная проверка результата.</p></details>
  </section>;
}
export function RouteReplay({replay}:{replay?:unknown}){
  const valid=useMemo(()=>normalizeReplay(replay),[replay]);
  if(!valid)return <section className="echo-replay"><h2>Маршрут забега</h2><p className="echo-replay-note">Запись этого забега недоступна.</p></section>;
  const key=valid.frames.length+":"+valid.frames[0].t+":"+valid.frames.at(-1)!.t+":"+valid.frames.at(-1)!.x+":"+valid.frames.at(-1)!.y;
  return <Viewer key={key} replay={valid}/>;
}
export default RouteReplay;
