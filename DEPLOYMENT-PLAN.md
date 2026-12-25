# Task Manager --- AWS Deployment Plan

## 1. Project goal

Build and deploy a small full-stack Task Manager using **Next.js App
Router**, **TypeScript**, **PostgreSQL**, and **Prisma**.

The main objective is to learn container-based deployment on AWS. The
project deliberately excludes CI/CD: deployment and updates will be
performed manually.

## 2. Application scope

Keep the application intentionally small so that most of the effort goes
into deployment.

### Core features

-   Create a task.
-   List all tasks.
-   View a task by ID.
-   Update a task (title, description, status).
-   Delete a task.
-   Use three statuses: `TODO`, `IN_PROGRESS`, and `COMPLETED`.

Authentication is optional and should be postponed unless it is needed
for the application.

### Technology stack

  Layer                Technology
  -------------------- ---------------------------------
  Frontend             Next.js App Router + TypeScript
  Backend              Next.js Route Handlers
  Database             PostgreSQL
  ORM                  Prisma
  Local containers     Docker Compose
  Container registry   Amazon ECR
  Container runtime    Amazon ECS with AWS Fargate
  Load balancing       Application Load Balancer (ALB)
  Managed database     Amazon RDS for PostgreSQL
  Logs and metrics     Amazon CloudWatch

## 3. Target deployment architecture

The Next.js application will run as **one container**. It will serve
both the web UI and API Route Handlers. ECS will run that container as a
Fargate task.

``` text
                         Users / Browser
                                |
                                v
                    Application Load Balancer
                                |
                                v
                       ECS Service (Fargate)
                         |             |
                         v             v
                    Next.js task   Next.js task
                    (UI + API)     (UI + API)
                         |             |
                         +------+------+
                                |
                                v
                      Amazon RDS PostgreSQL

      Developer machine
             |
       Docker build
             |
             v
       Amazon ECR repository
             |
       ECS pulls image when
       a task is started/updated

       CloudWatch receives container logs
```

The two-task setup is a later scaling step. Start with one task to keep
the initial deployment simple.

## 4. Deployment milestones

### Milestone 1 --- Build the application locally

**Goal:** Have a working Next.js application before introducing AWS.

Tasks:

1.  Create a Next.js project using the App Router and TypeScript.
2.  Create the task list and task creation/editing UI.
3.  Implement Route Handlers for task CRUD operations.
4.  Define the Prisma schema and generate the Prisma client.
5.  Run PostgreSQL locally, preferably with Docker Compose.
6.  Configure the database connection through `DATABASE_URL`.
7.  Run Prisma migrations and test all CRUD operations.

Expected API endpoints:

  Method   Endpoint           Purpose
  -------- ------------------ ---------------
  GET      `/api/tasks`       List tasks
  POST     `/api/tasks`       Create a task
  GET      `/api/tasks/:id`   Get one task
  PATCH    `/api/tasks/:id`   Update a task
  DELETE   `/api/tasks/:id`   Delete a task

**Done when:** The UI and API work locally, data persists in PostgreSQL,
and the application can be started from a clean setup using documented
commands.

### Milestone 2 --- Dockerize the Next.js application

**Goal:** Run the application in a container locally.

Tasks:

1.  Add a production-ready `Dockerfile` (prefer a multi-stage build).
2.  Configure Next.js standalone output if using the standalone
    deployment approach.
3.  Add a `.dockerignore` file.
4.  Build the image locally.
5.  Run the container and map its application port.
6.  Supply runtime environment variables securely.
7.  Verify the UI and API from the host machine.
8.  Confirm the container can reach the PostgreSQL service when both run
    through Docker Compose.

Learn and understand:

-   Image versus container.
-   Dockerfile instructions and build stages.
-   Port mapping.
-   Environment variables.
-   Container networking.
-   Container logs and exit codes.

**Done when:** The production image runs locally and can connect to the
database.

### Milestone 3 --- Push the image to Amazon ECR

**Goal:** Store the application image in AWS.

Tasks:

