output "env" {
  description = "Lines for .env, so that scripts/dev.sh connects the mail"
  value       = <<-EOT
    NEXUS_MAIL_ROLE=${aws_iam_role.mail.arn}
    NEXUS_MAIL_PROFILE=${var.aws_profile}
    NEXUS_MAIL_FROM=${var.sender}
  EOT
}

# For the server. scripts/server.sh reads them from the plan, so they are known before the role
# exists: that is why the address is written here, and not taken from what AWS answers.
output "role" {
  value = "arn:aws:iam::${var.aws_account_id}:role/${aws_iam_role.mail.name}"
}

output "sender" {
  value = var.sender
}
