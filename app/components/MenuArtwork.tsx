import { ARENA_INFO, type ArenaId, type ModeId } from "../paradox-rules";

export const MODE_ART: Record<ModeId, { accent: string; tag: string; text: string }> = {
  daily: { accent:"#6de0d6", tag:"60 сек · сегодня", text:"Одна арена для всех. Улучши личный рекорд дня." },
  classic: { accent:"#67b5ed", tag:"60 сек · классика", text:"Переживи полный цикл, используя эхо." },
  campaign: { accent:"#a59afa", tag:"5 этапов", text:"Открывай новые арены и побеждай боссов." },
  roguelike: { accent:"#b3a5ed", tag:"90 сек · развитие", text:"Выбирай усиления и собирай свой билд." },
  survival: { accent:"#efb779", tag:"Без лимита", text:"Продержись как можно дольше." },
  puzzle: { accent:"#8cdfad", tag:"90 сек · без врагов", text:"Активируй три плиты своими эхо." },
  bossrush: { accent:"#ef8ca2", tag:"120 сек · 3 босса", text:"Три разных противника. Одна попытка." },
  hardcore: { accent:"#f28e80", tag:"60 сек · сложно", text:"Меньше здоровья, больше давления." },
  zen: { accent:"#8dbadf", tag:"Без таймера", text:"Свободная тренировка без угроз." },
};
const paths: Record<ModeId, React.ReactNode> = {
  daily:<><circle cx="32" cy="32" r="20"/><path d="M32 17v16l10 5M32 5v4M32 55v4M5 32h4M55 32h4"/><circle cx="32" cy="32" r="3" fill="currentColor"/></>,
  classic:<><circle cx="32" cy="32" r="19"/><circle cx="32" cy="32" r="10" strokeDasharray="3 4"/><circle cx="39" cy="23" r="4" fill="currentColor"/><path d="M9 49 24 40 33 46 48 30"/></>,
  campaign:<><path d="m9 52 15-24 13 13L52 12M39 12h13v13"/><circle cx="9" cy="52" r="4"/><circle cx="24" cy="28" r="4"/><circle cx="37" cy="41" r="4"/><path d="M8 16h15M8 22h8"/></>,
  roguelike:<><rect x="11" y="12" width="25" height="37" rx="4" transform="rotate(-13 23 30)"/><rect x="28" y="15" width="25" height="37" rx="4" transform="rotate(12 40 34)"/><path d="m42 24-9 12h7l-4 10 12-14h-7z" fill="currentColor" strokeLinejoin="round"/></>,
  survival:<><path d="M32 38c-7 12-22 8-22-6s15-18 22-6l6 10c6 10 16 6 16-4s-10-14-16-4l-6 10"/><path d="M8 13h8M48 13h8M8 51h8M48 51h8" opacity=".6"/></>,
  puzzle:<><path d="M12 12h18v6a5 5 0 0 0 10 0v-6h12v18h-6a5 5 0 0 0 0 10h6v12H12V40h6a5 5 0 0 0 0-10h-6z"/><path d="M30 43v6M43 32h6" opacity=".6"/></>,
  bossrush:<><path d="m32 8 22 17-8 23-14 8-14-8-8-23z"/><path d="M20 28 29 33 25 37 17 33M44 28 35 33 39 37 47 33M29 45h6"/><path d="M21 13 16 6M43 13l5-7"/></>,
  hardcore:<><path d="M25 51 9 21 25 11 32 19 39 11 55 21 39 51 32 57z"/><path d="m32 19-5 15 9-3-7 16"/><path d="M7 56h14M43 56h14"/></>,
  zen:<><circle cx="32" cy="32" r="23" strokeDasharray="2 5"/><path d="M11 33c7-13 14-13 21 0s14 13 21 0M11 40c7-13 14-13 21 0s14 13 21 0" opacity=".8"/><circle cx="32" cy="19" r="4" fill="currentColor"/></>,
};

