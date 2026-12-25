# Task Manager (Next.js + Prisma + PostgreSQL)

Project for learning ECS Fargate / ECR / ALB / RDS. See [DEPLOYMENT-PLAN.md](DEPLOYMENT-PLAN.md). This covers Milestone 1 (local app) and the Docker files for Milestone 2.

## Run locally

```powershell
npm install
copy .env.example .env      # skip if .env already exists
npm run db:up               # PostgreSQL in Docker (host port 5433)
npm run db:migrate          # create tables
npm run dev
```

Open http://localhost:3000.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/tasks` | List tasks |
| POST | `/api/tasks` | Create (`title`, optional `description`, `status`) |
| GET | `/api/tasks/:id` | Get one |
| PATCH | `/api/tasks/:id` | Update title / description / status |
| DELETE | `/api/tasks/:id` | Delete |
| GET | `/api/health` | Health check (for the ALB later) |

Statuses: `TODO`, `IN_PROGRESS`, `COMPLETED`.

## Run the production image (Milestone 2)

```powershell
docker compose --profile app up --build
```

The app container needs the tables, so run `npm run db:migrate` against the compose database first.
