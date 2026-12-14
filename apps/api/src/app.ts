import cookieParser from "cookie-parser";
import cors from "cors";
import express, { ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AllocationError } from "@messmate/calculation-engine";
import { db } from "./db";
import { env } from "./env";
import { HttpError } from "./lib/errors";
import { openApiPaths, router } from "./lib/route";
import "./modules/auth";
import "./modules/tenants";
import "./modules/meals";
import "./modules/bazar";
import "./modules/finance";
import "./modules/periods";
import "./modules/activity";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { "script-src": ["'self'"] } } }));
  app.use(cors({ origin: env.origins, credentials: true, exposedHeaders: ["Content-Disposition"] }));
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());

  app.get("/health", async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  });

  const limit = (max: number) =>
    rateLimit({
      windowMs: 60_000,
      limit: max,
      skip: () => env.NODE_ENV === "test",
      message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a minute." } },
    });
  app.use(["/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/forgot-password", "/api/v1/auth/reset-password", "/api/v1/invitations"], limit(15));
  app.use("/api", limit(600));

  const openapi = {
    openapi: "3.1.0",
    info: { title: `${env.APP_NAME} API`, version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    paths: openApiPaths,
  };
  app.get("/api/openapi.json", (_req, res) => void res.json(openapi));
  if (env.NODE_ENV !== "production") app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openapi));

  app.use("/api/v1", router);
  app.use((_req, res) => void res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found" } }));

  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    const send = (status: number, code: string, message: string, details?: unknown) =>
      void res.status(status).json({ error: { code, message, details } });
    if (err instanceof HttpError) return send(err.status, err.code, err.message, err.details);
    if (err instanceof ZodError)
      return send(400, "VALIDATION", err.issues[0]?.message ?? "Invalid input", err.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    if (err instanceof AllocationError) return send(400, "ALLOCATION", err.message);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
      return send(409, "CONFLICT", "This record already exists");
    if (err?.type === "entity.parse.failed") return send(400, "BAD_REQUEST", "Invalid JSON");
    // Log the failure, never the request body (it may hold passwords or tokens).
    console.error(JSON.stringify({ level: "error", method: req.method, path: req.path, message: String(err?.stack ?? err) }));
    send(500, "INTERNAL", "Something went wrong");
  };
  app.use(onError);
  return app;
}
