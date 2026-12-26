output "env" {
  description = "Lines for .env, so that scripts/dev.sh connects the assistant"
  value       = <<-EOT
    NEXUS_ASSISTANT_ROLE=${aws_iam_role.assistant.arn}
    NEXUS_ASSISTANT_PROFILE=${var.aws_profile}
    NEXUS_ASSISTANT_PARAMETERS=${local.path}
  EOT
}
