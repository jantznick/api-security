# Railway deployment

Since December 2026 the whole product is one service and one Postgres on Railway. Setup, deploy,
backups, rollback, variables and domains: [deploy/railway/README.md](../deploy/railway/README.md).

## Tenancy vs service count

There is one copy of everything for all customers, never one per customer. A connector sends its
`ask_...` key; the ingest API turns the key into a service and writes that service's rows. Users
see only the organizations they belong to.
