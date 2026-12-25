# Execution Log: what we did, every command, and why

Companion to [DEPLOYMENT-PLAN.md](DEPLOYMENT-PLAN.md). **Milestones 1 to 9 are covered** (the v2 migration on RDS was skipped).
Region: `us-east-1`. Replace `<account>` with your 12-digit AWS account ID.

## The big picture

```
Your PC ── docker build ──► image ── docker push ──► ECR
                                                      │ pulled by
                              ECS Service ──► Task (Fargate, running the image)
                                                      ▲
                              Browser ──► public IP:3000
```

| Term | Plain meaning | Why it exists |
|---|---|---|
| Image | Frozen package of app + Node + files | Runs the same everywhere |
| Container | A running copy of an image | The thing that actually serves requests |
| ECR | AWS storage for images | AWS needs somewhere to download your image from |
| Cluster | Named group for services and tasks | Organisation; empty cluster costs nothing |
| Task definition | Recipe: image, CPU, memory, port, roles, logs | ECS needs exact instructions; each change is a new **revision** |
| Task | One running copy of a task definition | Your app, live. Can hold 1+ containers (we use 1) |
| Service | "Keep N tasks running" | Restarts failed tasks, handles updates |
| Fargate | Running tasks without managing servers | No EC2 to patch or size |

---

## Milestone 1: Build the app locally

**Why first:** if something fails on AWS later, you already know the code works.

| Piece | Where | Why |
|---|---|---|
| Next.js (UI + API in one) | `app/`, `components/` | One container to deploy, not two |
| Route Handlers | `app/api/tasks/` | CRUD API |
| Health endpoint | `app/api/health/route.ts` | A cheap "am I alive?" for the ALB later. It does not touch the database |
| Prisma schema | `prisma/schema.prisma` | Describes the `Task` table; generates a typed client |
| `lib/prisma.ts` | | One shared DB client, so dev hot-reload doesn't open many connections |
| `.env` | | Keeps `DATABASE_URL` out of code and git |

### Commands

```powershell
npm install
```
Downloads dependencies. `postinstall` then runs `prisma generate`.

```powershell
npm run db:up
```
Runs `docker compose up -d db`: starts PostgreSQL in a container. `-d` = in the background. Why Docker: no Postgres install needed, and it is easy to delete.

```powershell
npm run db:migrate
```
Runs `prisma migrate dev`: turns the schema into SQL and applies it. Why migrations: table changes are versioned in `prisma/migrations/`.

```powershell
npm run dev
```
Development server at http://localhost:3000 with hot reload.

```powershell
npm run build
```
Production build. Catches type and build errors before Docker does.

### API

| Method | Path | Does |
|---|---|---|
| GET / POST | `/api/tasks` | List / create |
| GET / PATCH / DELETE | `/api/tasks/:id` | Read / update / delete |
| GET | `/api/health` | Health |

### Problem we hit
**Port 5432 already in use** by another Postgres. Fix: map `5433:5432` (host 5433 → container 5432) and point `.env` to 5433.

---

## Milestone 2: Dockerize

**Why:** ECS runs containers, not source code.

### The Dockerfile, line by line

| Line | Why |
|---|---|
| `FROM node:22-alpine AS builder` | Small Linux + Node; stage used only to build |
| `apk add openssl` | Prisma needs it on Alpine |
| `COPY package*.json` then `npm ci` | Copied first so Docker caches dependencies; `ci` installs exact lockfile versions |
| `--ignore-scripts` | Skips `postinstall`, which would run before the Prisma schema is copied |
| `COPY . .` | Brings in the source |
| `prisma generate && npm run build` | Creates the DB client and the production build |
| second `FROM` | **Multi-stage:** final image leaves build tools behind, so it is smaller |
| `ENV ... HOSTNAME=0.0.0.0` | Listen on all interfaces, or nothing outside the container can connect |
| `COPY .next/standalone`, `static`, `public` | Only what is needed to run (`output: "standalone"` in `next.config.mjs`) |
| `USER node` | Don't run as root |
| `EXPOSE 3000` | Documents the port (does not publish it) |
| `CMD ["node","server.js"]` | What runs when the container starts |

`.dockerignore` keeps `node_modules`, `.env` and `.git` out of the image: smaller, and no secrets baked in.

### Commands

```powershell
docker build -t task-manager .
```
Builds an image. `-t` names it, `.` = use this folder.

```powershell
docker compose --profile app up --build
```
Runs app + database together. `--profile app` includes the app service; `--build` rebuilds first.

```powershell
docker compose logs app
```
Shows the app container's output.

