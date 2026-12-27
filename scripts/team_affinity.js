'use strict';
// Data-derived player-team affinity layer. Probabilities are fractions (0–1).
function affinityModule(){
  const canon = t => t === 'JAX' ? 'JAC' : t === 'WSH' ? 'WAS' : t;
  const clamp = p => Math.max(.02,Math.min(.98,p));
  const logit = p => Math.log(clamp(p)/(1-clamp(p)));
  const sig = z => 1/(1+Math.exp(-Math.max(-30,Math.min(30,z))));
  function rowsFromWeeks(weeks,exclude='Rob Ham'){
    const rows=[];
    for(const w of weeks){
      for(let i=0;i<w.games.length;i++){
        const g=w.games[i],away=canon(g.away),home=canon(g.home);
        if(w.status==='current' && g.awayScore==null && g.homeScore==null)continue;
        let a=g.closingOdds?.awayNoVigWinPct??g.awayNoVigWinPct;
        if(!Number.isFinite(a)||a<=0||a>=100||a===50)continue;
        const ps=w.players.filter(p=>p.name!==exclude && [away,home].includes(canon(p.picks?.[i])));
        for(const p of ps){
          const pick=canon(p.picks[i]),other=ps.filter(x=>x!==p);
          if(!other.length)continue;
          rows.push({week:w.week,game:`${w.week}:${i}`,away,home,p:p.name,pick,a:a/100,otherAway:other.filter(x=>canon(x.picks[i])===away).length/other.length});
        }
      }
    }
    return rows;
  }
  function profiles(rows){
    const stats=new Map();
    for(const r of rows)for(const t of [r.away,r.home]){
      const k=r.p+'|'+t,q=t===r.away?r.a:1-r.a,pool=t===r.away?r.otherAway:1-r.otherAway,x=+(r.pick===t);
      const s=stats.get(k)??{player:r.p,team:t,n:0,k:0,dn:0,dk:0,fn:0,fk:0,poolDog:0,poolFav:0};
      s.n++;s.k+=x;
      if(q<.5){s.dn++;s.dk+=x;s.poolDog+=pool;}else{s.fn++;s.fk+=x;s.poolFav+=pool;}
      stats.set(k,s);
    }
    const result=[];
    for(const s of stats.values()){
      for(const direction of ['support','fade']){
        const support=direction==='support';
        const total= support?s.k:s.n-s.k, advN=support?s.dn:s.fn, advK=support?s.dk:s.fn-s.fk;
        const advPool=advN?(support?s.poolDog/advN:1-s.poolFav/advN):0;
        const advRate=advN?advK/advN:0, excess=advRate-advPool, totalRate=total/s.n;
        let tier=null;
        if(s.n>=10&&advN>=4&&totalRate>=.90&&advRate>=.85&&excess>=.30)tier='strong';
        else if(s.n>=8&&totalRate>=.70&&excess>=.30&&((advN>=4&&advRate>=.65)||(advN===3&&advK===3&&s.n>=10&&totalRate>=.95)))tier='lean';
        if(!tier)continue;
        // Uniform beta prior prevents any 0/100% forecast; this is preference probability, not win probability.
        const targetTeamPick=(s.k+1)/(s.n+2);
        result.push({player:s.player,team:s.team,direction,tier,picksFor:s.k,games:s.n,underdogPicks:s.dk,underdogGames:s.dn,favoritePicks:s.fk,favoriteGames:s.fn,adverseChoices:advK,adverseGames:advN,otherPoolAdverseRate:advPool,adverseExcess:excess,targetTeamPick,blendWeight:tier==='strong'?1:.5});
      }
    }
    return result.sort((a,b)=>(a.tier===b.tier?b.adverseExcess-a.adverseExcess:a.tier==='strong'?-1:1));
  }
  function adjustAway(base,player,away,home,profileList){
    if(!Number.isFinite(base)||base<0||base>1)throw Error('base must be probability 0–1');
    away=canon(away);home=canon(home);
    const matches=profileList.filter(x=>x.player===player&&(x.team===away||x.team===home)).map(x=>({...x,target:x.team===away?x.targetTeamPick:1-x.targetTeamPick}));
    if(!matches.length)return base;
    // When two affinities agree, preserve the strongest rather than counting loyalty twice.
    if(matches.length===1||matches.every(x=>(x.target>=.5)===(matches[0].target>=.5))){
      const m=matches.sort((a,b)=>b.blendWeight-a.blendWeight||Math.abs(b.target-.5)-Math.abs(a.target-.5))[0];
      return clamp((1-m.blendWeight)*base+m.blendWeight*m.target);
    }
    // Conflicting affinities: resolve with evidence-weighted log odds plus a baseline tiebreaker.
    let z=.5*logit(base),w=.5;
    for(const m of matches){const weight=m.blendWeight*Math.sqrt(m.adverseGames);z+=weight*logit(m.target);w+=weight;}
    return clamp(sig(z/w));
  }
  // Reproducible validation baseline: ridge logistic model using market, home, team, player chalk,
  // and regularized player-team effects. This is a proxy for the prior conversation-only model.
  function fitBaseline(rows){
    const ix=new Map(),pen=[],coeff=[];
    const feat=(key,lambda,make)=>{if(!ix.has(key)){if(!make)return -1;ix.set(key,ix.size);pen.push(lambda);coeff.push(0);}return ix.get(key);};
    const encode=(r,make)=>{
      const z=logit(r.a),entries=[['home',-1,4],['market',z,2],[`chalk:${r.p}`,z,18],[`team:${r.away}`,1,10],[`team:${r.home}`,-1,10],[`aff:${r.p}:${r.away}`,1,10],[`aff:${r.p}:${r.home}`,-1,10]];
      return entries.map(([k,v,l])=>[feat(k,l,make),v]).filter(([i])=>i>=0);
    };
    const data=rows.map(r=>[encode(r,true),+(r.pick===r.away)]);
    let g=new Float64Array(coeff.length),h=new Float64Array(coeff.length);
    for(let step=0;step<160;step++){
      for(let j=0;j<coeff.length;j++){g[j]=-pen[j]*coeff[j];h[j]=pen[j];}
      for(const [f,y] of data){let z=0;for(const [j,v] of f)z+=coeff[j]*v;const pr=sig(z);for(const [j,v] of f){g[j]+=(y-pr)*v;h[j]+=pr*(1-pr)*v*v;}}
      for(let j=0;j<coeff.length;j++)coeff[j]+=.35*g[j]/h[j];
    }
    return r=>{let z=0;for(const [j,v] of encode(r,false))z+=coeff[j]*v;return clamp(sig(z));};
  }
  function backtest(rows,start=9){
    const out={weeks:[],individualCount:0,gameCount:0,brierBefore:0,brierAfter:0,logLossBefore:0,logLossAfter:0,gameMAEBefore:0,gameMAEAfter:0};
    for(const week of [...new Set(rows.map(r=>r.week))].sort((a,b)=>a-b).filter(w=>w>=start)){
      const train=rows.filter(r=>r.week<week),test=rows.filter(r=>r.week===week),pr=profiles(train),fit=fitBaseline(train);let n=0,bb=0,ba=0,lb=0,la=0,adjusted=0;const games=new Map();
      for(const r of test){const x=fit(r),y=adjustAway(x,r.p,r.away,r.home,pr),v=+(r.pick===r.away);n++;if(Math.abs(x-y)>1e-9)adjusted++;bb+=(x-v)**2;ba+=(y-v)**2;lb-=v*Math.log(x)+(1-v)*Math.log(1-x);la-=v*Math.log(y)+(1-v)*Math.log(1-y);const g=games.get(r.game)??{n:0,actual:0,before:0,after:0};g.n++;g.actual+=v;g.before+=x;g.after+=y;games.set(r.game,g);}
      let mb=0,ma=0;for(const g of games.values()){mb+=Math.abs(g.before-g.actual)/g.n;ma+=Math.abs(g.after-g.actual)/g.n;}
      out.weeks.push({week,n,adjusted,profiles:pr.length,brierBefore:bb/n,brierAfter:ba/n,gameMAEBefore:mb/games.size,gameMAEAfter:ma/games.size});
      out.individualCount+=n;out.gameCount+=games.size;out.brierBefore+=bb;out.brierAfter+=ba;out.logLossBefore+=lb;out.logLossAfter+=la;out.gameMAEBefore+=mb;out.gameMAEAfter+=ma;
    }
    for(const k of ['brierBefore','brierAfter','logLossBefore','logLossAfter'])out[k]/=out.individualCount;
    for(const k of ['gameMAEBefore','gameMAEAfter'])out[k]/=out.gameCount;
    return out;
  }
  return {rowsFromWeeks,profiles,adjustAway,backtest};
}

