# Pizza Delivery Orders

A small pizza ordering system built as three Node.js 20 microservices. Staff create orders and move them from `pending` to `in_progress` to `done`. Week 14 final project "Working AWS Application", Track B (Docker + ECR), individual, AWS Learner Lab, `us-east-1`.

> Status: deployed and tested on AWS on 11 December 2026. Screenshots of those tests are not stored in this repository.

Features:
- Create, list, update and delete orders.
- Status moves forward only, one step at a time.
- Pizza names are checked against the menu. The check is skipped if `menu-service` is unreachable.
- Every status change is recorded by a notification service.
- Web UI for the kitchen, served by `orders-api`.
- Data stored in PostgreSQL, one database per service.

## Architecture

![Architecture](docs/architecture-diagram.png)

*Figure: architecture. Differences from the implementation are listed in the [design brief](docs/DESIGN_BRIEF.md#5-architecture).*

The same architecture as a text diagram:

```mermaid
flowchart TB
    user([Browser or curl])
    dev([Developer laptop])

    subgraph registry[Registry account]
        ecr[(ECR: 3 repositories)]
    end

    subgraph runtime[Runtime account, us-east-1]
        alb[ALB, HTTP 80, 2 AZs]
        subgraph asg[Auto Scaling group: min 1, desired 2, max 3]
            subgraph ec2[Each EC2 t3.small, Docker Compose]
                orders[orders-api :3000]
                menu[menu-service :3001]
                notify[notification-service :3002]
            end
        end
        rds[(RDS pizza-db: orders_db, menu_db, notification_db)]
        sm[Secrets Manager: pizza/db-password]
        cw[CloudWatch Logs: /pizza/*]
        alarm[Alarm: pizza-unhealthy-hosts]
        sns[SNS: pizza-alerts]
    end

    dev -- docker push --> ecr
    ecr -- cross-account pull --> ec2
    user --> alb
    alb -- default --> orders
    alb -- "/menu*" --> menu
    orders --> menu
    orders --> notify
    orders --> rds
    menu --> rds
    notify --> rds
    ec2 -- read at boot --> sm
    ec2 -- container logs --> cw
    alb -. target health .-> alarm
    alarm --> sns
    sns -. email .-> dev
```

The deployment ran two instances behind `pizza-alb`.

## Services

| Service | Port | Database | Endpoints | Health check |
|---|---|---|---|---|
| `orders-api` | 3000 | `orders_db` | `GET /` (UI), `POST /orders`, `GET /orders`, `PUT /orders/{id}`, `DELETE /orders/{id}` | `GET /health`, `GET /ready` |
| `menu-service` | 3001 | `menu_db` | `GET /menu`, `GET /menu?name=`, `GET /menu/{id}` | `GET /health`, `GET /ready` |
| `notification-service` | 3002 (internal only) | `notification_db` | `POST /notify`, `GET /notifications` | `GET /health` |

`/health` returns `ok` when the process is running. `/ready` also runs `SELECT 1` against the database.

## API reference

Errors are returned as `{"error": "..."}`.

### orders-api

| Method and path | Success | Errors |
|---|---|---|
| `POST /orders` | 201 | 400, 413 |
| `GET /orders` | 200, newest first | |
| `PUT /orders/{id}` | 200 | 400, 404, 413 |
| `DELETE /orders/{id}` | 204 | 404 |

Create. All four fields are required. Text fields allow up to 200 characters. `quantity` is an integer above 0.

```http
POST /orders
{"customer_name":"Budi","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 5"}

201
{"id":1,"customer_name":"Budi","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 5","status":"pending","created_at":"2026-12-11T11:53:27.775Z"}
```

```http
POST /orders   (pizza_name "Quattro Formaggi", not on the menu)

400
{"error":"pizza_name is not on the menu"}
```

List.

```http
GET /orders

200
[{"id":1,"customer_name":"Budi","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 5","status":"pending","created_at":"2026-12-11T11:53:27.775Z"}]
```

Update. Send one or more of `status`, `quantity`, `delivery_address`.

```http
PUT /orders/1
{"status":"in_progress"}

200
{"id":1,"customer_name":"Budi","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 5","status":"in_progress","created_at":"2026-12-11T11:53:27.775Z"}
```

Delete.

```http
DELETE /orders/1

204
```

### menu-service

The menu is seeded with four pizzas when the table is empty.

| Method and path | Success | Errors |
|---|---|---|
| `GET /menu` | 200 | |
| `GET /menu?name={name}` (case-insensitive) | 200 | 404 |
| `GET /menu/{id}` | 200 | 404 |

```http
GET /menu

200
[{"id":1,"name":"Margherita","price":60000,"available":true},
 {"id":2,"name":"Pepperoni","price":75000,"available":true},
 {"id":3,"name":"Hawaiian","price":70000,"available":true},
 {"id":4,"name":"Veggie","price":65000,"available":true}]
```

```http
GET /menu?name=pepperoni

200
{"id":2,"name":"Pepperoni","price":75000,"available":true}
```

```http
GET /menu/99

404
{"error":"Pizza not on the menu"}
```

## Run locally

Requires Docker with Compose, and free ports 80 and 3001.

1. Create `.env`, then change `POSTGRES_PASSWORD` (letters and digits only, because it is part of a URL).
   ```bash
   cp .env.example .env
   ```
2. Start the stack.
   ```bash
   docker compose up -d --build
   ```
3. Open http://localhost for the UI.

| URL | Service |
|---|---|
| `http://localhost` | `orders-api` (host port 80 to 3000) |
| `http://localhost:3001` | `menu-service` |
| not published | `notification-service`, `postgres` |

Try it (Bash syntax; use Git Bash on Windows):

```bash
curl -i http://localhost/health
curl -i http://localhost:3001/menu
curl -i -X POST http://localhost/orders -H 'Content-Type: application/json' \
  -d '{"customer_name":"Budi","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 5"}'
curl -i http://localhost/orders
curl -i -X PUT http://localhost/orders/1 -H 'Content-Type: application/json' -d '{"status":"in_progress"}'
curl -i -X DELETE http://localhost/orders/1
docker compose exec orders-api wget -qO- http://notification-service:3002/notifications
```

Stop with `docker compose down`. Reset all data with `docker compose down -v`.

The three databases are created only when the volume is empty. If a service reports that a database does not exist, or you changed the password, run `docker compose down -v` and start again.

## Deploy to AWS

Two Learner Lab accounts are used. Both work in `us-east-1`.

| Account | Budget | Holds |
|---|---|---|
| Registry | $40 | ECR repositories |
| Runtime | $100 | Everything else |

Replace `<REGISTRY_ACCOUNT_ID>`, `<RUNTIME_ACCOUNT_ID>`, `<RDS_ENDPOINT>` and `<DB_PASSWORD>` with your values. Never commit them.

### 1. Create the ECR repositories (Registry account)

Save as `ecr-pull-policy.json` (outside the repository):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowRuntimeAccountPull",
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::<RUNTIME_ACCOUNT_ID>:root" },
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer"
      ]
    }
  ]
}
```

```bash
for repo in pizza-orders-api pizza-menu-service pizza-notification-services; do
  aws ecr create-repository --region us-east-1 --repository-name $repo
  aws ecr set-repository-policy --region us-east-1 --repository-name $repo \
    --policy-text file://ecr-pull-policy.json