```powershell
docker compose down
```
Stops and removes the containers. Data stays in the `pgdata` volume (`down -v` deletes it).

### Networking to remember
- From your PC the DB is `localhost:5433`.
- From the app container it is `db:5432` (the Compose service name). Inside a container, `localhost` means that container itself.
- `ports: "3000:3000"` = host port : container port.

**Image vs container:** one image can start many containers; each container comes from one image. The `ecs-fargate` row in Docker Desktop is a Compose **project** holding two containers.

---

## Milestone 3: Push to ECR

**Why:** Fargate cannot read images from your PC.

### 1. Install the AWS CLI

```powershell
winget install -e --id Amazon.AWSCLI
```
Why: `docker push` needs a temporary ECR password that only the AWS API issues. Open a new terminal afterwards.

### 2. IAM user (console)
Created `ecs-learner` with `AmazonEC2ContainerRegistryFullAccess` and an access key.
Why: don't use root keys; give only the permissions needed (least privilege).

### 3. Configure

```powershell
aws configure
```
Stores the key, region and output format in `~/.aws`. Never put keys in the project or in chat.

```powershell
aws sts get-caller-identity
```
"Who am I?" Confirms the keys work and shows the account ID.

### 4. Create the repository

```powershell
aws ecr create-repository --repository-name task-manager --image-tag-mutability IMMUTABLE --region us-east-1
```
`IMMUTABLE` means `v1` can never be overwritten, so rolling back to `v1` really gives the old image.

### 5. Log Docker in

```powershell
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com
```
Gets a 12-hour token and hands it to Docker. `--password-stdin` keeps it out of command history.

### 6. Build, tag, push

```powershell
docker build --platform linux/amd64 -t task-manager:v1 .
```
`linux/amd64` matches the Fargate default (x86_64).

```powershell
docker tag task-manager:v1 <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:v1
```
The full name tells Docker which registry to push to.

```powershell
docker push <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:v1
```
Uploads the layers.

### 7. Verify

```powershell
aws ecr describe-images --repository-name task-manager --region us-east-1
```

### What the 3 entries in ECR are
`v1` (image index) → the real image (~95 MB) + build metadata (0 MB). Don't delete the untagged ones. For a single entry next time, add `--provenance=false` to `docker build`.

### Problems we hit
- Repository was first created as `tesk-manager` (typo). The name must match the image tag exactly.
- **403 Forbidden** on push: a fresh login followed by a push worked. Likely a missing or stale login.

---

## Milestone 4: Run on ECS Fargate (console)

### 1. Cluster
**ECS → Clusters → Create**, name `task-manager`, **Fargate only**.
Why: no servers to manage or pay for.

### 2. Task definition `task-manager-web`

| Setting | Value | Why |
|---|---|---|
| Launch type | Fargate, Linux/X86_64 | Matches the image platform |
| CPU / memory | 0.25 vCPU / 0.5 GB | Smallest, cheapest |
| Image | `.../task-manager:v1` | What to run |
| Container port | 3000 | Where the app listens |
| Task **execution** role | `ecsTaskExecutionRole` | Lets **ECS** pull from ECR and write logs |
| Task role | none | Would be for **your code** calling AWS; not needed |
| Logs | CloudWatch | The only way to see container output |

### 3. Service `task-manager-svc`

| Setting | Value | Why |
|---|---|---|
| Launch type | Fargate | |
| Desired tasks | 1 | Start small |
| VPC / subnets | Default, public | Simplest network with internet access |
| Security group | TCP 3000 from **My IP** | A firewall: only you can reach the app |
| Public IP | On | Needed to pull the image and to visit the app |
| Load balancer | None yet | Milestone 6 |

### 4. Test
**Cluster → Tasks → task ID → Public IP**, then open `http://<public-ip>:3000/api/health`.
Result: `{"status":"ok"}` ✅

Request path: browser → Internet Gateway → public subnet → security group → task.

### Things we learned on the way
- **Express Mode** is a shortcut that creates a load balancer (billed hourly) and more automatically. We deleted it and built a normal service to learn each part.
- The public IP is on the **task**, and it **changes** whenever the task is replaced.
- The task list does not work on AWS yet: there is no database or `DATABASE_URL` until Milestone 7.

---

## Milestone 5: Networking

**Why:** to know how a request reaches the app and how the app will reach the database. Nothing new was created; this is about the default VPC we already use.

