// 蜂蜜。用著色器算一層會流動的液面：先算高低起伏，再從斜度算反光。
// 底色是半透明的，亮的地方才不透明，所以看得到後面的東西。畫不出來時退回 CSS 漸層
const HONEY = `precision highp float;uniform vec2 S;uniform vec3 B;uniform float T,D,O;
float hs(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y);}
float hgt(vec2 p){vec2 q=p*vec2(.85,1.5);vec2 w=vec2(ns(q+vec2(0,T*.10)),ns(q+vec2(5.2,1.3-T*.08)));vec2 r=vec2(ns(q+2.6*w+vec2(1.7,T*.07)),ns(q+2.6*w+vec2(8.3,-T*.06)));
float h=ns(q*1.1+2.8*r);float d=length((p-B.xy)*vec2(1.,1.9));return h+B.z*.16*sin(d*13.-T*1.5)*exp(-d*1.7);}
void main(){vec2 p=gl_FragCoord.xy/150.;p.y=S.y/150.-p.y;float e=.012,h=hgt(p);vec2 g=vec2(hgt(p+vec2(e,0))-h,hgt(p+vec2(0,e))-h)/e;
vec3 n=normalize(vec3(-g*.62,1.));vec3 l=normalize(vec3(-.45,-.75,.62)),v=vec3(0,0,1),k=normalize(l+v);
float s=max(dot(n,k),0.),sp=pow(s,70.)*1.15+pow(s,14.)*.30;float rim=smoothstep(.055,.0,abs(h-.52+.05*sin(p.x*2.)))*smoothstep(.15,.9,length(g));
vec3 deep=mix(vec3(.98,.66,.10),vec3(.50,.29,.03),D),mid=mix(vec3(1.,.79,.22),vec3(.72,.46,.07),D),hi=mix(vec3(1.,.92,.56),vec3(.95,.72,.25),D);
vec3 c=mix(deep,mid,smoothstep(.18,.52,h));c=mix(c,hi,smoothstep(.5,.86,h));float w=clamp(sp+rim*.55,0.,1.);c=mix(c,vec3(1.,.985,.90),w*mix(1.,.72,D));
float a=mix(mix(.76,.54,smoothstep(.2,.75,h)),1.,max(w,O));gl_FragColor=vec4(c*a,a);}`;
export function honey() {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const make = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; }, pg = gl.createProgram();
  gl.attachShader(pg, make(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}')); gl.attachShader(pg, make(gl.FRAGMENT_SHADER, HONEY)); gl.linkProgram(pg);
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) return null;
  gl.useProgram(pg); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pg, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(pg, 'a'), 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pg, n), U = { S: u('S'), B: u('B'), T: u('T'), D: u('D'), O: u('O') };
  const dark = matchMedia('(prefers-color-scheme: dark)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const isDark = () => (document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'dark' ? 1 : 0;
  const shot = (w, h, t, spot, solid, night) => { if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } gl.viewport(0, 0, w, h); gl.uniform2f(U.S, w, h); gl.uniform3f(U.B, ...spot); gl.uniform1f(U.T, t); gl.uniform1f(U.D, night); gl.uniform1f(U.O, solid); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // 按鈕和記一筆的上半部用同一片蜂蜜的靜止畫面，不用再多開一塊畫布
  shot(460, 130, 7, [0, 0, 0], 1, 0); document.documentElement.style.setProperty('--pour', `url(${cv.toDataURL('image/jpeg', 0.86)})`);
  let raf = 0, prev = 0, t0 = 0;
  const frame = (ms) => {
    raf = 0; const box = cv.parentNode; if (!box || !cv.isConnected || document.hidden) return;
    // 一秒 24 格就夠順，手機比較不耗電
    if (ms - prev >= 41 || !prev) { prev = ms; t0 = t0 || ms; const r = box.getBoundingClientRect(), b = box.parentNode.querySelector('.sit').getBoundingClientRect(); if (r.width > 1) shot(Math.round(r.width), Math.min(900, Math.round(r.height)), 4 + (ms - t0) / 1000, [(b.left + b.width / 2 - r.left) / 150, (b.bottom - r.top - 10) / 150, 1], 0, isDark()); }
    if (!still.matches) raf = requestAnimationFrame(frame);
  };
  const run = () => { prev = 0; if (!raf) raf = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', run); addEventListener('resize', run); dark.addEventListener('change', run);
  cv.addEventListener('webglcontextlost', () => cv.remove());
  return { into: (box) => { box.classList.add('live'); box.append(cv); run(); } };
}