done
```

### 2. Build and push the images (laptop)

Use the Registry account credentials from **AWS Details**. Run from the repository root.

```bash
REGISTRY=<REGISTRY_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $REGISTRY

docker build --platform linux/amd64 -t $REGISTRY/pizza-orders-api:latest services/orders-api
docker build --platform linux/amd64 -t $REGISTRY/pizza-menu-service:latest services/menu-service
docker build --platform linux/amd64 -t $REGISTRY/pizza-notification-services:latest services/notification-service

docker push $REGISTRY/pizza-orders-api:latest
docker push $REGISTRY/pizza-menu-service:latest
docker push $REGISTRY/pizza-notification-services:latest
```

All remaining steps use the Runtime account.

### 3. Create the RDS database

1. Create a PostgreSQL instance: identifier `pizza-db`, class `db.t3.micro`, single-AZ.
2. Master username `postgres`, password `<DB_PASSWORD>` (letters and digits only).
3. Public access: **No**.
4. Security group: create a new one named `pizza-db-sg`. Step 5 sets its rule.
5. Copy the endpoint as `<RDS_ENDPOINT>`.

The databases `orders_db`, `menu_db` and `notification_db` are created by the user data script in step 6. The services create their own tables.

### 4. Create the secret

In Secrets Manager, create an "Other type of secret" named `pizza/db-password`. On the **Plaintext** tab, enter only `<DB_PASSWORD>`.

### 5. Configure the security groups

| Group | Inbound rule | Source |
|---|---|---|
| `pizza-alb-sg` | TCP 80 | `0.0.0.0/0` |
| `pizza-app-sg` | TCP 3000, TCP 3001 | `pizza-alb-sg` |
| `pizza-db-sg` | TCP 5432 | `pizza-app-sg` |

Remove any other inbound rule. Do not open port 22.

### 6. Create the launch template

Name `pizza-lt`:

| Setting | Value |
|---|---|
| AMI | Amazon Linux 2023 |
| Instance type | `t3.small` |
| Key pair | None |
| Security group | `pizza-app-sg` |
| IAM instance profile | `LabInstanceProfile` |
| User data | the script below |

Fill in the two placeholders at the top, and paste the content of [compose.aws.yaml](compose.aws.yaml) where marked.

```bash
#!/bin/bash
set -euo pipefail

