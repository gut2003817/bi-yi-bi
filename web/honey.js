// 蜂蜜。用著色器算一層會流動的液面：先算高低起伏，再從斜度算反光。
// 底色是半透明的，亮的地方才不透明，所以看得到後面的東西。畫不出來時退回 CSS 漸層
const HONEY = `precision highp float;uniform vec2 S;uniform vec3 B;uniform float T,D,O,R;
float w(vec2 p,vec2 c,float f,float v,float k){float d=length((p-c)*vec2(1.,2.1));return sin(d*f-T*v)*exp(-d*k);}
float hgt(vec2 p){float a=.050*w(p,B.xy,17.,1.5,1.15)*B.z;a+=.10*sin(p.x*1.7+p.y*2.3+T*.22+1.1*sin(p.y*2.1-T*.13));a+=.07*sin(p.x*2.9-p.y*3.4-T*.17+1.3*sin(p.x*1.3+T*.11));a+=.02*w(p,vec2(-.3,1.1),9.,.8,.5);return a;}
void main(){vec2 p=gl_FragCoord.xy/(120.*R);p.y=S.y/(120.*R)-p.y;float e=.006,h=hgt(p);vec2 g=vec2(hgt(p+vec2(e,0))-h,hgt(p+vec2(0,e))-h)/e;
float L=dot(g,normalize(vec2(-.35,-1.)));
float soft=exp(-pow((L-.20)/.16,2.)),edge=exp(-pow((L-.40)/.045,2.)),shade=smoothstep(.0,-.5,L);
float depth=clamp(p.y/(S.y/(120.*R)),0.,1.);
vec3 top=mix(vec3(1.,.85,.42),vec3(.80,.56,.16),D),low=mix(vec3(.985,.68,.16),vec3(.55,.34,.06),D),dk=mix(vec3(.90,.52,.08),vec3(.34,.19,.03),D),lt=mix(vec3(1.,.975,.86),vec3(1.,.86,.50),D);
vec3 c=mix(top,low,smoothstep(0.,1.,depth));c=mix(c,dk,shade*.42);c=mix(c,lt,soft*.42*mix(1.,.6,D)+edge*.62*mix(1.,.6,D));
float a=max(mix(.70,.92,depth)+edge*.2,O);a=min(a,1.);gl_FragColor=vec4(c*a,a);}`;
export function honey() {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const make = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; }, pg = gl.createProgram();
  gl.attachShader(pg, make(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}')); gl.attachShader(pg, make(gl.FRAGMENT_SHADER, HONEY)); gl.linkProgram(pg);
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) return null;
  gl.useProgram(pg); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pg, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(pg, 'a'), 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pg, n), U = { S: u('S'), B: u('B'), T: u('T'), D: u('D'), O: u('O'), R: u('R') };
  const dark = matchMedia('(prefers-color-scheme: dark)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const isDark = () => (document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'dark' ? 0.2 : 0;
  const shot = (w, h, t, spot, solid, night, dpr = 1) => { w = Math.round(w * dpr); h = Math.round(h * dpr); gl.uniform1f(U.R, dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } gl.viewport(0, 0, w, h); gl.uniform2f(U.S, w, h); gl.uniform3f(U.B, ...spot); gl.uniform1f(U.T, t); gl.uniform1f(U.D, night); gl.uniform1f(U.O, solid); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // 按鈕和記一筆的上半部用同一片蜂蜜的靜止畫面，不用再多開一塊畫布
  shot(460, 120, 7, [3.18, 0.52, 1], 1, 0, 2); document.documentElement.style.setProperty('--pour', `url(${cv.toDataURL('image/jpeg', 0.9)})`);
  let raf = 0, prev = 0, t0 = 0;
  const frame = (ms) => {
    raf = 0; const box = cv.parentNode; if (!box || !cv.isConnected || document.hidden) return;
    // 一秒 24 格就夠順，手機比較不耗電
    if (ms - prev >= 41 || !prev) { prev = ms; t0 = t0 || ms; const r = box.getBoundingClientRect(), b = box.parentNode.querySelector('.sit').getBoundingClientRect(); if (r.width > 1) shot(r.width, r.height, 4 + (ms - t0) / 1000, [(b.left + b.width / 2 - r.left) / 120, (b.bottom - r.top - 14) / 120, 1], 0, isDark(), Math.min(2, devicePixelRatio || 1)); }
    if (!still.matches) raf = requestAnimationFrame(frame);
  };
  const run = () => { prev = 0; if (!raf) raf = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', run); addEventListener('resize', run); dark.addEventListener('change', run);
  cv.addEventListener('webglcontextlost', () => cv.remove());
  return { into: (box) => { box.classList.add('live'); box.append(cv); run(); } };
}