export function ModeArtwork({ mode }: { mode: ModeId }) {
  return <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><circle cx="32" cy="32" r="29" strokeWidth=".7" opacity=".22"/>{paths[mode]}</svg>;
}

export function ArenaArtwork({ arena }: { arena: ArenaId }) {
  const info=ARENA_INFO[arena];
  const hex=(n:number)=>"#"+n.toString(16).padStart(6,"0");
  const accent=hex(info.border), ground=hex(info.background),grid=hex(info.grid);
  return (
    <svg viewBox="0 0 360 180" aria-hidden="true" focusable="false" className="arena-art">
      <rect width="360" height="180" rx="15" fill={ground}/>
      {Array.from({length:11},(_,i)=><path key={"x"+i} d={`M${i*36} 0v180`} stroke={grid} strokeWidth=".8"/>)}
      {Array.from({length:6},(_,i)=><path key={"y"+i} d={`M0 ${i*36}h360`} stroke={grid} strokeWidth=".8"/>)}
      <rect x="20" y="15" width="320" height="150" rx="12" fill="none" stroke={accent} strokeOpacity=".7"/>
      <circle cx="180" cy="90" r="63" stroke={accent} fill="none" strokeOpacity=".45"/><circle cx="180" cy="90" r="32" stroke={accent} fill="none" strokeDasharray="3 6" strokeOpacity=".7"/>
      {arena==="city"&&<g fill={accent} fillOpacity=".42"><rect x="92" y="54" width="47" height="12" rx="3"/><rect x="221" y="116" width="47" height="12" rx="3"/><path d="M30 135h22v-40h17v40h21v18H30zM270 25h19v50h15V44h20v42h-54z"/></g>}
      {arena==="ice"&&<g fill="none" stroke={accent} opacity=".7"><path d="m46 24 21 38-18 41 35 40m13-121 13 41-15 28 24 40M276 24l-23 37 22 31-37 47m65-97-15 39 38 25"/><path d="m51 103 34-8 11 19 28-17M253 61l32 7 11 29"/></g>}
      {arena==="volcano"&&<g stroke={accent} fill={accent} fillOpacity=".1"><path d="m24 138 43-34 25 15 19-30 30 47-29 17H24zM222 35l36-19 31 30 42-11v53l-38-11-31 13z"/><circle cx="245" cy="123" r="20" strokeDasharray="5 4"/><circle cx="99" cy="51" r="17" strokeDasharray="5 4"/></g>}
      {arena==="space"&&<g stroke={accent} fill="none"><ellipse cx="180" cy="90" rx="122" ry="38" transform="rotate(-24 180 90)" strokeDasharray="5 6" opacity=".8"/><path d="M39 46h37l15 16M276 124h45v25"/><circle cx="71" cy="46" r="4" fill={accent}/><circle cx="282" cy="124" r="4" fill={accent}/></g>}
      {arena==="void"&&<g stroke={accent} fill="none"><rect x="48" y="31" width="264" height="118" rx="14" strokeDasharray="6 5"/><rect x="79" y="45" width="202" height="90" rx="16" strokeOpacity=".55"/><path d="m49 90 15 0m233 0h15M180 31v14m0 90v14"/></g>}
      <path d="M68 126c35-4 41-45 74-38s41 25 58-18" fill="none" stroke="#77e6e5" strokeWidth="2" strokeDasharray="4 5" opacity=".75"/>
      <g fill="#72dcd9" stroke="#a8f3ec"><circle cx="93" cy="119" r="5" opacity=".45"/><circle cx="141" cy="89" r="7" opacity=".65"/><circle cx="200" cy="70" r="8"/><circle cx="200" cy="70" r="15" fill="none" opacity=".7"/></g>
      <g fill="#f28a9d" stroke="#f4a8b5"><path d="m257 45 8 8-8 8-8-8z"/><path d="m283 117 8 8-8 8-8-8z"/></g>
      <circle cx="180" cy="90" r="4" fill="#e2c482"/>
    </svg>
  );
}