| Term | Plain meaning | Why it matters |
|---|---|---|
| VPC | Your private network in AWS | Everything runs inside it |
| CIDR | Address range, ours is `172.31.0.0/16` | Decides which IPs exist |
| Subnet | Slice of the VPC in one availability zone (e.g. `us-east-1a`) | Using several zones survives a zone failure |
| Route table | Directions for traffic | Decides whether a subnet is public or private |
| Internet Gateway | Door between VPC and internet | Without a route to it, no direct internet |
| Public subnet | Routes `0.0.0.0/0` to the Internet Gateway | ALB and our tasks live here |
| Private subnet | No route to the Internet Gateway | Safer for databases |
| NAT Gateway | Outbound only internet for private resources | Billed hourly, we don't use it |
| Security group | Firewall on a network interface | Inbound is blocked unless allowed |

### Routes to expect (console → VPC → Route tables)

| Destination | Target | Meaning |
|---|---|---|
| `172.31.0.0/16` | local | Traffic stays inside the VPC |
| `0.0.0.0/0` | `igw-...` | Everything else goes to the internet |

### Security groups

```
Internet → ALB (80 from My IP) → Task (3000 from alb-sg) → RDS (5432 from task group, planned)
```

**Why:** each layer accepts traffic only from the one before it (least privilege). A group as the source keeps working when IPs change.

- The group is set on the **service**; each task's network interface gets it.
- Rule edits apply to running tasks immediately.
- Port 3000 is open only on each task's interface, not across the VPC.

### Request paths
- **In:** browser → Internet Gateway → ALB → target group → task.
- **Database (planned):** task → `local` route → RDS in the same VPC, with no public access.

**Debug tip:** a timeout usually means a security group or routing problem; an error page means you reached the app.

---

## Milestone 6: Application Load Balancer ✅

**Why at all:** a task's public IP changes on every replacement, and with 2 tasks you need one address that shares the traffic.

```
Browser ── :80 ──► ALB (alb-sg) ── :3000 ──► Target group ──► Task 1 / Task 2
```

| Step | What we did | Why |
|---|---|---|
| 1. ALB security group `alb-sg` | Inbound HTTP 80 from My IP | The ALB is the only public door, so control who can knock |
| 2. Target group | Type IP, HTTP 3000, health check `/api/health`, no targets added | The ALB's list of where to send traffic. IP type because each Fargate task has its own IP. ECS adds and removes IPs itself. The health check keeps traffic away from broken tasks |
| 3. Load balancer `task-manager-ALB` | Internet-facing, 2+ zones, `alb-sg`, listener HTTP:80 → target group | Gives one stable DNS name. The **listener** says what to do with requests on a port |
| 4. Task security group | Port 3000 from `alb-sg` only; removed the My IP rule | Nobody can bypass the ALB. A group as source keeps working when IPs change |
| 5. Service update | Attached ALB, listener and target group; desired tasks 2 | Connects ECS to the ALB so new tasks register automatically. 2 tasks survive one failing |

**Test:** `http://<alb-dns-name>/api/health` (port 80, so no `:3000`).

### Problems we hit
- **"You may not specify a referenced group id for an existing IPv4 CIDR rule":** delete the old rule and add a new one.
- **Listener field empty on the service form:** select HTTP:80.
- **Targets draining and tasks being replaced, only 1 healthy:** check target **Health status details** and service **Events**. A common cause is a task in a zone the ALB does not cover.
- **"Failed to load tasks":** expected, there is no database until Milestone 7.

**When stopping:** set desired tasks to 0 **and delete the ALB**, since it bills even with no tasks.

---

## Milestone 7: RDS PostgreSQL ✅

**Why:** AWS tasks cannot reach the database on your PC, and tasks are thrown away and replaced, so data must live outside them.

### Step 1: Database security group `rds-sg`
Inbound PostgreSQL 5432, source `task-manager-sg`.
**Why:** only the app may talk to the database.

### Step 2: Create the database (RDS → Create database)

| Setting | Value | Why |
|---|---|---|
| Engine | PostgreSQL 16 | Same major version as local |
| Template / class | Free tier or Dev/Test, `db.t4g.micro`, single instance | Lowest cost |
| Identifier / user | `task-manager-db` / `taskuser` | |
| Password | Letters and numbers | Symbols would need escaping in the URL |
| Public access | **No** | Not reachable from the internet |
| Security group | `rds-sg` only | |
| Initial database name | `taskdb` | Matches the URL |

### Step 3: Store `DATABASE_URL`
Systems Manager → Parameter Store → `/task-manager/DATABASE_URL`, type **SecureString**:

```
postgresql://taskuser:<password>@<rds-endpoint>:5432/taskdb?schema=public&sslmode=require
```

**Why:** the password is encrypted and never written in the task definition or git. `sslmode=require` encrypts the connection.

