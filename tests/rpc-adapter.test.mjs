import test from "node:test";
import assert from "node:assert/strict";
import {rpc} from "../supabase/functions/_shared/server.mjs";
const args={p_actor:"101",p_action:"state",p_arg:"",p_request_id:""};
test("PostgREST server adapter: new and legacy hosted keys, URL and secret-safe HTTP failures",async()=>{
  const keys=["SUPABASE_URL","SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY"], original=Object.fromEntries(keys.map(k=>[k,process.env[k]])), old=globalThis.fetch;
  try{
    process.env.SUPABASE_URL="https://project.example/";process.env.SUPABASE_SECRET_KEYS=JSON.stringify({default:"sb_secret_test"});
    process.env.SUPABASE_SERVICE_ROLE_KEY="legacy-test";
    const calls=[];globalThis.fetch=async (url,options)=>{calls.push({url,options});return Response.json({ok:true,state:{paired:false}});};
    await rpc("iskrik_action",args);assert.equal(calls[0].url,"https://project.example/rest/v1/rpc/iskrik_action");assert.equal(calls[0].options.headers.apikey,"sb_secret_test");
    assert.equal(calls[0].options.headers.Authorization,undefined);assert.deepEqual(JSON.parse(calls[0].options.body),args);
    delete process.env.SUPABASE_SECRET_KEYS;await rpc("iskrik_action",args);assert.equal(calls[1].options.headers.Authorization,"Bearer legacy-test");
    await rpc("iskrik_chat",{...args,p_action:"chat_read"});assert.equal(calls[2].url,"https://project.example/rest/v1/rpc/iskrik_chat");
    globalThis.fetch=async()=>new Response("do not echo private details",{status:500});await assert.rejects(rpc("iskrik_action",args),{message:"DB_UNAVAILABLE"});
    await assert.rejects(rpc("unrecognised-rpc",args),{message:"UNKNOWN_RPC"});
  }finally{globalThis.fetch=old;for(const k of keys){if(original[k]===undefined)delete process.env[k];else process.env[k]=original[k];}}
});