REGION=us-east-1
ECR_REGISTRY=<REGISTRY_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com
DB_HOST=<RDS_ENDPOINT>
DB_USER=postgres

# Docker and the Compose plugin
dnf install -y docker
systemctl enable --now docker
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

mkdir -p /opt/pizza
cd /opt/pizza

cat > compose.aws.yaml <<'COMPOSE'
<paste the full content of compose.aws.yaml here>
COMPOSE

# Password from Secrets Manager, written to a root-only .env
DB_PASSWORD=$(aws secretsmanager get-secret-value --region "$REGION" \
  --secret-id pizza/db-password --query SecretString --output text)
umask 077
cat > .env <<ENV
ECR_REGISTRY=$ECR_REGISTRY
DB_HOST=$DB_HOST
DB_USER=$DB_USER
DB_PASSWORD=$DB_PASSWORD
ENV

# Create the three databases if they are missing
export PGPASSWORD="$DB_PASSWORD"
run_psql() {
  docker run --rm -e PGPASSWORD postgres:16-alpine \
    psql "host=$DB_HOST port=5432 user=$DB_USER dbname=postgres sslmode=require" "$@"
}
for attempt in $(seq 1 30); do
  run_psql -c 'SELECT 1' >/dev/null 2>&1 && break
  sleep 10
done
for db in orders_db menu_db notification_db; do
  if [ "$(run_psql -tAc "SELECT 1 FROM pg_database WHERE datname='$db'")" != "1" ]; then
    run_psql -c "CREATE DATABASE $db" || true   # another instance may create it first
  fi
done
unset PGPASSWORD

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$ECR_REGISTRY"
docker compose -f compose.aws.yaml pull
docker compose -f compose.aws.yaml up -d
```

The script runs on first boot only. Its log is `/var/log/cloud-init-output.log`.

### 7. Create the target groups

Target type **Instances**, protocol HTTP, health check path `/health`. Do not register targets by hand.

| Target group | Port |
|---|---|
| `pizza-orders-tg` | 3000 |
| `pizza-menu-tg` | 3001 |

### 8. Create the load balancer

1. Application Load Balancer `pizza-alb`, internet-facing, public subnets in 2 AZs, security group `pizza-alb-sg`.
2. Listener HTTP 80, default action: forward to `pizza-orders-tg`.
3. Add a listener rule: path `/menu*`, forward to `pizza-menu-tg`.

### 9. Create the Auto Scaling group

1. Name `pizza-asg`, launch template `pizza-lt`.
2. Select public subnets in the same 2 AZs. Instances need a public IP for outbound access (no NAT gateway).
3. Attach both `pizza-orders-tg` and `pizza-menu-tg`.
4. Enable ELB health checks, grace period 300 seconds.
5. Capacity: minimum 1, desired 2, maximum 3. No scaling policy is defined.

### 10. Check the deployment

1. Wait until both target groups show healthy targets.
2. Test through the ALB:
   ```bash
   curl -i http://<ALB_DNS>/health
   curl -i http://<ALB_DNS>/menu
   curl -i http://<ALB_DNS>/orders
   ```
3. Open `http://<ALB_DNS>` in a browser.

To release new images, repeat step 2, then start an instance refresh on `pizza-asg`.

### 11. Create the alarm

1. Create the SNS topic `pizza-alerts`, add an email subscription and confirm it.
2. Create the CloudWatch alarm `pizza-unhealthy-hosts` on the target group metric `UnHealthyHostCount`, with `pizza-alerts` as the action.

## Security

- Chained security groups: internet to `pizza-alb-sg` (80), to `pizza-app-sg` (3000, 3001), to `pizza-db-sg` (5432).
- RDS has no public access. `notification-service` publishes no port.
- No SSH and no key pair. Shell access uses Session Manager.
- The database password is in Secrets Manager (`pizza/db-password`) and read at boot into `/opt/pizza/.env` (root only).
- Instances use `LabRole` through `LabInstanceProfile`. No access keys are stored on them. In a normal account, use a least-privilege role.
- No secrets in Git. `.env` is ignored; `.env.example` holds placeholders only.

## Testing

Both runs were on 11 December 2026. Local results come from `docker compose`. For AWS, "Done" means the test was run; no result is marked PASS because no screenshot is stored here.

