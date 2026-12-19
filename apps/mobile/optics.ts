// Both surfaces evaluate the same light field in screen coordinates. Two
// oblique folds put changing colour at the top and bottom edges of the screen.
const light = `
uniform float2 screen;
uniform float dark;
float band(float d, float width){
  float v=d/width;
  return 1./(1.+v*v);
}
float3 field(float2 p){
  float2 u=p/screen;
  float a=u.y-.21+.48*u.x-.16*u.x*u.x;
  float b=u.y-1.04+.5*u.x*u.x;
  float3 base=mix(float3(.957,.969,.988),float3(.043,.065,.102),dark);
  float3 blue=mix(float3(.42,.69,.98),float3(.075,.285,.56),dark);
  float3 ice=mix(float3(.89,.99,1.),float3(.14,.48,.61),dark);
  float strength=.64*band(a,.12)+.48*band(b,.16);
  float3 color=mix(base,blue,strength);
  return mix(color,ice,.55*band(a+.045,.04)+.38*band(b-.06,.05));
}
`
export const sky =
  light +
  `
half4 main(float2 p){return half4(field(p),1.);}
`
export const lens =
  light +
  `
uniform float2 size;
uniform float2 origin;
uniform float radius;
half4 main(float2 p){
  float2 q=p-size*.5;
  float2 d=abs(q)-size*.5+radius;
  float edge=radius-length(max(d,0.))-min(max(d.x,d.y),0.);
  float2 n=sign(q)*normalize(max(d,0.)+.001);
  float bend=pow(clamp(1.-edge/14.,0.,1.),2.);
  float3 color=field(origin+p-22.*bend*n);
  float3 tint=mix(float3(1.),float3(.07,.11,.18),dark);
  color=mix(color,tint,.61-.54*bend);
  float gleam=.5+.5*cos(8.*p.x/size.x+2.6*p.y/size.y);
  float rim=1.-smoothstep(.75,1.55,edge);
   color*=1.-(.11-.03*dark)*band(edge-2.,1.7);
  float shine=rim*(.3+.7*gleam)+.35*bend*gleam;
  color=mix(color,float3(1.),shine*(1.-.28*dark));
  float alpha=.74+.25*bend;
  return half4(color*alpha,alpha);
}`

// Smooth union of a stretched droplet with the four stationary wells.
export const fluid = `
uniform float width;
uniform float dark;
uniform float location;
uniform float lift;
uniform float stretch;
uniform float direction;
float merge(float a,float b){
  float h=max(12.-abs(a-b),0.)/12.;
  return min(a,b)-h*h*3.;
}
half4 main(float2 p){
  float unit=width*.25;
  float2 q=p-float2((location+.5)*unit,71.-lift);
  float2 v=normalize(float2(1.,direction));
  float2 offset=float2(dot(q,v),dot(q,float2(-v.y,v.x)));
  offset*=float2(1.-.4*stretch,1.+.40*stretch);
  float drop=length(offset)-23.+6.*stretch;
  float2 node=float2(mod(p.x,unit)-unit*.5,p.y-71.);
  float well=length(node)-19.;
  float dist=merge(drop,well);
  float mask=1.-smoothstep(-.7,.7,dist);
  float intensity=1.-smoothstep(-6.,8.,drop-well);
  float3 base=mix(float3(.99,1.,1.),float3(.13,.2,.31),dark);
  float3 ink=mix(float3(.075,.31,.76),float3(.53,.74,1.),dark);
  float3 color=mix(base,ink,intensity);
  float spec=1.-smoothstep(-2.,-.5,dist);
  color=mix(color,float3(1.),(1.-spec)*.45);
  color+=.12*intensity*max(0.,-offset.y/24.);
  return half4(color*mask,mask);
}`
