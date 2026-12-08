import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

/**
 * Dev only: `RADAR_API_ORIGIN=https://… npm run dev` serves the app against a deployed Worker's `/api`
 * (read-only, live data) instead of running the Worker locally, which needs Cloudflare credentials for its
 * remote R2 binding. The origin is deliberately not in the repo. Behind an HTTP proxy, also set
 * NODE_USE_ENV_PROXY=1 so Node's fetch uses it.
 */
function apiFrom(origin: string): Plugin {
  const base = new URL(origin);
  return {
    name: "api-from-deployed-worker",
    configureServer(server) {
      server.middlewares.use("/api", (req, res) => {
        // The project has no Node types, so the request's fields are read through a narrow type.
        const { url: path = "", method } = req as { url?: string; method?: string };
        const url = new URL(`/api${path}`, base);
        fetch(url, { method: method === "HEAD" ? "HEAD" : "GET" })
          .then(async (r) => {
            res.statusCode = r.status;
            for (const h of ["content-type", "cache-control", "etag", "last-modified"]) {
              const v = r.headers.get(h);
              if (v) res.setHeader(h, v);
            }
            res.end(Buffer.from(await r.arrayBuffer()));
          })
          .catch((e: unknown) => {
            server.config.logger.error(`api proxy ${url.pathname}: ${String(e)}`);
            res.statusCode = 502;
            res.end();
          });
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const apiOrigin = command === "serve" ? process.env.RADAR_API_ORIGIN : undefined;
  return {
    plugins: [react(), apiOrigin ? apiFrom(apiOrigin) : cloudflare()],
  };
});
