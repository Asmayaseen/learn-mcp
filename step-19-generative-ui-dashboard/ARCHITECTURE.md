\# Architecture \& Boundaries - learn-mcp-step-19



These boundaries govern every change to the MCP server. A rule change and a code change that crosses it must be reviewed separately.



| Rule | Allowed Module(s) | Forbidden Elsewhere |

| :--- | :--- | :--- |

| Database transactions \& set\_config | src/db.ts, src/tenant.ts | Tools, resources, prompts, widgets |

| Direct DB driver imports (pg, @neondatabase/\*) | src/db.ts, src/tenant.ts | src/index.ts, widgets/, scripts/ |

| KV keys \& Durable Object names | src/tenant.ts, src/events.ts, src/tasks.ts, src/user-state.ts | Ad-hoc keys in unrelated helpers/widgets |

| Secrets access | src/auth.ts, src/db.ts, src/security.ts, src/index.ts | widgets/ and client-side code |

