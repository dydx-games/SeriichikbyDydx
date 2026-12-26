import { constantEqual, env, readJson, rpc } from "../_shared/server.mjs";
import { createTelegramHandler } from "./handler.mjs";

Deno.serve(createTelegramHandler({ env, rpc, constantEqual, readJson }));