Added an inline policy to the **execution role** allowing `ssm:GetParameters` on that parameter.
**Why:** ECS reads the secret before the container starts, and it may not do that by default.

### Step 4: Create the tables with a one-time task
**Why:** the new database is empty. Your PC can't reach it (private), and the app image has no Prisma CLI. So we pushed the **build stage** as a second image.

```powershell
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com
```
Signs Docker in to ECR (lasts 12 hours).

```powershell
docker build --platform linux/amd64 --provenance=false --target builder -t <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:migrate-v1 .
```
`--target builder` stops after the first stage, which still has Prisma and the migration files. That is why it is ~577 MB, against ~96 MB for the app.

```powershell
docker push <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:migrate-v1
```
Uploads it so Fargate can pull it.

Task definition `task-manager-migrate`: Fargate, 0.25 vCPU, 1 GB, no port, `DATABASE_URL` as **ValueFrom** `/task-manager/DATABASE_URL`, command `npx,prisma,migrate,deploy`.

**Run new task** with `task-manager-sg` and public IP on. Success = task **Stopped** with **exit code 0**.
`migrate deploy` applies the saved migrations and never resets data (`migrate dev` is for local use only).

### Step 5: Connect the app
New revision of `task-manager-web` with the same `DATABASE_URL` variable → **Service → Update** → pick that revision → Force new deployment.
**Why:** a new revision changes nothing until the service is told to use it. ECS starts new tasks, checks health, then stops the old ones.

**Test:** open `http://<alb-dns-name>/tasks` and add a task. To prove the data is kept, stop a task and refresh.

### Problem we hit
**P1001 Can't reach database server:** the migration task was given `rds-sg` instead of `task-manager-sg`. `rds-sg` accepts 5432 only from members of `task-manager-sg`.

---

## Milestone 8: Logs and monitoring ✅

**Why:** you can't SSH into a Fargate task, so logs, events and metrics are how you find problems.

### Logs
The `awslogs` driver in the task definition sends everything the container prints to CloudWatch.

| Item | Value | Why |
|---|---|---|
| Log group (app) | `/aws/ecs/task-manager/web-67ae` | One app's logs. Check `awslogs-group` in the task definition JSON |
| Log group (migration) | `/ecs/task-manager-migrate` | Output of the one-time task |
| Log stream | `ecs/Main/<task-id>` | One per task |
| Retention | 7 days | "Never expire" keeps costing money |

This app logs only startup messages and errors, not successful requests.

### Break test
1. Delete the 5432 rule in `rds-sg`.
2. Stop the tasks, so new ones have no open database connection.
3. Open `/tasks`, then look in the newest log stream for `Can't reach database server`.
4. Add the rule back: PostgreSQL 5432 from `task-manager-sg`.

**Lesson:** targets stay healthy while the database is unreachable, because `/api/health` does not check it.

### Other places to look

| Where | Tells you |
|---|---|
| Service → **Events** | Deployments, failed health checks |
| Stopped task → **Stopped reason** | Why a task died |
| Target group → **Targets** | Whether the ALB reaches each task |
| Service → **Health and metrics** | CPU and memory |

### Alarm `task-manager-unhealthy`
`ApplicationELB → HealthyHostCount`, Minimum, 1 minute, lower than 2, email through an SNS topic (confirm the subscription email).
**Why:** you hear about a lost task without watching the console. Setting desired tasks to `1` tests it.
It will also alert when you pause the project. If you recreate the ALB, recreate the alarm, because the metric is tied to that ALB.

### Which layer is broken?

| Symptom | Likely cause |
|---|---|
| Page times out | ALB security group, or your IP changed |
| `503` | No healthy tasks |
| Task stops at startup | Image, role or secret |
| Page loads, tasks fail | Database or `rds-sg` |

---

## Milestone 9: Manual update and rollback

**Why:** this is how a new version is shipped without CI/CD, and how it is undone.

### What changed in v2
Board view, priority and due date, search, sorting and stats. Migration `add_priority_due_date` adds `priority` (default `MEDIUM`) and `dueDate` (optional).

### Release order: database first, then app

```powershell
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com
```
Signs Docker in to ECR.

```powershell
docker build --platform linux/amd64 --provenance=false --target builder -t <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:migrate-v2 .
docker push <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:migrate-v2
```
A new migration image, because it must contain the new migration file.

New revision of `task-manager-migrate` with `migrate-v2` → **Run new task** (`task-manager-sg`, public IP on) → wait for exit code 0.

