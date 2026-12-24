import test from "node:test";
import assert from "node:assert/strict";
import {createQueue} from "../src/queue.mjs";
test("enqueue and complete",()=>{
 const q=createQueue({now:()=>0});assert.equal(q.enqueue("job",{x:1}),true);
 const c=q.claim("worker");assert.equal(c.id,"job");assert.equal(q.complete(c.id,c.token),true);
 assert.equal(q.get("job").status,"completed");assert.equal(q.claim("worker"),null);
});
