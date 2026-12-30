// 吉祥物小嗶。戴著耳機在聽付款的「嗶」聲。沒有外框線，靠柔和的光影做出立體感
const FACE = {
  hi: '<g fill="#4a2f1b"><ellipse cx="49" cy="51" rx="3.1" ry="3.9"/><ellipse cx="71" cy="51" rx="3.1" ry="3.9"/><g fill="#fff"><circle cx="50.2" cy="49.4" r="1.1"/><circle cx="72.2" cy="49.4" r="1.1"/></g></g><path class="mouth" d="M55.5 57.5q4.5 4.8 9 0"/>',
  calm: '<path class="mouth" d="M44 52q5-5.5 10 0M66 52q5-5.5 10 0M55.5 57.5q4.5 5 9 0"/>',
  zzz: '<path class="mouth" d="M44 50.5q5 4.5 10 0M66 50.5q5 4.5 10 0M57 58q3 2.2 6 0"/>',
};
let beeNo = 0;
export const bee = (mood = 'hi', cls = '') => { const k = `b${++beeNo}`, bath = mood === 'bath', g = (n) => `url(#${k}${n})`; return `<svg class="bee ${mood} ${cls}" viewBox="${bath ? '0 -6 120 92' : '0 -6 120 126'}" aria-hidden="true"><defs>
  <radialGradient id="${k}h" cx=".4" cy=".26" r=".85"><stop offset="0" stop-color="#fff0ae"/><stop offset=".45" stop-color="#ffd95e"/><stop offset="1" stop-color="#f2ae27"/></radialGradient><linearGradient id="${k}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9ecd0"/><stop offset="1" stop-color="#4fbf95"/></linearGradient>
  <linearGradient id="${k}w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#ffe9b8" stop-opacity=".55"/></linearGradient><radialGradient id="${k}c"><stop offset="0" stop-color="#ff8f7a" stop-opacity=".75"/><stop offset="1" stop-color="#ff8f7a" stop-opacity="0"/></radialGradient>
  <linearGradient id="${k}f" x1="0" y1="0" x2="0" y2="1"><stop offset=".66" stop-color="#fff"/><stop offset=".9" stop-color="#0"/></linearGradient><mask id="${k}k"><rect x="-10" y="-10" width="140" height="${bath ? 96 : 140}" fill="${bath ? g('f') : '#fff'}"/></mask><clipPath id="${k}b"><ellipse cx="60" cy="90" rx="24" ry="23"/></clipPath></defs><g mask="${g('k')}">
  <g class="wing l"><ellipse cx="22" cy="80" rx="21" ry="13" transform="rotate(20 22 80)" fill="${g('w')}"/><path class="vein" d="M38 85Q24 78 9 76M30 82q-6 4-13 4"/></g><g class="wing r"><ellipse cx="98" cy="80" rx="21" ry="13" transform="rotate(-20 98 80)" fill="${g('w')}"/><path class="vein" d="M82 85q14-7 29-9M90 82q6 4 13 4"/></g>
  <g clip-path="${g('b')}"><rect x="30" y="60" width="60" height="60" fill="${g('h')}"/><path d="M30 86q30 9 60 0v8.5q-30 9-60 0zM30 101q30 8 60 0v8q-30 8-60 0z" fill="#5b3a20"/></g>
  <path d="M47 15Q46 5 40 2M73 15Q74 5 80 2" fill="none" stroke="#5b3a20" stroke-width="2.6" stroke-linecap="round"/><ellipse cx="39" cy="1" rx="4.2" ry="3.6" fill="#5b3a20" transform="rotate(30 39 1)"/><ellipse cx="81" cy="1" rx="4.2" ry="3.6" fill="#5b3a20" transform="rotate(-30 81 1)"/>
  <path d="M60 12c25 0 39 14.5 39 34S83 78 60 78 21 65.5 21 46s14-34 39-34z" fill="${g('h')}"/><ellipse cx="47" cy="22" rx="13" ry="5" fill="#fff" opacity=".5" transform="rotate(-14 47 22)"/>
  <path d="M20 45C20 21 36 9.5 60 9.5S100 21 100 45" fill="none" stroke="${g('m')}" stroke-width="5.5" stroke-linecap="round"/><g fill="${g('m')}"><rect x="12" y="36" width="14" height="25" rx="7"/><rect x="94" y="36" width="14" height="25" rx="7"/></g><path d="M16.5 42v9M98.5 42v9" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".6"/>
  <circle cx="38" cy="59" r="8.5" fill="${g('c')}"/><circle cx="82" cy="59" r="8.5" fill="${g('c')}"/>${FACE[bath ? 'calm' : mood] || FACE.hi}</g></svg>`; };
