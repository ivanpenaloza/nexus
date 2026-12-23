# Service hours: the node exists only inside them. The control plane cannot be paused.

data "aws_iam_policy_document" "scheduler" {
  statement {
    actions   = ["eks:UpdateNodegroupConfig"]
    resources = [aws_eks_node_group.this.arn]
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${local.cluster_name}-schedule"
  assume_role_policy = data.aws_iam_policy_document.assume["scheduler"].json
}

resource "aws_iam_role_policy" "scheduler" {
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler.json
}

resource "aws_scheduler_schedule" "nodes" {
  for_each = {
    start = { cron = var.schedule_start, nodes = 1 }
    stop  = { cron = var.schedule_stop, nodes = 0 }
  }

  name                         = "${local.cluster_name}-${each.key}"
  schedule_expression          = each.value.cron
  schedule_expression_timezone = var.schedule_timezone

  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:eks:updateNodegroupConfig"
    role_arn = aws_iam_role.scheduler.arn
    input = jsonencode({
      ClusterName   = aws_eks_cluster.this.name
      NodegroupName = aws_eks_node_group.this.node_group_name
      ScalingConfig = { MinSize = 0, MaxSize = 1, DesiredSize = each.value.nodes }
    })
  }
}
