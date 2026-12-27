// A small engine that draws the screens with React.
// The HTML of a screen can use {{ name }}, <sc-if value="{{ name }}"> and <sc-for list="{{ names }}" as="x">.
// Each name is a value that renderVals() of its logic returns.
(function(){
const VOID=new Set('area base br col embed hr img input link meta source track wbr path circle rect line polyline polygon ellipse use stop'.split(' '));
function tok(src){const root={k:[]};const st=[root];let i=0;
 while(i<src.length){
  if(src.startsWith('<!--',i)){i=src.indexOf('-->',i)+3;continue}
  if(src[i]==='<'&&/[a-zA-Z\/]/.test(src[i+1])){
   if(src[i+1]==='/'){const e=src.indexOf('>',i);const n=src.slice(i+2,e).trim();
     const top=st.pop(); if(top.t!==n) throw Error('close </'+n+'> but open is <'+top.t+'> near '+src.slice(Math.max(0,i-120),i+20)); i=e+1;continue}
   let j=i+1;while(/[\w:-]/.test(src[j]))j++;const t=src.slice(i+1,j);const a={};let self=false;
   for(;;){while(/\s/.test(src[j]))j++; if(src[j]==='>'){j++;break} if(src.startsWith('/>',j)){self=true;j+=2;break}
     let n=j;while(!/[\s=>\/]/.test(src[n]))n++;const an=src.slice(j,n);j=n; if(!an) throw Error('bad attr near '+src.slice(i,i+200));
     if(src[j]==='='){const q=src[j+1];if(q!=='"'&&q!=="'")throw Error('unquoted '+an+' near '+src.slice(i,i+100));const e=src.indexOf(q,j+2);a[an]=dec(src.slice(j+2,e));j=e+1}else a[an]=''}
   const nd={t,a,k:[]};st[st.length-1].k.push(nd);
   if(t==='style'){const e=src.indexOf('</style>',j);nd.k.push(src.slice(j,e));j=e+8}
   else if(!self&&!VOID.has(t))st.push(nd);
   else if(!self&&src.startsWith('</'+t+'>',j))j+=t.length+3;
   i=j}
  else{let e=src.indexOf('<',i+1);if(e<0)e=src.length;st[st.length-1].k.push(dec(src.slice(i,e)));i=e}}
 if(st.length!==1)throw Error('unclosed <'+st[st.length-1].t+'>');return root.k}
const ta=document.createElement('textarea');function dec(s){if(!s.includes('&'))return s;ta.innerHTML=s;return ta.value}
function look(p,sc){p=p.trim();if(p==='true')return true;if(p==='false')return false;if(/^-?\d+(\.\d+)?$/.test(p))return +p;
 if(!/^[$\w]+(\.[$\w]+)*$/.test(p)){console.error('HOLE is an expression: '+p);return}
 let v=sc;for(const x of p.split('.')){if(v==null||!(x in Object(v))){console.error('HOLE missing: '+p);return}v=v[x]}return v}
function val(s,sc){const m=s.match(/^\{\{([^}]*)\}\}$/);if(m)return look(m[1],sc);return s.replace(/\{\{([^}]*)\}\}/g,(_,p)=>{const v=look(p,sc);return v==null?'':v})}
function css(s){if(typeof s!=='string')return s||{};const o={};s.replace(/((?:[^;(]|\([^)]*\))+)/g,d=>{const i=d.indexOf(':');if(i<0)return;const n=d.slice(0,i).trim(),v=d.slice(i+1).trim();o[n.startsWith('--')?n:n.replace(/^-(webkit|moz|ms)-/,(m,x)=>x[0].toUpperCase()+x.slice(1)+'-').replace(/-(\w)/g,(_,c)=>c.toUpperCase())]=v});return o}
function R(ns,sc,pre){const h=React.createElement;return ns.map((n,i)=>{const key=pre+i;
 if(typeof n==='string')return n.includes('{{')?h(React.Fragment,{key},...n.split(/(\{\{[^}]*\}\})/).map(x=>x.startsWith('{{')?(v=>typeof v==='boolean'?null:v)(look(x.slice(2,-2),sc)):x)):n;
 if(n.t==='helmet')return null;
 if(n.t==='sc-if')return val(n.a.value,sc)?h(React.Fragment,{key},R(n.k,sc,key+'.')):null;
 if(n.t==='sc-for'){const l=val(n.a.list,sc);if(!Array.isArray(l)){console.error('sc-for list not array: '+n.a.list);return null}return h(React.Fragment,{key},l.map((x,j)=>h(React.Fragment,{key:x&&x.key||j},R(n.k,Object.assign(Object.create(sc),{[n.a.as]:x,$index:j}),key+'.'+j+'.'))))}
 const p={key};for(const a in n.a){let v=val(n.a[a],sc);const m=a==='class'?'className':a==='for'?'htmlFor':a==='tabindex'?'tabIndex':a;if(m==='style')v=css(v);p[m]=v}
 const ks=R(n.k,sc,key+'.');return ks.length?h(n.t,p,...ks):h(n.t,p)})}
window.DCLogic=class{constructor(props){this.props=props;this.state={}}setState(u,cb){this.__h&&this.__h.setState(s=>{const x=typeof u==='function'?u(this.state,this.props):u;this.state=Object.assign({},this.state,x);return{n:s.n+1}},cb)}forceUpdate(){this.setState({})}};

// Only the open screen is in sight. The others stay as they were left.
const open={};
function show(){
 const want=location.hash.slice(1),name=want in SCREENS?want:'map',{title,body,Logic}=SCREENS[name];
 for(const k in open)open[k].hidden=k!==name;
 document.title=title+' - Nexus';scrollTo(0,0);
 if(open[name])return;
 const box=open[name]=document.body.appendChild(document.createElement('main'));const tree=tok(body);
 class Screen extends React.Component{
  constructor(p){super(p);this.state={n:0};this.logic=new Logic({});this.logic.__h=this}
  componentWillUnmount(){this.logic.componentWillUnmount&&this.logic.componentWillUnmount()}
  render(){return R(tree,this.logic.renderVals(),'')}}
 ReactDOM.createRoot(box).render(React.createElement(Screen))}
addEventListener('hashchange',show);show();
})();
