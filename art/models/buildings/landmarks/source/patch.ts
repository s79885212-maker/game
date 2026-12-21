// Кусок настоящего мира для world.py: земля, вода, поверхности, объекты.
//   node patch.ts x z радиус шаг кусок.json [x z радиус шаг ещё.json …]
import { writeFileSync } from 'node:fs';
import { loadArea, loadTerrainParams, loadProps } from '../../../../../src/world/load.ts';
import { generateTerrain, heightAt, waterAt, surfaceAt } from '../../../../../src/world/terrain.ts';
import { placeProps } from '../../../../../src/world/props.ts';
const area=loadArea(), pp=loadProps(); const t=generateTerrain(area,loadTerrainParams()); const props=placeProps(area,t,pp);
const jobs=process.argv.slice(2);
while(jobs.length){const [x,z,r,step]=jobs.splice(0,4).map(Number); const out=jobs.shift()!;
 const n=Math.round(2*r/step)+1; const h=[],w=[],s=[];
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){const X=x-r+i*step,Z=z-r+j*step;h.push(+heightAt(t,X,Z).toFixed(3));const q=waterAt(t,X,Z);w.push(q===null?null:+q.toFixed(2));s.push(surfaceAt(t,X,Z));}
 writeFileSync(out,JSON.stringify({x,z,r,step,n,h,w,s,surf:area.surfaces.map((q:any)=>[q.id,q.color]),props:props.filter(p=>Math.abs(p.x-x)<r&&Math.abs(p.z-z)<r&&!p.kind.startsWith('collider')).map(p=>[p.kind,p.x,p.y,p.z,p.rot,p.scale])}));}