const api = affinityModule();
module.exports = api;
if (require.main === module) {
  const fs = require('node:fs'), path = require('node:path');
  const args = process.argv.slice(2);
  const dir = path.resolve(args.find(x => !x.startsWith('--')) || path.join(__dirname,'../data/2026'));
  const weeks = fs.readdirSync(dir).filter(x => /^week-\d+\.json$/.test(x)).sort().map(x => JSON.parse(fs.readFileSync(path.join(dir,x),'utf8')));
  const rows = api.rowsFromWeeks(weeks);
  const profiles = api.profiles(rows);
  const result = {model:'team-affinity-overlay-v1',sampleRows:rows.length,profiles};
  if(args.includes('--validate'))result.validation=api.backtest(rows,9);
  if(args.includes('--project')){
    const latest=weeks[weeks.length-1];
    const eligible=latest.players.filter(p=>p.name!=='Rob Ham'&&p.pickStatuses?.some(s=>s==='observed'));
    result.projection=latest.games.filter(g=>g.awayScore==null&&g.homeScore==null&&g.initialOwnershipProjection?.perOpponentAwayPct).map(g=>{
      const base=g.initialOwnershipProjection.perOpponentAwayPct;
      const old=g.awayNoVigWinPct/100,newP=(g.sundayMorningOdds?.awayNoVigWinPct??g.awayNoVigWinPct)/100;
      const logit=p=>Math.log(p/(1-p)),sig=z=>1/(1+Math.exp(-z));
      const byName={};
      for(const {name} of eligible){
        if(!Number.isFinite(base[name]))continue;
        const b=sig(logit(Math.max(.02,Math.min(.98,base[name]/100)))+1.2*(logit(newP)-logit(old)));
        const c=sig(logit(b)+(newP>.5?1:-1)*Math.log(2.2));
        byName[name]={baseline:b,adjusted:api.adjustAway(b,name,g.away,g.home,profiles),baselineChalk:c,adjustedChalk:api.adjustAway(c,name,g.away,g.home,profiles)};
      }
      const avg=k=>Object.values(byName).reduce((s,x)=>s+x[k],0)/Object.keys(byName).length;
      return {away:g.away,home:g.home,awayWinProbability:newP,baselineAwayOwnership:avg('baseline'),adjustedAwayOwnership:avg('adjusted'),baselineChalkAwayOwnership:avg('baselineChalk'),adjustedChalkAwayOwnership:avg('adjustedChalk'),byName};
    });
  }
  if(args.includes('--self-test')){
    const assert=require('node:assert/strict');
    const liz=profiles.find(p=>p.player==='Liz Greene'&&p.team==='WAS');
    if(liz&&liz.tier==='strong')assert.equal(api.adjustAway(.12,'Liz Greene','WAS','MIN',profiles),liz.targetTeamPick);
    assert.equal(api.adjustAway(.42,'unseen player','TEN','LV',profiles),.42);
    const synthetic=[{player:'A',team:'WAS',targetTeamPick:.9,blendWeight:1,adverseGames:10}];
    assert.equal(api.adjustAway(.15,'A','WAS','MIN',synthetic),.9);
    assert.ok(Math.abs(api.adjustAway(.85,'A','MIN','WAS',synthetic)-.1)<1e-12);
  }
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
}
