import { loadEnv } from "./config/env.js";
import { buildApp } from "./app.js";

const env = loadEnv();
const { app } = await buildApp(env);

await app.listen({ port: env.PORT, host: env.HOST });

let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "shutting down");
    // Saves every open document before exiting.
    await app.close();
    process.exit(0);
  });
}
