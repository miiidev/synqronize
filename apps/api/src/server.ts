import "dotenv/config";
import http from "node:http";
import { createApp } from "./app.js";
import { attachRealtimeServer } from "./lib/realtimeServer.js";

const port = Number(process.env.PORT ?? 3001);
const app = createApp();
const httpServer = http.createServer(app);

attachRealtimeServer(httpServer);

httpServer.listen(port, () => {
  console.log(`Synqronize API listening on http://localhost:${port}`);
});
