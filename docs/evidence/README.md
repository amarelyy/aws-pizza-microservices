# Week 14 AWS Evidence

Nothing has been captured yet. Save each screenshot in this folder with the file name shown. Hide passwords, access keys and session tokens before saving.

| File | Capture | Status |
|---|---|---|
| `week14-01-alb-dns-test.png` | `curl` or browser on the ALB DNS name: `/health`, `/menu`, create, list, update, delete | TODO |
| `week14-02-target-groups-healthy.png` | `pizza-orders-tg` and `pizza-menu-tg` with healthy targets | TODO |
| `week14-03-asg-instances.png` | `pizza-asg` capacity and its instances in 2 AZs | TODO |
| `week14-04-rds.png` | `pizza-db`: Available, `db.t3.micro`, public access No | TODO |
| `week14-05-cloudwatch-logs.png` | The three `/pizza/*` log groups and one status-change line | TODO |
| `week14-06-instance-termination-recovery.png` | One instance terminated, replacement launched, app still answering | TODO |
| `week14-07-menu-validation.png` | Order accepted (201) and rejected (400) through the ALB | TODO |
| `week14-08-persistence.png` | Same order listed before and after instance replacement | TODO |

If one image cannot show everything, add a suffix: `-a`, `-b`.

After capturing, update the testing table in the [README](../../README.md#testing).

Earlier deployment: [Week 12 evidence](week-12.md).