| Scenario | Local result | AWS result | AWS evidence |
|---|---|---|---|
| CRUD (through the ALB on AWS) | PASS (201, 200, 200, 204) | Done | No file |
| Pizza not on the menu rejected | PASS (400) | Done | No file |
| Pizza on the menu accepted | PASS (201) | Not recorded | |
| Invalid status change rejected | PASS (400) | Not recorded | |
| `menu-service` down: order still accepted | PASS (201, warning logged) | Not tested | |
| `notification-service` down: status change still saved | PASS (200, warning logged) | Not tested | |
| Data persists after `docker compose restart` | PASS (orders and notifications kept) | Done | No file |
| Data persists after instance replacement | Not applicable | Not recorded | |
| One instance terminated: ASG launched a replacement | Not applicable | Done | No file |
| Alarm email received | Not applicable | Done | No file |
| Container logs visible in CloudWatch | Not applicable | Done | No file |

Evidence list: [docs/evidence/README.md](docs/evidence/README.md).

## Observability

Containers send logs to CloudWatch Logs with the `awslogs` driver. The groups are created on first start.

| Log group | Content |
|---|---|
| `/pizza/orders-api` | Startup, errors, menu and notification warnings |
| `/pizza/menu-service` | Startup and errors |
| `/pizza/notification-service` | Startup, errors, one line per status change |

View them in the console under **CloudWatch > Log groups**, or:

```bash
aws logs tail /pizza/orders-api --follow --region us-east-1
```

Each container has its own log stream, so two instances give two streams per group.

The alarm `pizza-unhealthy-hosts` sends email through the SNS topic `pizza-alerts`.

## Cleanup

Delete in this order (Runtime account unless noted):

1. Auto Scaling group `pizza-asg`. Wait until its instances are terminated.
2. Load balancer `pizza-alb`.
3. Target groups `pizza-orders-tg` and `pizza-menu-tg`.
4. Launch template `pizza-lt`.
5. Any leftover EC2 instances and unattached EBS volumes.
6. RDS `pizza-db`: no final snapshot, do not retain automated backups.
7. Secret `pizza/db-password`.
8. Log groups `/pizza/orders-api`, `/pizza/menu-service`, `/pizza/notification-service`, alarm `pizza-unhealthy-hosts` and SNS topic `pizza-alerts`.
9. Security groups, in this order: `pizza-db-sg`, `pizza-app-sg`, `pizza-alb-sg`.
10. If no longer needed: the three ECR repositories (Registry account).

Then click **End Lab** in both accounts. Ending a lab does not delete resources. Before that, check that no instances, load balancers, RDS instances or snapshots, volumes, Elastic IPs or secrets remain.

## Repository structure

```text
.
├── compose.yaml            local stack (with PostgreSQL)
├── compose.aws.yaml        stack on each EC2 instance (RDS, CloudWatch)
├── .env.example
├── infra/postgres-init/    creates the extra local databases
├── services/
│   ├── orders-api/         API and web UI
│   ├── menu-service/
│   └── notification-service/
└── docs/
    ├── DESIGN_BRIEF.md
    ├── DEPLOYMENT_PLAN.md
    └── evidence/
```

Documentation: [design brief](docs/DESIGN_BRIEF.md), [deployment plan](docs/DEPLOYMENT_PLAN.md), [evidence](docs/evidence/README.md), [Week 12 evidence](docs/evidence/week-12.md).

## Design trade-offs

| Choice | Reason | Cost of the choice |
|---|---|---|
| ALB | One public entry point, health checks, path routing for `/menu*` | Billed while it exists |
| Auto Scaling group | Replaces failed instances, spans 2 AZs | All three services scale together |
| RDS | Data survives instance replacement | Billed while it exists |
| No NAT gateway | Saves cost | Instances sit in public subnets, protected by security groups |
| No Multi-AZ database | Lab limits and cost | The database is a single point of failure |
| One RDS instance, three databases | One instance to pay for | Services share capacity and one database user |

## Known limitations

- Traffic is HTTP only; HTTPS is not set up.
- There is no user authentication.
- All three services use the same database user, not one per service.
- The RDS connection is encrypted, but the certificate is not verified.
- The database is single-AZ and is a single point of failure.
- All three services run on every instance and scale together.
- No scaling policy is defined.
- `/health` does not check the database, so a database outage does not mark targets unhealthy.
- A failed notification is not retried.
- `notification-service` stores notifications only; it does not send them through SNS.
- There is no CloudWatch dashboard.
- There is no alarm for HTTP 5xx errors.
- There is no alarm for RDS CPU usage.
- There is no CI/CD pipeline; images are built and pushed by hand.
- There is no infrastructure as code; resources are created by hand.
- The UI suggests "Quattro Formaggi", which is not on the menu, so that order is rejected.

