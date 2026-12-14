import { Router, Request, Response } from "express";
import { z } from "zod";
import { requireUser, requireTenant, AuthUser, TenantContext } from "./context";
import { forbidden } from "./errors";

type Method = "get" | "post" | "put" | "patch" | "delete";

type Base = { req: Request; res: Response; params: Record<string, string>; query: Record<string, string | undefined> };
type Access = "public" | "user" | "tenant" | "superadmin";
type Ctx<A extends Access, B> = Base & { body: B } & (A extends "public"
    ? {}
    : A extends "tenant"
      ? { user: AuthUser; t: TenantContext }
      : { user: AuthUser });

export const openApiPaths: Record<string, Record<string, unknown>> = {};
export const router = Router();

/** Registers an endpoint once for both Express and the OpenAPI document. */
export function route<A extends Access, S extends z.ZodType = z.ZodUnknown>(
  method: Method,
  path: string,
  options: { access: A; summary: string; body?: S },
  handler: (ctx: Ctx<A, z.output<S>>) => Promise<unknown>,
) {
  const docPath = path.replace(/:(\w+)/g, "{$1}");
  (openApiPaths[docPath] ??= {})[method] = {
    summary: options.summary,
    tags: [path.split("/")[path.startsWith("/tenants/:") ? 3 : 1] ?? "tenants"],
    security: options.access === "public" ? [] : [{ bearer: [] }],
    parameters: [...path.matchAll(/:(\w+)/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    })),
    ...(options.body && {
      requestBody: {
        content: { "application/json": { schema: z.toJSONSchema(options.body, { io: "input", unrepresentable: "any" }) } },
      },
    }),
    responses: { "200": { description: "{ data }" }, default: { description: "{ error: { code, message } }" } },
  };

  router[method](path, async (req, res) => {
    const ctx: any = { req, res, params: req.params, query: req.query };
    if (options.access !== "public") ctx.user = await requireUser(req);
    if (options.access === "superadmin" && !ctx.user.isSuperAdmin) throw forbidden();
    if (options.access === "tenant") ctx.t = await requireTenant(ctx.user, String(req.params.tenantId), req);
    ctx.body = options.body ? options.body.parse(req.body ?? {}) : undefined;
    const data = await handler(ctx);
    if (!res.headersSent) res.json({ data: data ?? null });
  });
}
