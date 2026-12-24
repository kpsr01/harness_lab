export function createQueue({ now, leaseMs=1000, maxAttempts=3 }) {
 const jobs=new Map();
 let serial=0;
 return {
  enqueue(id,payload){
   if(jobs.has(id)) return false;
   jobs.set(id,{id,payload,status:"queued",attempts:0,token:null,expiresAt:null});
   return true;
  },
  claim(worker){
   for(const job of jobs.values()){
    if(job.status!=="queued") continue;
    job.status="running";job.attempts++;job.token=worker+":"+ ++serial;job.expiresAt=now()+leaseMs;
    return {id:job.id,payload:job.payload,token:job.token,attempts:job.attempts,expiresAt:job.expiresAt};
   }
   return null;
  },
  complete(id,token){
   const job=jobs.get(id);
   if(!job||job.status!=="running") return false;
   job.status="completed";
   return true;
  },
  fail(id,token){
   const job=jobs.get(id);
   if(!job||job.status!=="running") return false;
   job.status=job.attempts>=maxAttempts?"dead":"queued";
   return true;
  },
  get(id){return jobs.get(id)??null;}
 };
}
