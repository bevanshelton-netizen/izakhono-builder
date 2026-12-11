import { handleRequest } from '../../server.mjs';

export default async function handler(req, res) {
  req.url = '/api/chat/health';
  return handleRequest(req, res);
}
