// 吉祥物小嗶。戴著耳機在聽付款的「嗶」聲。全部用程式畫，沒有圖檔
const FACE = {
  hi: '<circle cx="51" cy="50" r="3.3"/><circle cx="69" cy="50" r="3.3"/><path class="ln thin" d="M54 57q6 6.5 12 0"/>',
  beep: '<circle cx="51" cy="49" r="3.5"/><circle cx="69" cy="49" r="3.5"/><ellipse cx="60" cy="59" rx="4" ry="4.6"/>',
  zzz: '<path class="ln thin" d="M46 50q5 4 9 0M65 50q5 4 9 0M56 58q4 2.5 8 0"/>',
};
export const bee = (mood = 'hi', cls = '') => `<svg class="bee ${mood} ${cls}" viewBox="0 -8 120 128" aria-hidden="true">
  <g class="wing l"><ellipse cx="22" cy="86" rx="19" ry="13" transform="rotate(24 22 86)"/></g><g class="wing r"><ellipse cx="98" cy="86" rx="19" ry="13" transform="rotate(-24 98 86)"/></g>
  <path class="ln" d="M52 111v6M68 111v6"/><clipPath id="bee-b"><ellipse cx="60" cy="90" rx="25" ry="23"/></clipPath><g clip-path="url(#bee-b)"><path class="body" d="M30 60h60v60H30z"/><path class="stripe" d="M30 87q30 9 60 0v8q-30 9-60 0zM30 102q30 8 60 0v7q-30 8-60 0z"/></g><ellipse class="ln" cx="60" cy="90" rx="25" ry="23"/>
  ${mood === 'beep' ? '<path class="ln" d="M82 97q4 1 7-1"/><circle class="coin" cx="96" cy="95" r="10"/><path class="ln thin" d="M96 90.5v9"/>' : ''}
  <path class="ln" d="M48 13q-1-9-6-12M72 13q1-9 6-12"/><circle class="tip" cx="41" cy="0" r="4.8"/><circle class="tip" cx="79" cy="0" r="4.8"/>
  <path class="body ln2" d="M60 13c25 0 40 14 40 34S84 80 60 80 20 67 20 47s15-34 40-34z"/>
  <path class="band" d="M18 47C17 21 34 10 60 10s43 11 42 37"/><path class="band2" d="M18 47C17 21 34 10 60 10s43 11 42 37"/><rect class="cup" x="9" y="38" width="15" height="25" rx="7.5"/><rect class="cup" x="96" y="38" width="15" height="25" rx="7.5"/>
  ${mood === 'beep' ? '<g class="wave"><path d="M2 43q-5 8 0 16M118 43q5 8 0 16"/><path d="M-6 37q-9 14 0 28M126 37q9 14 0 28"/></g>' : ''}
  <ellipse class="cheek" cx="39" cy="60" rx="7" ry="5"/><ellipse class="cheek" cx="81" cy="60" rx="7" ry="5"/><g class="face">${FACE[mood] || FACE.hi}</g></svg>`;
// 預算是一罐蜂蜜，left 是還剩幾成
export const jar = (left) => { const y = 46 - 34 * Math.max(0, Math.min(1, left)); return `<svg class="jar" viewBox="0 0 44 54" aria-hidden="true"><clipPath id="jar-c"><path d="M7 14h30q3 2 3 7v22q0 7-7 7H11q-7 0-7-7V21q0-5 3-7z"/></clipPath><g clip-path="url(#jar-c)"><rect class="glass" width="44" height="54"/><path class="honey" d="M0 ${y + 4}q11-5 22 0t22 0V54H0z"/></g><path class="edge" d="M7 14h30q3 2 3 7v22q0 7-7 7H11q-7 0-7-7V21q0-5 3-7z"/><rect class="lid" x="7" y="5" width="30" height="8" rx="3"/></svg>`; };
