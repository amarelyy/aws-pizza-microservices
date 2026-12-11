# Design Brief: Pizza Delivery Orders

## 1. Use case
Staff create, view, update and delete pizza orders. Week 14 final project "Working AWS Application", Track B (Docker + ECR), individual, AWS Learner Lab, `us-east-1`.

- **In scope:** order CRUD, a read-only menu, status notifications, a web UI, deployment on AWS.
- **Out of scope:** authentication, payment, delivery tracking, HTTPS.

## 2. Services

| Service | Responsibility | Port | Database | Reachable from |
|---|---|---|---|---|
| `orders-api` | Order CRUD and web UI | 3000 | `orders_db` | Internet through the ALB |
| `menu-service` | Menu lookup | 3001 | `menu_db` | Internet through the ALB (`/menu*`) |
| `notification-service` | Records status changes | 3002 | `notification_db` | `orders-api` only |

All three run on Node.js 20.

## 3. Data

| Table | Fields |
|---|---|
| `orders` | `id`, `customer_name`, `pizza_name`, `quantity` (above 0), `delivery_address`, `status` (`pending`, `in_progress`, `done`), `created_at` |
| `menu_items` | `id`, `name` (unique), `price` (above 0), `available` |
| `notifications` | `id`, `order_id`, `customer_name`, `old_status`, `new_status`, `message`, `received_at` |

Endpoints and examples are in the [README](../README.md#api-reference).

## 4. Data flow
- **Create:** `orders-api` validates the input and asks `menu-service` for the pizza. Unknown or unavailable pizzas are rejected with 400. If `menu-service` does not answer, the order is accepted.
- **Update:** the status may only move one step forward. After saving, `orders-api` calls `notification-service`. A failed call is logged and does not undo the update.
- **Deploy:** images are pushed to ECR in the Registry account. Instances in the Runtime account pull them.

## 5. Architecture
The planned diagram is below. The as-built diagram goes in the [README](../README.md#architecture) after deployment.

![Planned architecture](architecture-diagram.png)

Where this planned diagram differs from the code and the deployment steps, the steps apply:

| Diagram shows | Implemented or documented |
|---|---|
| `orders-service` | `orders-api` |
| One database user per service | One database user for all three |
| SNS email notices | Not implemented; SNS is optional for alarms only |
| Menu "price check" | Name and availability check; price is not used |
| Private DB subnets | RDS with public access off; no steps create private subnets |

## 6. AWS resources

| Resource | Name and settings |
|---|---|
| ECR (Registry account) | `pizza-orders-api`, `pizza-menu-service`, `pizza-notification-services`, tag `latest` |
| Load balancer | `pizza-alb`, internet-facing, HTTP 80, 2 AZs |
| Target groups | `pizza-orders-tg` (3000), `pizza-menu-tg` (3001), health check `/health` |
| Auto Scaling group | `pizza-asg`, `t3.small`, min 1, desired 2, max 3 |
| Launch template | `pizza-lt`, Amazon Linux 2023, `LabInstanceProfile` |
| Database | `pizza-db`, PostgreSQL, `db.t3.micro`, single-AZ, not public, TLS |
| Secret | `pizza/db-password` |
| Logs | `/pizza/orders-api`, `/pizza/menu-service`, `/pizza/notification-service` |

## 7. Network, IAM and security
- Security groups are chained: `pizza-alb-sg` (80), `pizza-app-sg` (3000, 3001), `pizza-db-sg` (5432).
- No SSH. Access is through Session Manager.
- Instances use `LabRole` through `LabInstanceProfile`.
- The database password is read from Secrets Manager at boot and never stored in Git.

## 8. Trade-offs
ALB, Auto Scaling and RDS give a stable entry point, instance replacement and data that outlives instances. There is no NAT gateway and no Multi-AZ database, because of lab limits and cost. See the [README](../README.md#design-trade-offs).

## 9. Limitations
- The database is a single point of failure.
- HTTP only and no authentication.
- `/health` does not check the database, so a database outage does not mark targets unhealthy.
- A failed notification is not retried.
- The RDS certificate is not verified.
- All services share every instance.
- The UI suggests "Quattro Formaggi", which is not on the menu, so that order is rejected.
