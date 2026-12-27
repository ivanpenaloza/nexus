output "env" {
  description = "Lines for .env, so that scripts/dev.sh connects the mail"
  value       = <<-EOT
    NEXUS_MAIL_ROLE=${aws_iam_role.mail.arn}
    NEXUS_MAIL_PROFILE=${var.aws_profile}
    NEXUS_MAIL_FROM=${var.sender}
  EOT
}
