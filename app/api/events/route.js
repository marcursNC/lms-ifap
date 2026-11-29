import {signatureValid} from '../../../lib/server-security.mjs'
export async function POST(req){
  const raw=await req.text();
  if(!signatureValid(raw,req.headers.get('x-lms-signature'),process.env.N8N_WEBHOOK_SECRET)) return Response.json({error:'Signature invalide'},{status:401});
  let event; try{event=JSON.parse(raw)}catch{return Response.json({error:'JSON invalide'},{status:400})}
  return Response.json({accepted:true,event});
}
