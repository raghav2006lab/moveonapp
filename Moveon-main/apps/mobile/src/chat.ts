export type Message = {id:number;body:string;mine:boolean;createdAt:string};

// The send response and the next inbox refresh may include the same message.
export function mergeMessages(previous:Message[], batch:Message[]){
  const byId=new Map(previous.map(m=>[m.id,m]));
  for(const message of batch)byId.set(message.id,message);
  return [...byId.values()].sort((a,b)=>b.id-a.id);
}
