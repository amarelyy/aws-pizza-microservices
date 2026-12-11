# Deployment Plan

Order of work and checks for the AWS deployment. Commands and settings are in the [README](../README.md#deploy-to-aws).

Status: deployed and tested on 11 December 2026.

## Prerequisites
- Two AWS Academy Learner Labs in `us-east-1`: Registry ($40) and Runtime ($100).
- Laptop with Docker, AWS CLI, Git and curl.
- Local tests pass (`docker compose up -d --build`).
- Note both budgets before starting.

## Steps and checks

| Step | Account | Action | Done when |
|---|---|---|---|
| 1 | Registry | Create 3 ECR repositories and the pull policy | Each repository shows the policy |
| 2 | Registry | Build and push 3 images | Each repository has `latest` |
| 3 | Runtime | Create `pizza-db` | Status is Available |
| 4 | Runtime | Create secret `pizza/db-password` | Secret is listed |
| 5 | Runtime | Configure 3 security groups | Rules match the README table |
| 6 | Runtime | Create launch template `pizza-lt` | User data has no placeholders left |
| 7 | Runtime | Create `pizza-orders-tg`, `pizza-menu-tg` | Both exist |
| 8 | Runtime | Create `pizza-alb` and the `/menu*` rule | Status is Active |
| 9 | Runtime | Create `pizza-asg` | 2 healthy targets in each target group |
| 10 | Runtime | Create `pizza-alerts` and `pizza-unhealthy-hosts` | Subscription confirmed, alarm listed |
| 11 | Runtime | Test through the ALB and collect [evidence](evidence/README.md) | Evidence saved, README test table updated |
| 12 | Both | [Cleanup](../README.md#cleanup) and End Lab | No billable resources remain |

## If targets stay unhealthy
1. Connect to an instance with Session Manager.
2. Read `/var/log/cloud-init-output.log`.
3. Run `sudo docker ps -a`, then `sudo docker logs <container>`.

| Symptom | Likely cause |
|---|---|
| Image pull denied | Repository policy or account ID is wrong |
| Secret read denied or not found | Secret name or instance profile |
| Containers restart repeatedly | RDS endpoint, password, `pizza-db-sg`, or a missing database |
| Containers healthy, targets unhealthy | `pizza-app-sg` rules or target group port |

After fixing the launch template, set the new version on `pizza-asg` and start an instance refresh.
