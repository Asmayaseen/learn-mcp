# Release & Rollback Checklist - learn-mcp-step-19

1. Run tests: npx vitest run test/security.test.ts
2. Run architecture check: bash scripts/check-architecture.sh
3. Build once: npx cf build
4. Deploy to staging & run cross-client smoke test (claude.ai, Claude Desktop, ChatGPT)
5. Update VERIFICATION.md and get manual approval for production
6. Deploy to production: npx cf deploy --secrets-file .dev.vars
7. Watch live logs: npx cf observability tail
8. Rollback if error rate spikes: npx cf rollback