```powershell
docker build --platform linux/amd64 --provenance=false -t <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:v2 .
docker push <account>.dkr.ecr.us-east-1.amazonaws.com/task-manager:v2
```
The new app image. Tags are immutable, so every release needs a new one.

New revision of `task-manager-web` with `v2` → **Service → Update** → pick that revision.
ECS starts new tasks, waits for them to be healthy, then drains the old ones.

### Rollback
**Service → Update** → choose the previous revision (the one using `v1`).
It works because revision and image are both unchanged. Rollback reverts **code, not the database**, so migrations should stay compatible with the old code (new columns optional or with a default).

### Problems we hit
- **"The column `Task.priority` does not exist in the current database":** the v2 app ran before the migration reached RDS. Fix: run the `migrate-v2` task. No app redeploy is needed.
- **Local page still showed the old UI:** port 3000 was served by the old Docker container, and the dev server had moved to 3001. Stop it with `docker compose --profile app stop app`, or rebuild it.

**Status:** the RDS migration for v2 was skipped, so a deployed v2 shows the column error until it is run or the service is rolled back to `v1`.

---

## Ports and security groups explained

### The whole path

```
Browser
  │  ① port 80
  ▼
ALB                 wears alb-sg
  │  ② port 3000
  ▼
Task (Next.js)      wears task-manager-sg
  │  ③ port 5432
  ▼
RDS (PostgreSQL)    wears rds-sg
```

These are **three separate connections**, not one port being converted. The ALB receives your request, then opens its own connection to a task. The task opens its own connection to the database.

### Who listens where

| Port | Listener | Set in |
|---|---|---|
| 80 | ALB | ALB **listener** HTTP:80 → forward to `task-manager-TG` |
| 3000 | Next.js inside the task | `PORT=3000` in the Dockerfile; declared in the task definition; used by the target group and service |
| 5432 | PostgreSQL on RDS | RDS default; also in `DATABASE_URL` |

### How port 3000 is wired

```
Task definition          Service                          Target group
container Main     ──►   load balancer: Main:3000   ──►   172.31.x.x : 3000
port 3000                target group: task-manager-TG    172.31.y.y : 3000
```

When a task starts, the **service** adds that task's IP and port 3000 to the target group, and removes it when the task stops. You never add IPs by hand. The app must really listen on 3000; the task definition only declares it.

### Security groups: badge and lock

A security group does two jobs:
- **Lock:** its inbound rules say who may enter whatever wears it.
- **Badge:** other groups can name it as an allowed source.

| Group | Worn by | Inbound port | Allowed source | Meaning |
|---|---|---|---|---|
| `alb-sg` | ALB | 80 | My IP | Only you can open the site |
| `task-manager-sg` | Tasks (set on the service) | 3000 | `alb-sg` | Only the ALB can call the app |
| `rds-sg` | RDS | 5432 | `task-manager-sg` | Only the app can reach the database |

**How to read a row:** "`rds-sg` lets in port 5432 from anything wearing `task-manager-sg`."

- A task must **wear** `task-manager-sg`, never `rds-sg`. `rds-sg` belongs only on the database.
- Groups are used as sources because task and ALB IPs change; group membership does not.
- Groups are **stateful**: replies go back without an extra rule.
- Outbound is open by default, so tasks can pull images and call the database.

### Compared with Docker Compose

| Local | AWS |
|---|---|
| `"3000:3000"` maps your PC to the container | No mapping; each task has its own IP, and the ALB forwards |
| App reaches the database at `db:5432` | App reaches it at the RDS endpoint, port 5432 |
| `"5433:5432"` avoids your other Postgres | Not needed |

---

## Cost and cleanup

| Action | How | Why |
|---|---|---|
| Pause | Service → Update → Desired tasks `0` | No running tasks, no task charges |
| Resume | Recreate the ALB, then set desired tasks to `2` | The ALB DNS name will be new |
| Delete the ALB | EC2 → Load Balancers → Delete | It bills even with no tasks |
| Stop the database | RDS → Actions → Stop temporarily | No instance charge while stopped; storage still bills, and AWS restarts it after 7 days |
| Check leftovers | EC2 → Load Balancers, Target Groups | Express Mode may leave a billed load balancer |
| Watch spending | AWS Budgets alert | Early warning |

ECR storage and CloudWatch logs can still cost a little while paused.

## Troubleshooting

| Symptom | Look at |
|---|---|
| Task stops | Task → **Stopped reason** |
| Service starts nothing | Service → **Events** |
| App errors | Task → **Logs** |
| Page times out | Security group (has your IP changed?), public IP, port 3000 |
| Push denied | Log in again; check region, repository name and IAM policy |

