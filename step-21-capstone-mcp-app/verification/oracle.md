# Business Oracle — learn-mcp-step-21

| # | Question | Expected Answer (worked out separately) | Match Rule | Result |
| :--- | :--- | :--- | :--- | :--- |
| 1 | List recent events for org_98e2026e-400 | 5 events including EVT-D559BD2829FF | Exact event IDs | Pending live check |
| 2 | Subscribe with https://localhost/hook | Rejected (SSRF block) | Error contains local/private | Pending live check |
| 3 | Cross-tenant replay with wrong orgId | Refused (403 / CONFIRMATION_FORBIDDEN) | ok === false | Verified in unit test |
