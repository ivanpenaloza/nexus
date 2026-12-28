output "env" {
  description = "Lines for .env, so that scripts/dev.sh connects the assistant"
  value       = <<-EOT
    NEXUS_ASSISTANT_ROLE=${aws_iam_role.assistant.arn}
    NEXUS_ASSISTANT_PROFILE=${var.aws_profile}
    NEXUS_ASSISTANT_PARAMETERS=${local.path}
  EOT
}

# For the server. scripts/server.sh reads them from the plan, so they are known before the role
# exists: that is why the address is written here, and not taken from what AWS answers.
output "role" {
  value = "arn:aws:iam::${var.aws_account_id}:role/${aws_iam_role.assistant.name}"
}

output "parameters" {
  value = local.path
}
