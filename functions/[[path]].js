import api from "../workers/api/src/index.js";

export async function onRequest(context) {
  return api.fetch(context.request, context.env, context);
}