1.  Create an ECR repository for the Task Manager.
2.  Authenticate the local Docker client to ECR using the AWS CLI.
3.  Build and tag the application image.
4.  Push the tagged image to ECR.
5.  Open the repository and verify that the image and tag are present.

Use meaningful tags, such as a version number or short Git commit
identifier. Avoid relying only on the mutable `latest` tag.

Learn and understand:

-   ECR repository.
-   Image tags and digests.
-   Registry authentication.
-   Image push and pull.
-   IAM permissions required for publishing images.

**Done when:** The application image is visible in ECR and can be pulled
from the repository.

### Milestone 4 --- Deploy to ECS using Fargate

**Goal:** Run the container in AWS without managing EC2 instances.

Tasks:

1.  Create an ECS cluster.
2.  Create an ECS task definition.
3.  Configure the task's CPU and memory.
4.  Configure the container image using the ECR image URI.
5.  Set the container port and required environment variables.
6.  Configure the task execution role so ECS can pull from ECR and
    publish logs.
7.  Create an ECS service using the Fargate launch type.
8.  Start with one task.
9.  Check the task state and inspect its logs in CloudWatch.

Initially, use a simple networking setup suitable for learning. Do not
expose the database publicly.

Learn and understand:

-   ECS cluster.
-   Task definition.
-   Task.
-   ECS service.
-   Fargate.
-   Task execution role versus task role.
-   Desired count and task lifecycle.
-   Container health checks and restart behavior.

**Done when:** ECS starts the Next.js container successfully and the
application responds through its assigned network address or load
balancer.

### Milestone 5 --- Understand AWS networking

**Goal:** Understand how traffic reaches the application and how the
application reaches the database.

Tasks:

1.  Learn the purpose of a VPC and CIDR ranges.
2.  Identify public and private subnets across availability zones.
3.  Understand route tables and an Internet Gateway.
4.  Understand security groups and least-privilege inbound/outbound
    rules.
5.  Place the application tasks in the intended subnets.
6.  Ensure only the required traffic can reach the application.
7.  Plan private connectivity from the application to PostgreSQL.

Concepts to understand:

-   VPC.
-   Public versus private subnet.
-   Route table.
-   Internet Gateway.
-   NAT Gateway.
-   Security group.
-   Network access path.

**Done when:** You can explain the path of an incoming request and the
network path from the application container to the database.

### Milestone 6 --- Add an Application Load Balancer

**Goal:** Route HTTP traffic to the ECS service and prepare for multiple
tasks.

Tasks:

1.  Create an Application Load Balancer.
2.  Configure a target group for the application container port.
3.  Configure a health check endpoint, such as `/api/health`.
4.  Configure the ALB listener.
5.  Attach the target group to the ECS service.
6.  Verify that the target becomes healthy.
7.  Open the application through the ALB DNS name.
8.  Increase the ECS service desired count to two and verify that both
    tasks register as healthy targets.

Learn and understand:

-   ALB listener.
-   Target group.
-   Health checks.
-   ECS service integration.
-   Request distribution.
-   Why the ALB must be able to reach the tasks.

**Done when:** The application is reachable through the ALB and the
service can run more than one healthy task.

### Milestone 7 --- Move PostgreSQL to Amazon RDS

**Goal:** Use a managed database rather than a database container.

Tasks:

1.  Create an RDS PostgreSQL database.
2.  Choose an appropriate subnet group and networking configuration.
3.  Keep the database private.
4.  Configure the RDS security group to allow PostgreSQL traffic only
    from the ECS application security group.
5.  Configure the application's `DATABASE_URL` using a secure
    configuration mechanism.
6.  Run Prisma migrations against RDS.
7.  Verify CRUD operations using the deployed application.
8.  Confirm that database data remains available after an application
    task is replaced.

Learn and understand:

-   RDS DB instance.
-   DB subnet group.
-   Database security groups.
-   Database credentials and secret handling.
-   Backups and retention.
-   Database migrations.

**Done when:** The deployed application uses RDS successfully and the
database is not publicly accessible.

### Milestone 8 --- Logs, monitoring, and operational checks

**Goal:** Learn how to troubleshoot a deployed application.

Tasks:

1.  Configure the ECS `awslogs` log driver.
2.  Open the application's log group in CloudWatch.
3.  Generate successful and failing requests and inspect their logs.
4.  Inspect ECS service events and stopped-task reasons.
5.  Review basic CPU and memory metrics.
6.  Configure a simple CloudWatch alarm if useful.
7.  Check the ALB target health and ECS service desired/running task
    counts.

Learn and understand:

-   CloudWatch log groups and streams.
-   ECS service events.
-   Container stdout/stderr.
-   Metrics and alarms.
-   Health checks and troubleshooting.

**Done when:** You can locate application logs, diagnose a failed task,
and identify whether the issue is in the application, container,
networking, or database.

### Milestone 9 --- Manual application update

**Goal:** Practice a new release without CI/CD.

Tasks:

1.  Make a small application change.
2.  Build a new Docker image locally.
3.  Tag it with a new version.
4.  Push the image to ECR.
5.  Update the ECS task definition to reference the new image.
6.  Update the ECS service to use the new task definition revision.
7.  Wait for the deployment to stabilize.
8.  Verify the application and target health.
9.  Learn how to roll back to the previous task definition revision if
    needed.

**Done when:** You can independently publish and deploy a new version
manually.

## 5. Suggested project structure

``` text
task-manager/
├── app/
│   ├── api/
│   │   ├── health/
│   │   │   └── route.ts
│   │   └── tasks/
│   │       ├── route.ts
│   │       └── [id]/
│   │           └── route.ts
│   ├── tasks/
│   │   └── page.tsx
│   ├── layout.tsx
│   └── page.tsx
├── components/
├── lib/
│   └── prisma.ts
├── prisma/
│   └── schema.prisma
├── public/
├── Dockerfile
├── .dockerignore
├── docker-compose.yml
├── .env.example
└── package.json
```

Adjust the structure as the application develops. Keep real credentials
out of source control.

## 6. Deployment checklist

Use this as the final acceptance checklist.

-   [ ] Application works locally.
-   [ ] PostgreSQL and Prisma work locally.
-   [ ] Production Docker image builds successfully.
-   [ ] Docker image runs locally.
-   [ ] Image is pushed to ECR.
-   [ ] ECS task definition references the ECR image.
-   [ ] ECS Fargate service starts successfully.
-   [ ] Application networking and security groups are understood.
-   [ ] ALB health checks pass.
-   [ ] Multiple ECS tasks can run behind the ALB.
-   [ ] RDS PostgreSQL is reachable privately from ECS.
-   [ ] Application logs appear in CloudWatch.
-   [ ] A new version can be deployed manually.
-   [ ] Rollback to a previous task definition revision is understood.

## 7. Cost and cleanup precautions

AWS resources can incur charges even when the application receives no
traffic.

-   Start with one ECS task and the smallest suitable CPU/memory
    configuration.
-   Build and test locally before creating AWS resources.
-   Delay ALB and RDS until their milestones; both can have ongoing
    costs.
-   NAT Gateways can be particularly expensive. Learn their purpose
    before creating one.
-   Set AWS Budgets or billing alerts before experimenting.
-   Check the current AWS pricing and free-tier eligibility for your
    account and region.
-   When finished, delete resources you no longer need. Check for load
    balancers, NAT Gateways, RDS instances, ECR storage, CloudWatch
    logs, and other billable resources.
-   Take care not to delete data you want to keep. Back up the database
    before removing it.

## 8. Explicitly out of scope

To keep the project focused on deployment, this version does not
include:

-   CI/CD or GitHub Actions.
-   Kubernetes or EKS.
-   Microservices.
-   Separate frontend and backend deployments.
-   Auto Scaling policies (beyond manually changing ECS desired count).
-   Advanced observability tooling.

## 9. Recommended order of execution

Complete the milestones in order:

1.  Local application.
2.  Docker.
3.  ECR.
4.  ECS Fargate.
5.  VPC and networking.
6.  ALB.
7.  RDS.
8.  CloudWatch.
9.  Manual deployment and rollback.

**Guiding principle:** Get the smallest working deployment running
first. Add each AWS service only when you understand what problem it
solves.
